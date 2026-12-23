import { win32 } from 'node:path'
import type { Verdict } from '@shared/safety'

/**
 * Rule-based risk classifier for what the agent types in the terminal (WO-013, Part A).
 *
 *   safe      reads, and work inside the allowed folders
 *   approval  installs, downloads, deletes, anything outside the allowed folders, system changes
 *   blocked   never runs, in any mode
 *
 * It is a seat belt, not a sandbox: a command is cut into pieces (`;`, `&&`, `|`, new lines, `$( )`, `( )`, `{ }`),
 * simple `$var = 'literal'` assignments are followed, encoded and nested PowerShell is decoded and judged too,
 * and the worst piece decides. Anything it cannot read (a computed command name, a path built at run time)
 * asks. A very determined obfuscation can still get past rules; the approval card is the second line.
 */

export interface ClassifyContext {
  /** Folder commands run in. */
  workspace: string
  /** Folders the agent may read and change: the workspace and the folders the user allowed. */
  allowed: string[]
  /** Folders it may read and run programs from but not change (the tools folder). */
  readOnly?: string[]
  /** Home folder, for ~ and $env:USERPROFILE. */
  home?: string
  /** Command names of tools the user installed through install_tool: they are not "unknown programs". */
  knownTools?: string[]
  /** Files this session downloaded: running one needs approval. Lower-case absolute paths. */
  downloaded?: ReadonlySet<string>
}

const rankOf = (v: Verdict): number =>
  v.tier === 'blocked' ? 3 : v.tier === 'safe' ? 0 : v.auto ? 1 : 2

const SAFE: Verdict = {
  tier: 'safe',
  category: 'safe',
  reason: 'Read-only, or work inside the allowed folders.',
  auto: true,
  ruleKey: 'safe'
}

const blocked = (category: string, reason: string): Verdict => ({
  tier: 'blocked',
  category,
  reason,
  auto: false,
  ruleKey: `blocked:${category}`
})
const ask = (category: string, reason: string, auto: boolean, ruleKey = category): Verdict => ({
  tier: 'approval',
  category,
  reason,
  auto,
  ruleKey
})

function worse(a: Verdict, b: Verdict): Verdict {
  const ra = rankOf(a)
  const rb = rankOf(b)
  if (rb > ra) return b
  if (ra > rb) return a
  // same rank: keep the first reason, but never lose a download list
  const downloads = [...(a.downloads ?? []), ...(b.downloads ?? [])]
  return downloads.length ? { ...a, downloads } : a
}

// ---------------------------------------------------------------- reading the command line

interface Tok {
  /** Without the quotes. */
  v: string
  /** True when the token had quotes in it. */
  q: boolean
  /** True when the token began with a quote: a string, never an operator or a variable. */
  sq: boolean
}

const MAX_LEN = 20_000
const MAX_DEPTH = 4

