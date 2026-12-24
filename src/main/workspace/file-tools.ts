import { mkdir, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative } from 'node:path'
import type { ToolOutcome } from '@shared/agent-tools'
import type { DirEntry } from '@shared/workspace'
import type { WorkspaceService } from './workspace-service'
import { JailError, resolveInside } from './path-jail'

const MAX_FILE = 2 * 1024 * 1024
const MAX_READ_LINES = 600
const MAX_ENTRIES = 300
const MAX_MATCHES = 100
const MAX_SCANNED = 5000
const SKIP = new Set(['node_modules', '.git', 'out', 'dist', 'release'])
const BUSY = new Set(['EBUSY', 'EPERM', 'EACCES'])

/** Antivirus and indexers hold new files for a moment on Windows: try again before giving up. */
export async function retryBusy<T>(
  op: () => Promise<T>,
  delays = [100, 250, 500, 1000]
): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await op()
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code ?? ''
      if (!BUSY.has(code) || i >= delays.length) throw e
      await new Promise((r) => setTimeout(r, delays[i]))
    }
  }
}

async function readText(path: string): Promise<string> {
  const s = await stat(path)
  if (!s.isFile()) throw new Error('That is not a file.')
  if (s.size > MAX_FILE) throw new Error('The file is larger than 2 MB.')
  const data = await retryBusy(() => readFile(path))
  if (data.subarray(0, 8000).includes(0))
    throw new Error('The file is binary (or UTF-16), not UTF-8 text.')
  return data.toString('utf8')
}

const ok = (text: string): ToolOutcome => ({ ok: true, text })

export class FileTools {
  private generation = 0

  constructor(
    private ws: WorkspaceService,
    /** Asks the user. Only an explicit yes deletes. */
    private confirmDelete: (path: string) => Promise<boolean>,
    /** Folders the agent may only READ (for example the tools folder), never change. */
    private readOnlyRoots: string[] = []
  ) {}

  /** A path to read: the workspace first, then the read-only folders (absolute paths only). */
  private readable(path: string): string {
    try {
      return this.ws.resolve(path)
    } catch (e) {
      if (!(e instanceof JailError) || !this.readOnlyRoots.length) throw e
      try {
        return resolveInside(this.readOnlyRoots, path)
      } catch {
        throw e // the original message names the workspace folders
      }
    }
  }

  /** The Stop button: an approval answered after this is ignored. */
  interrupt(): void {
    this.generation++
  }

  /** For changes: .photon holds skills, which need the user's approval (create_skill). */
  private writable(path: string): string {
    // the tools folder can be read but never changed: say so instead of "outside the allowed folders"
    try {
      // only an absolute path can point into it: a relative one is the workspace's
      const ro = isAbsolute(path) ? resolveInside(this.readOnlyRoots, path) : ''
      if (this.readOnlyRoots.length && ro)
        throw new Error(
          'That folder is read-only for the agent (it holds installed tools). Use install_tool and uninstall_tool; do not change it another way.'
        )
    } catch (e) {
      if (!(e instanceof JailError)) throw e
    }
    const full = this.ws.resolve(path)
    if (full.split(/[\\/]/).some((p) => p.toLowerCase() === '.photon'))
      throw new Error('The .photon folder cannot be changed with file tools. Use create_skill.')
    return full
  }

  async readFile(path: string, startLine?: number, endLine?: number): Promise<ToolOutcome> {
    const full = this.readable(path)
    const lines = (await readText(full)).replace(/^\uFEFF/, '').split(/\r?\n/)
    if (lines.length > 1 && lines.at(-1) === '') lines.pop()
    const from = startLine ?? 1
    const to = Math.min(endLine ?? lines.length, lines.length, from + MAX_READ_LINES - 1)
    if (from > lines.length || to < from)
      throw new Error(`No such lines: the file has ${lines.length}.`)
    return ok(
      `[${full}: lines ${from}-${to} of ${lines.length}]\n${lines.slice(from - 1, to).join('\n')}`
    )
  }

