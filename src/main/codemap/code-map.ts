import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, extname, join, relative } from 'node:path'
import type { Language, Parser } from '@vscode/tree-sitter-wasm'

export interface CodeSymbol {
  name: string
  kind: string
  line: number
}
interface Entry {
  stamp: string
  symbols: CodeSymbol[]
}

const GRAMMAR: Record<string, string> = {
  '.js': 'javascript',
  '.jsx': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.ts': 'typescript',
  '.mts': 'typescript',
  '.cts': 'typescript',
  '.tsx': 'tsx',
  '.py': 'python',
  '.go': 'go',
  '.java': 'java',
  '.rs': 'rust'
}
const SKIP = new Set([
  'node_modules',
  '.git',
  'dist',
  'out',
  'build',
  '.venv',
  '__pycache__',
  'target'
])
const KIND =
  /^(function|generator_function|class|method|interface|type_alias|enum|struct)_(declaration|definition|item|signature)$|^(type_spec|function_item|struct_item|enum_item|trait_item)$/
const MAX_FILES = 5000
const MAX_BYTES = 500_000

/** WO-021: symbols of the workspace, re-read only for files that changed, kept across restarts. */
export class CodeMap {
  private root = ''
  private files = new Map<string, Entry>()
  private parser?: Parser
  private languages = new Map<string, Language>()

  constructor(private cacheFile: string) {}

  private async parse(grammar: string, source: string): Promise<CodeSymbol[]> {
    const require = createRequire(__filename)
    const ts = require('@vscode/tree-sitter-wasm') as typeof import('@vscode/tree-sitter-wasm')
    if (!this.parser) {
      await ts.Parser.init()
      this.parser = new ts.Parser()
    }
    let language = this.languages.get(grammar)
    if (!language) {
      const folder = dirname(require.resolve('@vscode/tree-sitter-wasm'))
      language = await ts.Language.load(readFileSync(join(folder, `tree-sitter-${grammar}.wasm`)))
      this.languages.set(grammar, language)
    }
    this.parser.setLanguage(language)
    const tree = this.parser.parse(source)
    if (!tree) return []
    const found: CodeSymbol[] = []
    const stack = [tree.rootNode]
    while (stack.length) {
      const node = stack.pop()!
      // const add = () => {} is a function too
      const arrow =
        node.type === 'variable_declarator' &&
        /function/.test(node.childForFieldName('value')?.type ?? '')
      if (arrow || KIND.test(node.type)) {
        const name = node.childForFieldName('name')?.text
        const kind = arrow
          ? 'function'
          : node.type.replace(/_(declaration|definition|item|signature|spec)$/, '')
        if (name) found.push({ name, kind, line: node.startPosition.row + 1 })
      }
      for (const child of node.namedChildren) if (child) stack.push(child)
    }
    tree.delete()
    return found.sort((a, b) => a.line - b.line)
  }

  private running: Promise<void> = Promise.resolve()

  /** One refresh at a time. */
  refresh(root: string): Promise<void> {
    const next = this.running.then(() => this.scan(root))
    this.running = next.catch(() => undefined)
    return next
  }

  private async scan(root: string): Promise<void> {
    if (root !== this.root) {
      this.root = root
      this.files = new Map()
      try {
        const saved = JSON.parse(readFileSync(this.cacheFile, 'utf8')) as {
          root: string
          files: [string, Entry][]
        }
        if (saved.root === root) this.files = new Map(saved.files)
      } catch {
        /* no index yet */
      }
    }
    const seen = new Set<string>()
    const folders = [root]
    let changed = false
    while (folders.length && seen.size < MAX_FILES) {
      const folder = folders.pop()!
      const list = await readdir(folder, { withFileTypes: true }).catch(() => [])
      // one file at a time: parsing them all at once starts a parser per file and runs out of memory
      for (const item of list) {
        const full = join(folder, item.name)
        if (item.isDirectory()) {
          if (!SKIP.has(item.name)) folders.push(full)
          continue
        }
        const grammar = GRAMMAR[extname(item.name)]
        if (!item.isFile() || !grammar) continue
        const info = await stat(full).catch(() => null)
        if (!info || info.size > MAX_BYTES) continue
        const path = relative(root, full).replace(/\\/g, '/')
        seen.add(path)
        const stamp = `${info.mtimeMs}:${info.size}`
        if (this.files.get(path)?.stamp === stamp) continue
        const source = readFileSync(full, 'utf8')
        this.files.set(path, { stamp, symbols: await this.parse(grammar, source) })
        changed = true
      }
    }
    for (const path of this.files.keys())
      if (!seen.has(path)) {
        this.files.delete(path)
        changed = true
      }
    if (changed && existsSync(dirname(this.cacheFile)))
      writeFileSync(this.cacheFile, JSON.stringify({ root, files: [...this.files] }))
  }