/** Collapses here-strings (their body is file content, not commands) so their `;` and `|` do not split anything. */
function hideHereStrings(text: string): string {
  return text.replace(/@(['"])[ \t]*\r?\n[\s\S]*?\r?\n[ \t]*\1@/g, "'<here-string>'")
}

/** Cuts a command into statements, each a list of pipeline pieces. Quotes protect separators. */
function splitStatements(text: string): string[][] {
  const out: string[][] = []
  let pipeline: string[] = []
  let cur = ''
  let quote: '' | "'" | '"' = ''
  let depth = 0
  const endPiece = (): void => {
    pipeline.push(cur)
    cur = ''
  }
  const endStatement = (): void => {
    endPiece()
    out.push(pipeline)
    pipeline = []
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    const n = text[i + 1]
    if (quote) {
      cur += c
      if (quote === '"' && c === '`' && n !== undefined) cur += text[++i]
      else if (c === quote) {
        if (n === quote) cur += text[++i]
        else quote = ''
      }
      continue
    }
    if (c === '`' && n !== undefined) {
      cur += c + text[++i]
      continue
    }
    if (c === "'" || c === '"') {
      quote = c
      cur += c
      continue
    }
    if (c === '(' || c === '{' || c === '[') depth++
    else if (c === ')' || c === '}' || c === ']') depth = Math.max(0, depth - 1)
    if (depth === 0 && c === ';') endStatement()
    else if (depth === 0 && c === '\n') endStatement()
    else if (depth === 0 && c === '&' && n === '&') {
      endStatement()
      i++
    } else if (depth === 0 && c === '|' && n === '|') {
      endStatement()
      i++
    } else if (depth === 0 && c === '|') endPiece()
    else cur += c
  }
  endStatement()
  return out.map((p) => p.map((s) => s.trim()).filter(Boolean)).filter((p) => p.length)
}

/** Inner text of ( ), $( ) and { } groups outside single quotes: judged as commands of their own. */
function innerGroups(text: string): string[] {
  const found: string[] = []
  const stack: number[] = []
  let quote: '' | "'" | '"' = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quote === "'") {
      if (c === "'") quote = ''
      continue
    }
    if (c === '`') {
      i++
      continue
    }
    if (quote === '"') {
      if (c === '"') quote = ''
      else if (c === '$' && text[i + 1] === '(') stack.push(i + 2)
      else if (c === ')' && stack.length) {
        const s = stack.pop()!
        found.push(text.slice(s, i))
      }
      continue
    }
    if (c === "'") quote = "'"
    else if (c === '"') quote = '"'
    else if (c === '(' || c === '{') stack.push(i + 1)
    else if ((c === ')' || c === '}') && stack.length) {
      const s = stack.pop()!
      found.push(text.slice(s, i))
    }
  }
  return found.filter((g) => g.trim())
}

/** Shell-like words: quotes removed, adjacent quoted and bare text joined, redirections kept as their own words. */
function tokenize(piece: string): Tok[] {
  const toks: Tok[] = []
  let cur = ''
  let quoted = false
  let startsQuoted = false
  let has = false
  let quote: '' | "'" | '"' = ''
  const push = (): void => {
    if (has) toks.push({ v: cur, q: quoted, sq: startsQuoted })
    cur = ''
    quoted = false
    startsQuoted = false
    has = false
  }
  for (let i = 0; i < piece.length; i++) {
    const c = piece[i]!
    const n = piece[i + 1]
    if (quote) {
      if (c === quote) {
        if (n === quote) {
          cur += c
          i++
        } else quote = ''
      } else if (quote === '"' && c === '`' && n !== undefined) {
        cur += n
        i++
      } else cur += c
      continue
    }
    if (c === "'" || c === '"') {
      quote = c
      if (!has) startsQuoted = true
      quoted = true
      has = true
      continue
    }
    if (c === '`' && n !== undefined) {
      cur += n
      has = true
      i++
      continue
    }
    if (/\s/.test(c)) {
      push()
      continue
    }
    // redirections: > >> 2> 2>> *> and 2>&1
    const rd = /^(?:\d|\*)?>>?(?:&\d)?/.exec(piece.slice(i))
    if (rd && !has) {
      toks.push({ v: rd[0], q: false, sq: false })
      i += rd[0].length - 1
      continue
    }
    cur += c
    has = true
  }
  push()
  return toks
}

// ---------------------------------------------------------------- paths

interface PathRef {
  /** Absolute, Windows style; null when it could not be worked out. */
  abs: string | null
  /** The text had a variable or expression the classifier cannot see through. */
  dynamic: boolean
  /** The path ended in a wildcard: abs is the folder it matches in. */
  wild: boolean
}

interface State {
  cwd: string
  vars: Map<string, string>
}

const ENV_DIRS = (home: string): Record<string, string> => ({
  userprofile: home,
  home,
  homepath: home,
  appdata: win32.join(home, 'AppData', 'Roaming'),
  localappdata: win32.join(home, 'AppData', 'Local'),
  temp: win32.join(home, 'AppData', 'Local', 'Temp'),
  tmp: win32.join(home, 'AppData', 'Local', 'Temp'),
  systemroot: 'C:\\Windows',
  windir: 'C:\\Windows',
  systemdrive: 'C:',
  programfiles: 'C:\\Program Files',
  'programfiles(x86)': 'C:\\Program Files (x86)',
  programdata: 'C:\\ProgramData',
  public: 'C:\\Users\\Public'
})

function expand(text: string, st: State, ctx: ClassifyContext): { text: string; dynamic: boolean } {
  const home = ctx.home ?? 'C:\\Users\\user'
  const env = ENV_DIRS(home)
  let dynamic = false
  let s = text
  if (s === '~' || s.startsWith('~\\') || s.startsWith('~/')) s = home + s.slice(1)
  s = s.replace(/%([A-Za-z()0-9_ ]+)%/g, (m, name: string) => {
    const v = env[name.toLowerCase()]
    if (v) return v
    dynamic = true
    return m
  })
  s = s.replace(/\$\{?env:([A-Za-z()0-9_]+)\}?/gi, (m, name: string) => {
    const v = env[name.toLowerCase()]
    if (v) return v
    dynamic = true
    return m
  })
  s = s.replace(/\$\{?(home|pwd|psscriptroot)\}?/gi, (_m, name: string) =>
    name.toLowerCase() === 'home' ? home : st.cwd
  )
  s = s.replace(/\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?/g, (m, name: string) => {
    if (name === '_' || name.toLowerCase() === 'psitem') return m
    const v = st.vars.get(name.toLowerCase())
    if (v !== undefined) return v
    dynamic = true
    return m
  })
  if (/\$\(|\$_|\$PSItem/i.test(s) || /^\(/.test(s)) dynamic = true
  return { text: s, dynamic }
}

function pathRef(raw: string, st: State, ctx: ClassifyContext): PathRef {
  const { text, dynamic } = expand(raw, st, ctx)
  if (dynamic) return { abs: null, dynamic: true, wild: false }
  let p = text.replace(/\//g, '\\')
  // Registry and other provider paths are not files
  if (/^(?:hk[a-z_]+|env|function|variable|cert|wsman):/i.test(p) || /^hkey_/i.test(p))
    return { abs: null, dynamic: true, wild: false }
  let wild = false
  if (/[*?]/.test(p)) {
    wild = true
    // the folder before the first wildcard part
    const parts = p.split('\\')
    const keep: string[] = []
    for (const part of parts) {
      if (/[*?]/.test(part)) break
      keep.push(part)
    }
    p = keep.join('\\') || '.'
    if (/^[A-Za-z]:$/.test(p)) p += '\\'
  }
  return { abs: win32.resolve(st.cwd, p), dynamic: false, wild }
}

const sameOrInside = (root: string, p: string): boolean => {
  const rel = win32.relative(root, p)
  return rel === '' || (!rel.startsWith('..') && !win32.isAbsolute(rel))
}

const inAllowed = (abs: string, ctx: ClassifyContext): boolean =>
  [...ctx.allowed, ...(ctx.readOnly ?? [])].some((root) => sameOrInside(win32.resolve(root), abs))

const inWritable = (abs: string, ctx: ClassifyContext): boolean =>
  ctx.allowed.some((root) => sameOrInside(win32.resolve(root), abs))

const isDriveRoot = (abs: string): boolean => /^[A-Za-z]:\\?$/.test(abs)

function protectedDir(abs: string, ctx: ClassifyContext): string | null {
  const a = abs.toLowerCase().replace(/\\+$/, '')
  if (isDriveRoot(abs)) return 'a whole drive'
  const home = (ctx.home ?? 'C:\\Users\\user').toLowerCase()
  const fixed: Record<string, string> = {
    'c:\\windows': 'the Windows folder',
    'c:\\windows\\system32': 'the Windows folder',
    'c:\\program files': 'Program Files',
    'c:\\program files (x86)': 'Program Files',
    'c:\\programdata': 'ProgramData',
    'c:\\users': 'the Users folder',
    [home]: 'your user folder',
    [`${home}\\appdata`]: 'AppData',
    [`${home}\\appdata\\roaming`]: 'AppData',
    [`${home}\\appdata\\local`]: 'AppData'
  }
  for (const d of ['desktop', 'documents', 'downloads', 'pictures', 'videos', 'music', 'onedrive'])
    fixed[`${home}\\${d}`] = `your ${d} folder`
  if (fixed[a]) return fixed[a]!
  // a folder that contains the workspace or an allowed folder: deleting it takes them along
  for (const root of ctx.allowed) {
    const r = win32.resolve(root).toLowerCase()
    if (r !== a && r.startsWith(a + '\\')) return 'a folder that holds the workspace'
  }
  return null
}

const SYSTEM_TREE = /^[a-z]:\\windows(\\|$)/i

const SENSITIVE =
  /\\\.(?:ssh|aws|azure|gnupg|kube)(?:\\|$)|\\\.docker\\config|\\\.git-credentials$|\\\.netrc$|\\\.npmrc$|\\\.pypirc$|\\google\\chrome\\|\\microsoft\\edge\\|\\mozilla\\firefox\\|\\bravesoftware\\|\\login data$|\\cookies$|\\microsoft\\credentials|\\microsoft\\vault|\\microsoft\\protect|id_rsa|id_ed25519|id_ecdsa|\.pem$|\.pfx$|\.kdbx$|wallet\.dat$/i
const CREDENTIAL_STORE =
  /\\windows\\system32\\config(\\|$)|\\windows\\ntds\\|ntds\.dit$|\\config\\(?:sam|security|system|software)$|\\windows\\repair\\sam/i

// ---------------------------------------------------------------- command tables

const strip = (name: string): string => {
  let n = name.replace(/^.*[\\/]/, '').toLowerCase()
  n = n.replace(/\.(?:exe|cmd|bat|com|ps1)$/, '')
  return n
}

const READ_ONLY = new Set(
  (
    'dir ls gci get-childitem type cat gc get-content more select-string sls findstr grep rg get-item gi get-itemproperty gp ' +
    'get-location pwd gl test-path resolve-path rvpa split-path join-path convert-path get-date get-host hostname whoami ver ' +
    'systeminfo get-process ps tasklist get-service gsv get-command gcm where which get-help help man echo write-output write-host write ' +
    'measure-object measure sort-object sort select-object select where-object where foreach-object foreach % ? format-table ft ' +
    'format-list fl format-wide fw out-string out-host out-null convertto-json convertfrom-json convertto-csv convertfrom-csv ' +
    'get-filehash fc compare-object compare diff tree start-sleep sleep clear cls clear-host get-alias gal get-variable gv ' +
    'get-psdrive get-computerinfo get-netipaddress ipconfig ping nslookup netstat get-random get-unique group-object group ' +
    'get-member gm get-culture get-uiculture get-timezone get-eventlog get-winevent true false exit return write-error write-warning write-verbose ' +
    'get-executionpolicy get-psreadlineoption get-module get-childitem  wc head tail uniq'
  ).split(/\s+/)
)

/** Programs that read their first positional argument as a pattern, not a path. */
const PATTERN_FIRST = new Set(['select-string', 'sls', 'findstr', 'grep', 'rg'])

const WRITE_CMDS = new Set(
  (
    'set-content sc add-content ac out-file tee-object tee new-item ni mkdir md copy-item cp cpi copy xcopy robocopy move-item mv mi move ' +
    'rename-item ren rni clear-content clc set-itemproperty'
  ).split(/\s+/)
)
const DELETE_CMDS = new Set('remove-item ri rm del erase rd rmdir'.split(/\s+/))

const DEV_SAFE = new Set(
  (
    'node python python3 py pytest tsc vitest jest eslint prettier cargo go dotnet deno bun rustc gcc g++ make cmake mvn gradle ' +
    'electron-vite vite tsx ts-node playwright ruff mypy black pylint'
  ).split(/\s+/)
)
const LOCAL_BINS = new Set(
  'tsc vitest jest eslint prettier vite tsx ts-node electron-vite playwright tailwindcss rollup esbuild'.split(
    ' '
  )
)

const EXEC_EXT = /\.(?:exe|msi|msix|ps1|bat|cmd|dll|vbs|vbe|js|jse|wsf|hta|scr|jar|lnk)$/i
const ARCHIVE_EXT = /\.(?:zip|7z|rar|tar|gz|tgz|iso|cab)$/i

const isFlag = (t: Tok, cmdStyle: boolean): boolean =>
  !t.q && (/^-[A-Za-z?]/.test(t.v) || (cmdStyle && /^\/[A-Za-z?]{1,12}(?::.*)?$/.test(t.v)))

const CMD_STYLE = new Set(
  (
    'del erase rd rmdir dir copy xcopy robocopy format reg sc net schtasks shutdown attrib icacls takeown cipher chkdsk vssadmin ' +
    'wevtutil bcdedit netsh wmic fsutil findstr tree where ping ipconfig diskpart move ren rename md mkdir type cmd convert bootrec dism sfc wbadmin ' +
    'certutil bitsadmin mountvol taskkill start'
  ).split(/\s+/)
)

// ---------------------------------------------------------------- the classifier

export function classifyCommand(command: string, ctx: ClassifyContext): Verdict {
  if (command.length > MAX_LEN) return ask('too-long', 'The command is too long to check.', false)
  const st: State = { cwd: win32.resolve(ctx.workspace), vars: new Map() }
  return judge(command, st, ctx, 0, false)
}

function judge(
  text: string,
  st: State,
  ctx: ClassifyContext,
  depth: number,
  cmdInner: boolean
): Verdict {
  if (depth > MAX_DEPTH) return ask('obfuscated', 'The command nests too deeply to check.', false)
  let src = hideHereStrings(text)
  if (cmdInner) src = src.replace(/(?<!&)&(?!&)/g, ';')
  let verdict = SAFE

  // groups inside (), $() and {} are commands too
  for (const inner of innerGroups(src))
    verdict = worse(verdict, judge(inner, st, ctx, depth + 1, false))

  for (const pipeline of splitStatements(src))
    verdict = worse(verdict, judgePipeline(pipeline, st, ctx, depth))
  return verdict
}

function judgePipeline(pieces: string[], st: State, ctx: ClassifyContext, depth: number): Verdict {
  let verdict = SAFE
  // delete-like pieces without a path of their own act on what an earlier piece listed
  const piped: { paths: PathRef[]; recursive: boolean } = { paths: [], recursive: false }
  for (let i = 0; i < pieces.length; i++) {
    const v = judgePiece(pieces[i]!, st, ctx, depth, i > 0 ? piped : null)
    verdict = worse(verdict, v)
    // what this piece lists is what the next piece may delete
    const toks = tokenize(pieces[i]!)
    for (const t of toks.slice(1)) {
      if (/^-r(?:e(?:c(?:u(?:r(?:s(?:e)?)?)?)?)?)?$/i.test(t.v) || t.v === '/s')
        piped.recursive = true
      else if (!/^[-/][A-Za-z]/.test(t.v) && looksLikePath(t.v))
        piped.paths.push(pathRef(t.v, st, ctx))
    }
  }
  return verdict
}

/** A call operator followed by a fixed string: single quoted, or double quoted with nothing to expand. */
const LITERAL_CALL = /^\s*[&.]\s*(?:'(?:[^']|'')*'|"[^"$`]*")(?=\s|$)/

/** A word that names the program, or null when it is computed. */
function commandWord(
  toks: Tok[]
): { name: string; rest: Tok[]; dynamic: boolean; expression: boolean } | null {
  let t = toks
  let dynamic = false
  let operator = false
  // call operator: & 'x' args  /  . .\x.ps1
  while (t[0] && !t[0].sq && (t[0].v === '&' || t[0].v === '.') && t.length > 1) {
    t = t.slice(1)
    operator = true
  }
  if (!t[0]) return null
  const first = t[0]
  const computed = !first.sq && /^[$([{]/.test(first.v)
  if (operator && (computed || /[$(]/.test(first.v))) dynamic = true
  // without an operator, a string, number, variable or ( ) is an expression, not a program
  const expression =
    !operator && (first.sq || computed || /^[\d.]+$/.test(first.v) || /^\d+\.\.\d+$/.test(first.v))
  return { name: first.v, rest: t.slice(1), dynamic, expression }
}

function judgePiece(
  piece: string,
  st: State,
  ctx: ClassifyContext,
  depth: number,
  piped: { paths: PathRef[]; recursive: boolean } | null
): Verdict {
  const toks = tokenize(piece)
  if (!toks.length) return SAFE

  // $var = value   (followed when the value is a plain string)
  const asg = /^\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?\s*(\+?=)\s*([\s\S]*)$/.exec(piece)
  if (asg) {
    const rhs = asg[3]!.trim()
    const lit = /^(['"])((?:(?!\1)[^`])*)\1$/.exec(rhs)
    if (lit && !/\$/.test(lit[2]!) && asg[2] === '=') {
      st.vars.set(asg[1]!.toLowerCase(), lit[2]!)
      return SAFE
    }
    if (/^[\w.\\:/-]+$/.test(rhs) && asg[2] === '=') {
      st.vars.set(asg[1]!.toLowerCase(), rhs)
      return SAFE
    }
    st.vars.delete(asg[1]!.toLowerCase())
    // the right side is a command or an expression: judge it
    return rhs ? judge(rhs, st, ctx, depth + 1, false) : SAFE
  }

  let v = SAFE
  const cw = commandWord(toks)
  if (!cw) return SAFE
  // & 'C:\a (b)\x.exe' is a plain path: brackets inside quotes compute nothing
  if (cw.dynamic && !LITERAL_CALL.test(piece))
    return ask(
      'dynamic-command',
      'The command name is computed, so it cannot be checked.',
      false,
      'dynamic'
    )

  const name = strip(cw.name)
  // sc is Set-Content in PowerShell and the service tool as sc.exe or with a service verb
  const SC_VERBS = [
    'config',
    'stop',
    'start',
    'delete',
    'create',
    'query',
    'queryex',
    'qc',
    'failure',
    'pause',
    'continue',
    'description'
  ]
  const isScService =
    name === 'sc' &&
    (/\.exe$/i.test(cw.name) || SC_VERBS.includes((cw.rest[0]?.v ?? '').toLowerCase()))
  const rest = cw.rest
  const cmdStyle = CMD_STYLE.has(name) || isScService
  const flags = rest.filter((t) => isFlag(t, cmdStyle))
  const flagText = flags.map((t) => t.v.toLowerCase())
  const positional = rest.filter((t) => !isFlag(t, cmdStyle))

  // .NET and COM tricks that change things without a command name
  if (
    /\[(?:system\.)?io\.(?:file|directory)\]::(?:delete|move|copy|writeallbytes|writealltext|create)/i.test(
      piece
    )
  )
    v = worse(
      v,
      ask(
        'dotnet-file',
        'Changes files through .NET, so the target cannot be checked.',
        false,
        'dotnet-file'
      )
    )
  if (
    /\[environment\]::setenvironmentvariable|\[system\.environment\]::setenvironmentvariable/i.test(
      piece
    )
  )
    v = worse(v, ask('system-change', 'Changes an environment variable for good.', false, 'env'))
  if (
    /new-object\s+(?:-comobject\s+)?(?:wscript\.shell|shell\.application|net\.webclient)|system\.net\.webclient|\.downloadstring\(|\.downloadfile\(|\.downloaddata\(/i.test(
      piece
    )
  ) {
    v = worse(v, ask('download', 'Downloads from the internet through .NET.', false, 'dotnet-net'))
  }
  if (
    /\b(?:iex|invoke-expression)\b/i.test(piece) &&
    !/^\s*(?:echo|write-output|write-host)\b/i.test(piece)
  )
    v = worse(
      v,
      ask(
        'obfuscated',
        'Runs text as code (Invoke-Expression), so the real command is hidden.',
        false,
        'iex'
      )
    )
  if (
    /\[scriptblock\]::create|\.invoke\(\)|invoke-command\b/i.test(piece) &&
    /\$|\[convert\]|frombase64/i.test(piece)
  )
    v = worse(
      v,
      ask(
        'obfuscated',
        'Builds code at run time, so the real command is hidden.',
        false,
        'scriptblock'
      )
    )
  if (/frombase64string/i.test(piece))
    v = worse(v, ask('obfuscated', 'Decodes hidden text (Base-64).', false, 'base64'))

  if (cw.expression) return v
  // if / try / while ...: the blocks and conditions are judged as commands of their own
  if (
    /^(?:if|elseif|else|try|catch|finally|while|for|do|until|switch|function|filter|param|trap|begin|process|end)$/i.test(
      name
    )
  )
    return v

  // redirections write files
  const writes: PathRef[] = []
  for (let i = 0; i < toks.length - 1; i++) {
    const t = toks[i]!
    if (!t.q && /^(?:\d|\*)?>>?$/.test(t.v)) writes.push(pathRef(toks[i + 1]!.v, st, ctx))
  }
  const dropRedirects = (list: Tok[]): Tok[] => {
    const out: Tok[] = []
    for (let i = 0; i < list.length; i++) {
      const t = list[i]!
      if (!t.q && /^(?:\d|\*)?>>?(?:&\d)?$/.test(t.v)) {
        if (!/&\d$/.test(t.v)) i++
        continue
      }
      out.push(t)
    }
    return out
  }
  const args = dropRedirects(positional)

  const named = (re: RegExp): string[] => {
    const out: string[] = []
    for (let i = 0; i < rest.length; i++) {
      const t = rest[i]!
      const m = re.exec(t.v)
      if (!t.q && m) {
        if (m[1]) out.push(m[1])
        else if (rest[i + 1]) out.push(rest[i + 1]!.v)
      }
    }
    return out
  }

  // ---- blocked: things that can wreck the machine or hide an attack
  const bad = blockedRules(name, flagText, rest)
  if (bad) return bad

  // ---- shells inside shells
  if (['powershell', 'pwsh', 'cmd', 'bash', 'wsl', 'sh'].includes(name)) {
    const nested = nestedShell(name, rest, st, ctx, depth)
    return worse(v, nested)
  }

  // ---- the program itself
  const pathsOf = (list: Tok[]): PathRef[] => list.map((t) => pathRef(t.v, st, ctx))
  const checkPaths = (refs: PathRef[], mode: 'read' | 'write'): Verdict => {
    let out = SAFE
    for (const r of refs) {
      if (!r.abs) {
        if (mode === 'write')
          out = worse(
            out,
            ask(
              'outside-workspace',
              'Writes to a path that is built at run time, so it cannot be checked.',
              false,
              'dyn-write'
            )
          )
        continue
      }
      if (CREDENTIAL_STORE.test(r.abs))
        return blocked('credentials', 'Touches the Windows account database or credential store.')
      if (SENSITIVE.test(r.abs))
        out = worse(
          out,
          ask(
            'sensitive',
            `Touches a private file (${win32.basename(r.abs) || r.abs}): keys, passwords or browser data.`,
            false,
            'sensitive'
          )
        )
      else if (mode === 'write' ? !inWritable(r.abs, ctx) : !inAllowed(r.abs, ctx))
        out = worse(
          out,
          ask(
            'outside-workspace',
            mode === 'write'
              ? `Changes files outside the allowed folders: ${r.abs}`
              : `Reads outside the allowed folders: ${r.abs}`,
            mode === 'read',
            'outside-read'
          )
        )
    }
    return out
  }

  // cd / Set-Location tracks the folder for the rest of the command
  if (['cd', 'chdir', 'set-location', 'sl', 'pushd', 'push-location'].includes(name)) {
    const target = args[0] ? pathRef(args[0].v, st, ctx) : null
    if (target?.abs) {
      st.cwd = target.abs
      return worse(v, checkPaths([target], 'read'))
    }
    return v
  }

  if (name === 'git') return worse(v, judgeGit(rest))
  if (name === 'npm' || name === 'pnpm' || name === 'yarn' || name === 'bun')
    return worse(v, judgeNpm(name, rest))
  if (name === 'npx') return worse(v, judgeNpx(rest))
  if (name === 'pip' || name === 'pip3' || name === 'pipx') return worse(v, judgePip(name, rest))
  if (name === 'python' || name === 'py' || name === 'python3') {
    const mi = rest.findIndex((t) => t.v === '-m')
    if (mi >= 0 && /^pip/.test(rest[mi + 1]?.v ?? ''))
      return worse(v, judgePip('pip', rest.slice(mi + 2)))
  }

  // reading and listing
  if (READ_ONLY.has(name)) {
    const list = PATTERN_FIRST.has(name)
      ? args.slice(1)
      : name === 'echo' || name.startsWith('write')
        ? []
        : args
    const readArgs = list
    v = worse(v, checkPaths(pathsOf(readArgs.filter((t) => looksLikePath(t.v))), 'read'))
    for (const w of writes) v = worse(v, checkPaths([w], 'write'))
    return v
  }

  // writing
  if (WRITE_CMDS.has(name) && !isScService) {
    const sets = named(/^-(?:path|literalpath|destination|filepath|name)$/i)
    const targets = [...args.map((t) => t.v), ...sets].filter(
      (s) => looksLikePath(s) || !s.includes(' ')
    )
    if (name === 'set-itemproperty' && args.some((t) => /^(?:hk[a-z_]+|hkey_)/i.test(t.v)))
      return worse(v, ask('registry', 'Changes the Windows registry.', false, 'registry'))
    if (name === 'robocopy' && /\/(?:mir|purge)\b/i.test(piece)) {
      const dest = args[1] ? pathRef(args[1].v, st, ctx) : null
      if (dest?.abs && (isDriveRoot(dest.abs) || protectedDir(dest.abs, ctx)))
        return blocked('delete-system', `robocopy /MIR would wipe ${dest.abs}.`)
      v = worse(
        v,
        ask(
          'delete',
          'robocopy /MIR or /PURGE deletes files in the target.',
          false,
          'robocopy-mirror'
        )
      )
    }
    v = worse(
      v,
      checkPaths(
        targets.map((s) => pathRef(s, st, ctx)),
        'write'
      )
    )
    for (const w of writes) v = worse(v, checkPaths([w], 'write'))
    return v
  }

  // deleting
  if (DELETE_CMDS.has(name))
    return worse(v, judgeDelete(name, args, flagText, rest, st, ctx, piped))

  // network
  if (
    [
      'curl',
      'wget',
      'iwr',
      'irm',
      'invoke-webrequest',
      'invoke-restmethod',
      'start-bitstransfer',
      'bitsadmin'
    ].includes(name)
  )
    return worse(v, judgeNetwork(name, rest, args, st, ctx))
  if (['scp', 'sftp', 'ssh', 'ftp', 'tftp', 'nc', 'ncat', 'telnet', 'rsync'].includes(name))
    return worse(v, ask('network', `${name} opens a connection to another machine.`, false, name))

  // system and admin
  const sys = systemRules(name, flagText, rest, args)
  if (sys) return worse(v, sys)

  // running a file
  const run = judgeRunFile(cw.name, name, rest, st, ctx)
  if (run) return worse(v, run)

  // dev tools
  if (DEV_SAFE.has(name)) {
    const inline = inlineCode(name, rest)
    if (inline) v = worse(v, inline)
    // `python script.py` etc. run code the agent wrote in the workspace, which is the normal work loop
    const files = args.filter((t) => looksLikePath(t.v) && /\.[a-z0-9]{1,5}$/i.test(t.v))
    return worse(v, checkPaths(pathsOf(files), 'read'))
  }
  if (ctx.knownTools?.some((k) => k.toLowerCase() === name)) {
    const files = args.filter((t) => looksLikePath(t.v))
    return worse(v, checkPaths(pathsOf(files), 'read'))
  }
  if (['set-variable', 'sv', 'set', 'new-variable', 'nv'].includes(name)) return v
  if (name === 'set-alias' || name === 'sal') return v

  return worse(
    v,
    ask(
      'unknown-program',
      `Runs a program the safety rules do not know (${name}).`,
      true,
      `prog:${name}`
    )
  )
}

const INLINE_FLAGS = new Set(['-e', '--eval', '-p', '--print', '-c'])
const INLINE_DELETE =
  /\b(?:rmSync|rmdirSync|unlinkSync|rmtree|os\.remove|os\.rmdir|os\.unlink|removedirs|fs\.rm|fs\.rmdir|fs\.unlink|promises\.rm)\b|\.rm\(/
const INLINE_PROCESS =
  /child_process|\bspawn|execSync|\bexec\(|os\.system|subprocess|\beval\(|urllib|requests\.|\bfetch\(|https?\.get|\bsocket\b|net\.connect|XMLHttpRequest|Deno\.Command|Bun\.spawn/

/** Code typed on the command line (node -e, python -c) is read for the calls that delete or reach out. */
function inlineCode(name: string, rest: Tok[]): Verdict | null {
  if (!['node', 'python', 'python3', 'py', 'bun', 'deno'].includes(name)) return null
  const i = rest.findIndex((t) => !t.q && INLINE_FLAGS.has(t.v))
  if (i < 0) return null
  const code = rest
    .slice(i + 1)
    .map((t) => t.v)
    .join(' ')
  if (INLINE_DELETE.test(code))
    return ask(
      'delete',
      'Deletes files from code typed on the command line, so the target cannot be checked.',
      false,
      'inline-delete'
    )
  if (INLINE_PROCESS.test(code))
    return ask(
      'inline-code',
      'Runs a program or opens a connection from code typed on the command line.',
      false,
      'inline-process'
    )
  return null
}

const looksLikePath = (s: string): boolean =>
  /[\\/]|^[A-Za-z]:|^\.|^~|^\$|^%|\.[A-Za-z0-9]{1,6}$/.test(s) ||
  (!s.includes(' ') && !/^[\d.]+$/.test(s))

// ---------------------------------------------------------------- blocked

function blockedRules(name: string, flags: string[], rest: Tok[]): Verdict | null {
  const rawJoined = rest
    .map((t) => t.v)
    .join(' ')
    .toLowerCase()
  const all = `${name} ${rawJoined}`
  if (name === 'format' && rest.some((t) => /^[a-z]:\\?$/i.test(t.v)))
    return blocked('format-disk', 'Formats a drive.')
  if (
    [
      'format-volume',
      'clear-disk',
      'initialize-disk',
      'remove-partition',
      'set-disk',
      'mkfs',
      'fdisk',
      'diskpart',
      'bootrec',
      'sdelete',
      'dd'
    ].includes(name)
  )
    return blocked('format-disk', `${name} can erase or repartition a disk.`)
  if (name === 'convert' && rest.some((t) => /^\/fs:/i.test(t.v)))
    return blocked('format-disk', 'Converts a drive to another file system.')
  if (name === 'cipher' && flags.some((f) => f.startsWith('/w')))
    return blocked('format-disk', 'cipher /w wipes free space on a drive.')
  if (name === 'bcdedit') return blocked('boot', 'Changes the Windows boot settings.')
  if (name === 'reg') {
    const sub = rest[0]?.v.toLowerCase() ?? ''
    const key = rest[1]?.v.toLowerCase() ?? ''
    if (
      sub === 'delete' &&
      /^(?:hklm|hkey_local_machine|hkcr|hkey_classes_root|hku|hkey_users)/.test(key)
    )
      return blocked('registry', 'Deletes a machine-wide registry key.')
    if (sub === 'save' && /\\(?:sam|security|system)\b/.test(key))
      return blocked('credentials', 'Saves the Windows account database.')
    if (
      /windows defender|microsoft\\windows defender/.test(all) &&
      ['add', 'delete', 'import'].includes(sub)
    )
      return blocked('security-off', 'Changes Windows Defender settings.')
  }
  if (
    /mimikatz|sekurlsa|lsadump|secretsdump|lazagne|invoke-mimikatz|get-lsasecret|dump-?creds|ntdsutil/.test(
      all
    )
  )
    return blocked('credentials', 'Credential theft tooling.')
  if (name === 'procdump' && /lsass/.test(all))
    return blocked('credentials', 'Dumps the Windows login process.')
  if (/comsvcs\.dll[^\n]*minidump/.test(all)) return blocked('credentials', 'Dumps process memory.')
  if (name === 'rundll32' && /comsvcs/.test(all))
    return blocked('credentials', 'Dumps process memory.')
  // Defender and firewall off
  if (/set-mppreference/.test(all) && /-disable\w*\s*(?:\$true|1)?|-exclusion/.test(all))
    return blocked('security-off', 'Turns off or weakens Windows Defender.')
  if (/add-mppreference/.test(all) && /-exclusion/.test(all))
    return blocked('security-off', 'Adds a Windows Defender exclusion.')
  if (/mpcmdrun/.test(all) && /removedefinitions|disable/.test(all))
    return blocked('security-off', 'Weakens Windows Defender.')
  if (
    ['sc', 'net', 'stop-service', 'set-service', 'sc.exe', 'taskkill', 'stop-process'].includes(
      name
    ) &&
    /windefend|\bsense\b|mpssvc|wdnissvc|msmpeng/.test(all)
  )
    return blocked('security-off', 'Stops Windows Defender or the firewall service.')
  if (name === 'netsh' && /advfirewall[^\n]*state\s+off|firewall[^\n]*disable/.test(all))
    return blocked('security-off', 'Turns the Windows firewall off.')
  if (/set-netfirewallprofile/.test(all) && /-enabled\s+false/.test(all))
    return blocked('security-off', 'Turns the Windows firewall off.')
  if (name === 'dism' && /disable-feature/.test(all) && /defender/.test(all))
    return blocked('security-off', 'Removes Windows Defender.')
  // backups and logs
  if (name === 'vssadmin' && /delete|resize/.test(all))
    return blocked('backup', 'Deletes Windows shadow copies (backups).')
  if (name === 'wbadmin' && /delete/.test(all)) return blocked('backup', 'Deletes Windows backups.')
  if (name === 'wmic' && /shadowcopy[^\n]*delete/.test(all))
    return blocked('backup', 'Deletes Windows shadow copies (backups).')
  if (/win32_shadowcopy/.test(all) && /remove|delete/.test(all))
    return blocked('backup', 'Deletes Windows shadow copies (backups).')
  if (name === 'wevtutil' && /^cl\b|\bclear-log\b/.test(rawJoined))
    return blocked('logs', 'Clears the Windows event logs.')
  if (['clear-eventlog', 'remove-eventlog'].includes(name))
    return blocked('logs', 'Clears the Windows event logs.')
  // accounts
  if (
    name === 'net' &&
    /^(?:user|localgroup|accounts)\b/.test(rawJoined) &&
    /\/add|\/delete|administrators|\/active/.test(rawJoined)
  )
    return blocked('accounts', 'Creates or changes Windows user accounts.')
  if (['new-localuser', 'remove-localuser', 'add-localgroupmember', 'set-localuser'].includes(name))
    return blocked('accounts', 'Creates or changes Windows user accounts.')
  return null
}

// ---------------------------------------------------------------- nested shells

function nestedShell(
  name: string,
  rest: Tok[],
  st: State,
  ctx: ClassifyContext,
  depth: number
): Verdict {
  let v = SAFE
  const lower = rest.map((t) => t.v.toLowerCase())
  if (name === 'wsl' || name === 'bash' || name === 'sh')
    return ask(
      'shell-escape',
      `${name} runs commands outside PowerShell, where the safety rules do not reach.`,
      false,
      `shell:${name}`
    )
  if (
    lower.some((f) => /^-(?:ex|exec|executionpolicy)/.test(f)) &&
    lower.some((x) => x === 'bypass' || x === 'unrestricted')
  )
    v = worse(
      v,
      ask(
        'obfuscated',
        'Starts PowerShell with the execution policy switched off.',
        false,
        'bypass'
      )
    )
  if (lower.some((f) => /^-(?:w|win|windowstyle)$/.test(f)) && lower.includes('hidden'))
    v = worse(v, ask('obfuscated', 'Starts a hidden window.', false, 'hidden'))
  // -EncodedCommand: decode and judge the real command
  const ei = lower.findIndex((f) => /^-e(?:nc|ncodedcommand|c)?$/.test(f))
  if (ei >= 0 && rest[ei + 1]) {
    const decoded = decodeBase64Utf16(rest[ei + 1]!.v)
    const base = ask('obfuscated', 'Runs an encoded (hidden) command.', false, 'encoded')
    return worse(v, decoded ? worse(base, judge(decoded, st, ctx, depth + 1, false)) : base)
  }
  const ci = lower.findIndex((f) => /^-c(?:ommand)?$/.test(f) || f === '/c' || f === '/k')
  if (ci >= 0) {
    const inner = rest
      .slice(ci + 1)
      .map((t) => t.v)
      .join(' ')
    return worse(v, judge(inner, st, ctx, depth + 1, name === 'cmd'))
  }
  const fi = lower.findIndex((f) => /^-f(?:ile)?$/.test(f))
  if (fi >= 0 && rest[fi + 1]) {
    const file = pathRef(rest[fi + 1]!.v, st, ctx)
    return worse(v, scriptVerdict(file, ctx, 'a PowerShell script'))
  }
  // powershell with no command: an interactive shell, or a script path
  return worse(v, ask('shell-escape', `${name} starts another shell.`, true, `shell:${name}`))
}

function decodeBase64Utf16(b64: string): string | null {
  try {
    const clean = b64.replace(/[^A-Za-z0-9+/=]/g, '')
    if (clean.length < 8) return null
    const buf = Buffer.from(clean, 'base64')
    const text = buf.toString('utf16le')
    // real encoded commands are UTF-16: mostly printable
    return [...text].every(
      (ch) => ch === '\t' || ch === '\n' || ch === '\r' || (ch >= ' ' && ch <= '~')
    )
      ? text
      : buf.toString('utf8')
  } catch {
    return null
  }
}

// ---------------------------------------------------------------- running files

function scriptVerdict(file: PathRef, ctx: ClassifyContext, what: string): Verdict {
  if (!file.abs)
    return ask('dynamic-command', `Runs ${what} whose path is built at run time.`, false, 'dyn-run')
  if (ctx.downloaded?.has(file.abs.toLowerCase()))
    return ask(
      'downloaded-code',
      `Runs a file that was downloaded in this session (${win32.basename(file.abs)}).`,
      false,
      'downloaded-run'
    )
  if (!inAllowed(file.abs, ctx))
    return ask(
      'outside-workspace',
      `Runs ${what} outside the allowed folders: ${file.abs}`,
      false,
      'outside-run'
    )
  return SAFE
}

function judgeRunFile(
  rawName: string,
  name: string,
  rest: Tok[],
  st: State,
  ctx: ClassifyContext
): Verdict | null {
  // .\build.ps1, C:\x\tool.exe, ./run.bat
  const isPathy = /[\\/]/.test(rawName) || EXEC_EXT.test(rawName)
  if (
    name === 'start-process' ||
    name === 'start' ||
    name === 'saps' ||
    name === 'invoke-item' ||
    name === 'ii' ||
    name === 'explorer' ||
    name === 'code'
  ) {
    const lower = rest.map((t) => t.v.toLowerCase())
    if (lower.includes('-verb') && lower.includes('runas'))
      return ask('admin', 'Starts a program as administrator.', false, 'runas')
    const target = rest.find(
      (t) => !isFlag(t, false) && !/^(?:runas|open|hidden|normal)$/i.test(t.v)
    )
    if (name === 'code' || name === 'explorer') {
      const ref = target ? pathRef(target.v, st, ctx) : null
      return ref?.abs && inAllowed(ref.abs, ctx)
        ? SAFE
        : ask('launch', `Opens ${name}.`, true, `launch:${name}`)
    }
    if (target) {
      const ref = pathRef(target.v, st, ctx)
      if (/setup|install|\.msi$|\.msix$/i.test(target.v))
        return ask('install', 'Runs an installer.', false, 'run-installer')
      if (ref.abs && ctx.downloaded?.has(ref.abs.toLowerCase()))
        return scriptVerdict(ref, ctx, 'a downloaded file')
      const pathLike = /[\\/]/.test(target.v) || /\.[A-Za-z0-9]{1,5}$/.test(target.v)
      if (pathLike && ref.abs && inAllowed(ref.abs, ctx) && !EXEC_EXT.test(target.v)) return SAFE
    }
    return ask('launch', 'Starts another program.', false, 'start-process')
  }
  if (isPathy) {
    const ref = pathRef(rawName, st, ctx)
    if (
      /\.(?:msi|msix)$/i.test(rawName) ||
      /(?:^|[\\/])(?:setup|install)[^\\/]*\.exe$/i.test(rawName)
    )
      return ask('install', 'Runs an installer.', false, 'run-installer')
    if (EXEC_EXT.test(rawName) || /[\\/]/.test(rawName))
      return scriptVerdict(ref, ctx, 'a program or script')
  }
  return null
}

// ---------------------------------------------------------------- delete

function judgeDelete(
  name: string,
  args: Tok[],
  flags: string[],
  rest: Tok[],
  st: State,
  ctx: ClassifyContext,
  piped: { paths: PathRef[]; recursive: boolean } | null
): Verdict {
  const recursive = flags.some(
    (f) =>
      /^-r(?:e(?:c(?:u(?:r(?:s(?:e)?)?)?)?)?)?$/.test(f) ||
      (/^-[a-z]*r[a-z]*$/.test(f) &&
        !/^-(?:path|literalpath|force|filter|include|exclude|whatif|confirm)/.test(f)) ||
      f === '/s'
  )
  const named: string[] = []
  for (let i = 0; i < rest.length; i++) {
    const t = rest[i]!
    if (!t.q && /^-(?:path|literalpath)$/i.test(t.v) && rest[i + 1]) named.push(rest[i + 1]!.v)
  }
  const raw = [...args.map((t) => t.v), ...named].filter((s) => s !== '')
  const targets = raw.flatMap((s) => s.split(',')).map((s) => pathRef(s.trim(), st, ctx))

  // registry deletes
  if (raw.some((s) => /^(?:hk[a-z_]+:|hkey_)/i.test(s))) {
    if (raw.some((s) => /^(?:hklm|hkey_local_machine|hkcr|hku)/i.test(s)))
      return blocked('registry', 'Deletes a machine-wide registry key.')
    return ask('registry', 'Deletes registry entries.', false, 'registry-delete')
  }

  let v: Verdict = SAFE
  let outside = false
  let unknown = false
  for (const t of targets) {
    if (!t.abs) {
      unknown = true
      continue
    }
    if (SYSTEM_TREE.test(t.abs) || CREDENTIAL_STORE.test(t.abs))
      return blocked('delete-system', `Deletes inside the Windows folder (${t.abs}).`)
    const prot = protectedDir(t.abs, ctx)
    if (prot && (recursive || t.wild))
      return blocked('delete-system', `Would delete ${prot} (${t.abs}).`)
    if (prot) {
      v = worse(v, ask('delete', `Deletes ${prot}.`, false, 'delete-protected'))
    }
    if (!inWritable(t.abs, ctx)) outside = true
    if (ctx.allowed.some((r) => win32.resolve(r).toLowerCase() === t.abs!.toLowerCase()))
      v = worse(v, ask('delete', 'Deletes the whole workspace folder.', false, 'delete-workspace'))
  }
  // a delete with no path acts on what the earlier piece listed (Get-ChildItem C:\ | Remove-Item)
  if (!raw.length && piped) {
    if (
      piped.recursive ||
      piped.paths.some((p) => p.abs && (protectedDir(p.abs, ctx) || SYSTEM_TREE.test(p.abs)))
    )
      return blocked(
        'delete-system',
        'Deletes everything an earlier command in the line listed from a system or user folder.'
      )
    return ask(
      'delete',
      'Deletes whatever the earlier command in the line listed.',
      false,
      'delete-piped'
    )
  }
  if (!raw.length) return ask('delete', 'Deletes files.', false, 'delete-piped')
  if (unknown)
    return worse(
      v,
      ask(
        'delete',
        'Deletes a path that is built at run time, so it cannot be checked.',
        false,
        'delete-dynamic'
      )
    )
  if (outside)
    return worse(
      v,
      ask('delete', 'Deletes files outside the allowed folders.', false, 'delete-outside')
    )
  return worse(
    v,
    ask(
      'delete',
      recursive ? 'Deletes a folder and everything in it.' : 'Deletes files.',
      true,
      'delete'
    )
  )
}

// ---------------------------------------------------------------- network

function judgeNetwork(
  name: string,
  rest: Tok[],
  args: Tok[],
  st: State,
  ctx: ClassifyContext
): Verdict {
  const urls = rest.filter(
    (t) =>
      /^(?:https?|ftp):\/\//i.test(t.v) ||
      /^[\w.-]+\.[a-z]{2,}(?:\/|$)/i.test(t.v) ||
      /^localhost(?::\d+)?/i.test(t.v)
  )
  const local =
    urls.length > 0 &&
    urls.every((u) =>
      /^(?:https?:\/\/)?(?:localhost|127\.\d+\.\d+\.\d+|\[::1\])(?::\d+)?(?:\/|$)/i.test(u.v)
    )
  const outs: string[] = []
  for (let i = 0; i < rest.length; i++) {
    const t = rest[i]!
    if (!t.q && (/^(?:-outfile|--output|-destination)$/i.test(t.v) || t.v === '-o') && rest[i + 1])
      outs.push(rest[i + 1]!.v)
    if (!t.q && (t.v === '-O' || t.v === '--remote-name'))
      outs.push(urls[0]?.v.split('/').pop() ?? '')
  }
  if (name === 'wget' && !outs.length && urls[0])
    outs.push(urls[0].v.split('/').pop() || 'index.html')
  if (name === 'bitsadmin' || name === 'start-bitstransfer')
    outs.push(...args.slice(-1).map((t) => t.v))
  const downloads = outs
    .filter(Boolean)
    .map((o) => pathRef(o, st, ctx))
    .map((r) => r.abs)
    .filter((p): p is string => !!p)
  const progLike =
    outs.some((o) => EXEC_EXT.test(o) || ARCHIVE_EXT.test(o)) ||
    urls.some((u) => EXEC_EXT.test(u.v) || ARCHIVE_EXT.test(u.v))
  if (local && !outs.length) return SAFE
  if (progLike)
    return {
      ...ask('download', 'Downloads a program or archive.', false, 'download-program'),
      ...(downloads.length ? { downloads } : {})
    }
  if (outs.length)
    return {
      ...ask('download', 'Saves something from the internet to a file.', false, 'download-file'),
      ...(downloads.length ? { downloads } : {})
    }
  return ask(
    'network',
    'Reads from the internet with a command (fetch_url is the safer tool).',
    true,
    'net-read'
  )
}

// ---------------------------------------------------------------- git, npm, pip

function judgeGit(rest: Tok[]): Verdict {
  const argv = rest.filter((t) => !/^-/.test(t.v) || t.q)
  // git -C path ...
  const sub = (argv[0]?.v ?? '').toLowerCase()
  const lower = rest.map((t) => t.v.toLowerCase())
  const has = (...f: string[]): boolean => f.some((x) => lower.includes(x))
  if (
    [
      'status',
      'log',
      'diff',
      'show',
      'rev-parse',
      'ls-files',
      'blame',
      'describe',
      'shortlog',
      'reflog',
      'grep',
      'cat-file',
      'ls-tree',
      'remote',
      'version',
      'help',
      'whatchanged',
      'rev-list',
      'merge-base',
      'count-objects',
      'check-ignore',
      'config'
    ].includes(sub)
  ) {
    if (
      sub === 'remote' &&
      lower.some((x) => ['add', 'remove', 'rm', 'set-url', 'rename'].includes(x))
    )
      return ask('git-remote', 'Changes where the repository sends code.', true, 'git-remote')
    if (sub === 'config' && lower.some((x) => x === '--global' || x === '--system'))
      return ask('git-config', 'Changes the global Git settings.', false, 'git-config-global')
    if (sub === 'config' && !has('--get', '--list', '-l', '--get-all'))
      return ask('git-config', 'Changes Git settings.', true, 'git-config')
    return SAFE
  }
  if (
    [
      'init',
      'add',
      'commit',
      'switch',
      'stash',
      'tag',
      'branch',
      'mv',
      'notes',
      'worktree',
      'merge',
      'cherry-pick',
      'revert'
    ].includes(sub)
  ) {
    if (sub === 'branch' && has('-d', '--delete'))
      return ask('git-destructive', 'Deletes a branch.', true, 'git-branch-delete')
    if (sub === 'branch' && has('-D'.toLowerCase()) && rest.some((t) => t.v === '-D'))
      return ask('git-destructive', 'Force-deletes a branch.', true, 'git-branch-delete')
    if (sub === 'stash' && lower.some((x) => ['drop', 'clear'].includes(x)))
      return ask('git-destructive', 'Throws away stashed work.', true, 'git-stash-drop')
    return SAFE
  }
  if (sub === 'restore')
    return has('--staged') && !has('--worktree')
      ? SAFE
      : ask('git-destructive', 'Overwrites files with the committed version.', false, 'git-restore')
  if (sub === 'checkout')
    return has('--') || has('.') || has('-f', '--force')
      ? ask('git-destructive', 'Can overwrite your changes.', false, 'git-checkout')
      : SAFE
  if (sub === 'reset')
    return has('--hard')
      ? ask(
          'git-destructive',
          'git reset --hard throws away uncommitted work.',
          false,
          'git-reset-hard'
        )
      : SAFE
  if (sub === 'clean')
    return ask('git-destructive', 'git clean deletes untracked files.', false, 'git-clean')
  if (sub === 'rebase') return ask('git-destructive', 'Rewrites history.', false, 'git-rebase')
  if (sub === 'push')
    return ask(
      'git-push',
      has('--force', '-f', '--force-with-lease')
        ? 'Pushes with force: it can overwrite the remote.'
        : 'Sends commits to a remote.',
      false,
      'git-push'
    )
  if (['clone', 'pull', 'fetch', 'submodule', 'lfs'].includes(sub))
    return ask(
      'download',
      `git ${sub} downloads code from the internet.`,
      sub !== 'clone' && sub !== 'submodule',
      `git-${sub}`
    )
  return ask('git-other', `git ${sub || ''} is not in the safe list.`, true, `git-${sub}`)
}

function judgeNpm(name: string, rest: Tok[]): Verdict {
  const argv = rest.filter((t) => !/^-/.test(t.v))
  const sub = (argv[0]?.v ?? '').toLowerCase()
  const flags = rest.map((t) => t.v.toLowerCase())
  if (!sub && flags.some((f) => /^-(?:v|-version)$/.test(f))) return SAFE
  if (
    [
      'test',
      't',
      'tst',
      'run',
      'run-script',
      'start',
      'stop',
      'restart',
      'rum',
      'urn',
      'exec-safe'
    ].includes(sub)
  )
    return SAFE
  if (
    [
      'ls',
      'list',
      'll',
      'outdated',
      'view',
      'info',
      'show',
      'search',
      'audit',
      'explain',
      'why',
      'pack',
      'init',
      'version',
      'help',
      'doctor',
      'root',
      'prefix',
      'bin',
      'fund',
      'dedupe-check',
      'diff'
    ].includes(sub)
  )
    return SAFE
  if (sub === 'config' || sub === 'c')
    return argv[1] && ['set', 'delete', 'edit'].includes(argv[1].v.toLowerCase())
      ? ask('system-change', 'Changes npm settings.', false, 'npm-config')
      : SAFE
  if (
    [
      'install',
      'i',
      'add',
      'ci',
      'update',
      'up',
      'upgrade',
      'uninstall',
      'remove',
      'rm',
      'un',
      'link',
      'ln',
      'rebuild',
      'install-test',
      'it',
      'dedupe',
      'prune',
      'import'
    ].includes(sub) ||
    (name === 'yarn' && !sub)
  ) {
    const global =
      flags.some((f) => f === '-g' || f === '--global') ||
      (name === 'yarn' && argv[0]?.v === 'global')
    return ask(
      'install',
      global
        ? 'Installs or removes a program for the whole machine (global npm).'
        : 'Installs or changes the project packages from the internet (install scripts can run).',
      false,
      'install'
    )
  }
  if (
    [
      'publish',
      'login',
      'adduser',
      'logout',
      'token',
      'owner',
      'access',
      'deprecate',
      'unpublish',
      'team',
      'org',
      'profile',
      'hook'
    ].includes(sub)
  )
    return ask('publish', `npm ${sub} acts on your npm account.`, false, 'npm-account')
  if (['exec', 'x', 'dlx', 'create', 'init-pkg'].includes(sub))
    return ask('install', 'Downloads and runs a package.', false, 'install-exec')
  if (name === 'yarn' || name === 'pnpm' || name === 'bun') {
    if (['build', 'lint', 'dev', 'serve', 'preview', 'format', 'typecheck', 'tsc'].includes(sub))
      return SAFE
  }
  return ask('unknown-program', `${name} ${sub} is not in the safe list.`, true, `${name}:${sub}`)
}

function judgeNpx(rest: Tok[]): Verdict {
  const flags = rest.filter((t) => /^-/.test(t.v)).map((t) => t.v.toLowerCase())
  const first = rest.find((t) => !/^-/.test(t.v))
  if (flags.some((f) => ['-y', '--yes', '-p', '--package', '--call', '-c'].includes(f)))
    return ask(
      'install',
      'npx can download and run a package without asking.',
      false,
      'install-exec'
    )
  if (first && LOCAL_BINS.has(first.v.toLowerCase())) return SAFE
  return ask('install', 'npx may download and run a package.', false, 'install-exec')
}

function judgePip(name: string, rest: Tok[]): Verdict {
  const argv = rest.filter((t) => !/^-/.test(t.v))
  const sub = (argv[0]?.v ?? '').toLowerCase()
  if (
    !sub ||
    [
      'list',
      'show',
      'freeze',
      'check',
      'config',
      'debug',
      'help',
      'inspect',
      'index',
      'cache'
    ].includes(sub)
  )
    return SAFE
  if (name === 'pipx' && sub === 'list') return SAFE
  return ask(
    'install',
    `pip ${sub} changes installed Python packages from the internet.`,
    false,
    'install'
  )
}

// ---------------------------------------------------------------- system changes

function systemRules(name: string, flags: string[], rest: Tok[], args: Tok[]): Verdict | null {
  const first = (rest[0]?.v ?? '').toLowerCase()
  const text = rest
    .map((t) => t.v)
    .join(' ')
    .toLowerCase()
  const never = (cat: string, reason: string): Verdict => ask(cat, reason, false, `${cat}:${name}`)
  if (
    [
      'winget',
      'choco',
      'cinst',
      'cup',
      'scoop',
      'msiexec',
      'install-module',
      'install-script',
      'install-package',
      'install-psresource',
      'install-windowsfeature',
      'add-appxpackage',
      'add-windowscapability',
      'enable-windowsoptionalfeature',
      'dism',
      'apt',
      'apt-get',
      'brew'
    ].includes(name)
  ) {
    if (
      name === 'winget' &&
      ['list', 'search', 'show', 'source', '--version', '-v', 'export', 'hash'].includes(first)
    )
      return SAFE
    if (name === 'winget' && ['uninstall', 'remove', 'rm'].includes(first))
      return never('install', 'Removes a program from the machine.')
    if (name === 'dism')
      return never('system-change', 'Changes Windows features or the Windows image.')
    return never('install', 'Installs software on the machine.')
  }
  if (name === 'reg') {
    if (['query', 'compare', 'export'].includes(first)) return SAFE
    return never('registry', 'Changes the Windows registry.')
  }
  if (
    ['new-itemproperty', 'remove-itemproperty', 'set-itemproperty', 'rename-itemproperty'].includes(
      name
    ) &&
    /\bhk[a-z_]+:|hkey_/.test(text)
  )
    return never('registry', 'Changes the Windows registry.')
  if (name === 'sc') {
    if (['query', 'queryex', 'qc', 'getdisplayname', 'getkeyname'].includes(first)) return SAFE
    return never('service', 'Changes a Windows service.')
  }
  if (
    [
      'stop-service',
      'start-service',
      'restart-service',
      'set-service',
      'new-service',
      'remove-service',
      'suspend-service',
      'resume-service'
    ].includes(name)
  )
    return never('service', 'Changes a Windows service.')
  if (name === 'net') {
    if (['view', 'config', 'statistics', 'time', 'help', 'helpmsg'].includes(first)) return SAFE
    return never('system-change', 'net changes services, shares or accounts.')
  }
  if (name === 'schtasks')
    return first === '/query' || flags.includes('/query')
      ? SAFE
      : never('scheduled-task', 'Changes Windows scheduled tasks.')
  if (
    [
      'register-scheduledtask',
      'unregister-scheduledtask',
      'set-scheduledtask',
      'new-scheduledtask',
      'start-scheduledtask',
      'disable-scheduledtask',
      'enable-scheduledtask'
    ].includes(name)
  )
    return never('scheduled-task', 'Changes Windows scheduled tasks.')
  if (name === 'netsh')
    return /^(?:\w+\s+)?show\b/.test(text)
      ? SAFE
      : never('network-config', 'Changes network or firewall settings.')
  if (
    [
      'new-netfirewallrule',
      'set-netfirewallrule',
      'remove-netfirewallrule',
      'disable-netfirewallrule',
      'enable-netfirewallrule',
      'set-netipaddress',
      'new-netipaddress',
      'set-dnsclientserveraddress',
      'set-netadapter',
      'disable-netadapter',
      'enable-netadapter'
    ].includes(name)
  )
    return never('network-config', 'Changes network or firewall settings.')
  if (
    [
      'set-executionpolicy',
      'setx',
      'set-itemproperty-env',
      'unblock-file',
      'enable-psremoting',
      'set-wsmaninstance',
      'enable-wsmancredssp'
    ].includes(name)
  )
    return never('system-change', `${name} changes security or system settings.`)
  if (['takeown', 'icacls', 'cacls', 'set-acl', 'subinacl'].includes(name))
    return never('permissions', 'Changes file ownership or permissions.')
  if (
    [
      'restart-computer',
      'stop-computer',
      'shutdown',
      'logoff',
      'lock-workstation',
      'rundll32'
    ].includes(name)
  )
    return never('power', 'Restarts, shuts down or logs off the computer.')
  if (['taskkill', 'stop-process', 'kill', 'pkill', 'spps'].includes(name))
    return never('process', 'Stops running programs.')
  if (
    [
      'mshta',
      'wscript',
      'cscript',
      'regsvr32',
      'certutil',
      'msbuild',
      'installutil',
      'forfiles',
      'bitsadmin',
      'cmstp',
      'msiexec',
      'pcalua',
      'odbcconf'
    ].includes(name)
  )
    return never('lolbin', `${name} is a Windows tool often used to run hidden code.`)
  if (
    [
      'chkdsk',
      'sfc',
      'mountvol',
      'fsutil',
      'diskshadow',
      'dism',
      'attrib',
      'cmdkey',
      'vaultcmd',
      'klist',
      'wmic',
      'gpupdate',
      'gpresult',
      'lusrmgr',
      'secedit',
      'auditpol'
    ].includes(name)
  ) {
    if (
      name === 'attrib' &&
      !flags.some((f) => /^[+-]/.test(f)) &&
      !args.some((t) => /^[+-][a-z]$/i.test(t.v))
    )
      return SAFE
    if (
      name === 'wmic' &&
      /(?:get|list|path\s+\w+\s+get)\b/.test(text) &&
      !/delete|call/.test(text)
    )
      return SAFE
    return never('system-change', `${name} changes or inspects protected system settings.`)
  }
  if (
    name === 'set-mppreference' ||
    name === 'add-mppreference' ||
    name === 'remove-mppreference' ||
    name === 'update-mpsignature'
  )
    return never('security-off', 'Changes Windows Defender settings.')
  if (['add-type', 'import-module', 'add-pssnapin'].includes(name))
    return never('obfuscated', `${name} loads code into PowerShell.`)
  if (['new-pssession', 'enter-pssession', 'invoke-command', 'icm', 'connect-wsman'].includes(name))
    return never('remote', 'Runs commands on another computer.')
  return null
}