  /** The text a file holds now ('' when it does not exist yet), for the review diff. */
  async current(path: string): Promise<string> {
    try {
      return await readText(this.writable(path))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return ''
      throw e
    }
  }

  async writeFile(path: string, content: string): Promise<ToolOutcome> {
    const full = this.writable(path)
    await mkdir(dirname(full), { recursive: true })
    await retryBusy(() => writeFile(full, content, 'utf8'))
    return ok(`Wrote ${Buffer.byteLength(content)} bytes to ${full}`)
  }

  async editFile(path: string, oldText: string, newText: string): Promise<ToolOutcome> {
    const full = this.writable(path)
    const text = await readText(full)
    // the model writes \n; match the file's own line endings
    const eol = text.includes('\r\n') ? '\r\n' : '\n'
    const fit = (s: string): string => s.replace(/\r?\n/g, eol)
    // a file may mix both line endings, so any line ending in oldText matches either one
    const lines = oldText.split(/\r?\n/).map((l) => l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    const parts = oldText ? text.split(new RegExp(lines.join('\\r?\\n'))) : [text]
    const count = parts.length - 1
    if (count === 0)
      throw new Error(
        'oldText was not found. Read the file and copy the text exactly. Nothing changed.'
      )
    if (count > 1)
      throw new Error(
        `oldText matches ${count} places. Include more surrounding lines. Nothing changed.`
      )
    await retryBusy(() => writeFile(full, parts.join(fit(newText)), 'utf8'))
    return ok(`Edited ${full} (1 replacement)`)
  }

  async entries(path: string): Promise<DirEntry[]> {
    const list = await readdir(this.ws.resolve(path), { withFileTypes: true })
    return list
      .map((d) => ({ name: d.name, dir: d.isDirectory() }))
      .sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name))
  }

  async listDir(path: string): Promise<ToolOutcome> {
    const full = this.readable(path)
    const all = (await readdir(full, { withFileTypes: true }))
      .map((d) => ({ name: d.name, dir: d.isDirectory() }))
      .sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name))
    const shown = all.slice(0, MAX_ENTRIES).map((e) => (e.dir ? `${e.name}/` : e.name))
    if (all.length > shown.length) shown.push(`[… ${all.length - shown.length} more not shown]`)
    return ok(`[${full}]\n${shown.join('\n') || '(empty folder)'}`)
  }

  /** Plain-text search (no regular expressions, so a bad pattern cannot freeze the app). */
  async search(query: string, path: string, ignoreCase: boolean): Promise<ToolOutcome> {
    const root = this.readable(path)
    const needle = ignoreCase ? query.toLowerCase() : query
    const found: string[] = []
    const folders = [root]
    let scanned = 0
    const full = (): boolean => found.length >= MAX_MATCHES || scanned >= MAX_SCANNED
    while (folders.length && !full()) {
      const folder = folders.shift()!
      for (const d of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
        if (full()) break
        const file = join(folder, d.name)
        // links are neither files nor folders here, so a search never leaves the jail
        if (d.isDirectory()) {
          if (!SKIP.has(d.name)) folders.push(file)
        } else if (d.isFile()) {
          scanned++
          const text = await readText(file).catch(() => null)
          text?.split(/\r?\n/).forEach((line, i) => {
            if (
              found.length < MAX_MATCHES &&
              (ignoreCase ? line.toLowerCase() : line).includes(needle)
            )
              found.push(`${relative(root, file)}:${i + 1}: ${line.trim().slice(0, 200)}`)
          })
        }
      }
    }
    const note = full() ? '\n[search stopped at its limit: narrow the path or the text]' : ''
    return ok((found.join('\n') || `No matches in ${scanned} files.`) + note)
  }

  async deleteFile(path: string): Promise<ToolOutcome> {
    const full = this.writable(path)
    if (!(await stat(full)).isFile()) throw new Error('delete_file removes single files only.')
    const generation = this.generation
    const yes = await this.confirmDelete(full)
    if (!yes || generation !== this.generation)
      return {
        ok: false,
        text: `The user did not approve deleting ${full}. Do not try another way.`
      }
    await retryBusy(() => unlink(full))
    return ok(`Deleted ${full}`)
  }
}