  findSymbol(name: string): string {
    const q = name.toLowerCase()
    const all = [...this.files].flatMap(([path, e]) => e.symbols.map((s) => ({ path, ...s })))
    const exact = all.filter((s) => s.name.toLowerCase() === q)
    const hits = exact.length ? exact : all.filter((s) => s.name.toLowerCase().includes(q))
    const lines = new Map<string, string[]>()
    const source = (path: string, line: number): string => {
      if (!lines.has(path))
        try {
          lines.set(path, readFileSync(join(this.root, path), 'utf8').split(/\r?\n/))
        } catch {
          lines.set(path, [])
        }
      return lines.get(path)![line - 1] ?? ''
    }
    // the definition line itself, so edit_file can use it as oldText without reading the file
    return (
      hits
        .slice(0, 40)
        .map((s) => `${s.path}:${s.line} ${s.kind} ${s.name}\n${source(s.path, s.line)}`)
        .join('\n') || 'No symbol found.'
    )
  }

  listSymbols(path: string): string {
    const entry = this.files.get(path.replace(/\\/g, '/').replace(/^\.\//, ''))
    if (!entry) return 'That file is not in the index. Give a path relative to the workspace.'
    return entry.symbols.map((s) => `${s.line} ${s.kind} ${s.name}`).join('\n') || 'No symbols.'
  }

  /** Best effort: whole-word text matches, comments and strings included. */
  findReferences(name: string): string {
    const word = new RegExp(`(?<![\\w$])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w$])`)
    const hits: string[] = []
    for (const path of this.files.keys()) {
      let lines: string[]
      try {
        lines = readFileSync(join(this.root, path), 'utf8').split(/\r?\n/)
      } catch {
        continue
      }
      lines.forEach((l, i) => {
        if (hits.length < 60 && word.test(l))
          hits.push(`${path}:${i + 1} ${l.trim().slice(0, 120)}`)
      })
    }
    return hits.join('\n') || 'No references found.'
  }

  /** A short repo map for the prompt. Empty until the index has been built. */
  summary(root: string, max = 1500): string[] {
    if (root !== this.root || !this.files.size) return []
    let text = 'Repo map (file: symbols). Use find_symbol before reading files.'
    // the project's own source first; files with nothing to name only waste the space
    const rank = (path: string): number => (path.startsWith('src/') ? 0 : 1)
    const listed = [...this.files]
      .filter(([, e]) => e.symbols.length)
      .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    for (const [path, e] of listed) {
      const line = `\n${path}: ${e.symbols
        .slice(0, 8)
        .map((s) => s.name)
        .join(', ')}`
      if (text.length + line.length > max) break
      text += line
    }
    return [text]
  }
}

/** tsc and ruff output, as "file:line message". */
export function parseDiagnostics(output: string): string[] {
  const found: string[] = []
  for (const line of output.split(/\r?\n/)) {
    const m =
      /^(.+?)\((\d+),\d+\): (?:error|warning) (.+)$/.exec(line) ??
      /^(.+?\.py):(\d+):\d+:? (.+)$/.exec(line)
    if (m) found.push(`${m[1]}:${m[2]} ${m[3]}`)
  }
  return found.slice(0, 50)
}
