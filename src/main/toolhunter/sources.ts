import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Candidate, ToolSource } from '@shared/tools'
import { USER_AGENT, type Fetcher } from '../web/net'

export class SourceError extends Error {}

/** A program the search needs (winget) is not there. Retrying cannot help. */
export class MissingToolError extends SourceError {}

/** Runs a program and returns its output; null when the program is not installed. */
export type ExecFn = (
  file: string,
  args: string[],
  timeoutMs: number
) => Promise<{ code: number; stdout: string } | null>

function runOnce(file: string, args: string[], timeoutMs: number): ReturnType<ExecFn> {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 4_000_000, encoding: 'utf8' },
      (err, stdout) => {
        if (!err) return resolve({ code: 0, stdout })
        const e = err as NodeJS.ErrnoException & { code?: number | string }
        if (e.code === 'ENOENT') return resolve(null)
        resolve({ code: typeof e.code === 'number' ? e.code : 1, stdout: stdout ?? '' })
      }
    )
  })
}

/**
 * Runs a program. On Windows, programs such as winget are "app execution aliases" that Node cannot always find
 * by name, so when the direct start says "not found" it is tried once more through cmd.exe (which resolves them).
 * Only fixed words and sanitized search text are ever passed here, never text from a web page.
 */
export const defaultExec: ExecFn = async (file, args, timeoutMs) => {
  const direct = await runOnce(file, args, timeoutMs)
  if (direct !== null || process.platform !== 'win32') return direct
  const viaCmd = await runOnce('cmd.exe', ['/d', '/s', '/c', file, ...args], timeoutMs)
  // cmd answers 9009 / "not recognized" when it cannot find the program either
  if (viaCmd !== null && viaCmd.code !== 9009) return viaCmd
  // the alias folder is sometimes missing from PATH (a user can fix PATH, but an IDE keeps the old one)
  const local = process.env['LOCALAPPDATA']
  if (local) {
    const alias = join(local, 'Microsoft', 'WindowsApps', `${file}.exe`)
    if (existsSync(alias)) return runOnce(alias, args, timeoutMs)
  }
  return null
}

export interface SourceDeps {
  fetcher: Fetcher
  exec: ExecFn
  githubToken?: () => Promise<string | undefined> | string | undefined
  timeoutMs?: number
  /** Extra tries after a server error (HTTP 5xx) or a network error. Default 2. */
  retries?: number
  /** Wait before the first retry, doubled each time. Default 400 ms. */
  retryDelayMs?: number
  signal?: () => AbortSignal | undefined
}

async function getJsonOnce(
  url: string,
  deps: SourceDeps,
  headers: Record<string, string> = {}
): Promise<unknown> {
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), deps.timeoutMs ?? 15_000)
  const outer = deps.signal?.()
  const onAbort = (): void => ac.abort()
  outer?.addEventListener('abort', onAbort, { once: true })
  try {
    const res = await deps.fetcher(url, {
      signal: ac.signal,
      headers: { 'user-agent': USER_AGENT, accept: 'application/json', ...headers }
    })
    if (res.status === 404) throw new SourceError('not found')
    if (res.status === 403 || res.status === 429) {
      const left = res.headers.get('x-ratelimit-remaining')
      const reset = Number(res.headers.get('x-ratelimit-reset'))
      if (left === '0' || res.status === 429)
        throw new SourceError(
          `rate limit reached${reset ? ` (resets at ${new Date(reset * 1000).toTimeString().slice(0, 5)})` : ''}`
        )
    }
    if (!res.ok) throw new RetryableError(`HTTP ${res.status}`, res.status >= 500)
    return await res.json()
  } catch (e) {
    if (e instanceof SourceError) throw e
    if (e instanceof RetryableError) throw e
    if (e instanceof Error && e.name === 'AbortError')
      throw new RetryableError('timed out or stopped', !outer?.aborted)
    throw new RetryableError(e instanceof Error ? e.message : String(e), true)
  } finally {
    clearTimeout(timer)
    outer?.removeEventListener('abort', onAbort)
  }
}

/** A failure that may go away by itself (server error, network hiccup, timeout). */
class RetryableError extends SourceError {
  constructor(
    message: string,
    readonly retry: boolean
  ) {
    super(message)
  }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/**
 * GET and parse JSON. Server errors (5xx) and network errors are tried again (default 2 more times).
 * The final message says the SEARCH failed: that is not proof that the thing does not exist.
 */
async function getJson(
  url: string,
  deps: SourceDeps,
  headers: Record<string, string> = {}
): Promise<unknown> {
  const retries = deps.retries ?? 2
  const delay = deps.retryDelayMs ?? 400
  for (let attempt = 0; ; attempt++) {
    try {
      return await getJsonOnce(url, deps, headers)
    } catch (e) {
      if (!(e instanceof RetryableError)) throw e
      if (!e.retry || attempt >= retries || deps.signal?.()?.aborted)
        throw new SourceError(
          `${e.message}${attempt ? ` (after ${attempt + 1} tries)` : ''}: the search failed, which is not proof that nothing exists`
        )
      await sleep(delay * 2 ** attempt)
    }
  }
}

type Json = Record<string, unknown>
const obj = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {})
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined)
const num = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined

// ---------------------------------------------------------------- GitHub

export async function searchGithub(
  query: string,
  n: number,
  deps: SourceDeps
): Promise<Candidate[]> {
  const token = await deps.githubToken?.()
  const q = encodeURIComponent(`${query} archived:false`)
  let json: Json
  try {
    json = obj(
      await getJson(
        `https://api.github.com/search/repositories?q=${q}&sort=stars&order=desc&per_page=${n}`,
        deps,
        {
          accept: 'application/vnd.github+json',
          'x-github-api-version': '2022-11-28',
          ...(token ? { authorization: `Bearer ${token}` } : {})
        }
      )
    )
  } catch (e) {
    if (e instanceof SourceError && /rate limit/.test(e.message) && !token)
      throw new SourceError(
        `${e.message}. GitHub allows 60 searches an hour without a token: add one in the Tools panel.`
      )
    throw e
  }
  const items = Array.isArray(json['items']) ? (json['items'] as unknown[]) : []
  return items.map((raw): Candidate => {
    const r = obj(raw)
    const lic = obj(r['license'])
    return {
      source: 'github',
      name: str(r['full_name']) ?? '?',
      description: str(r['description']) ?? '',
      url: str(r['html_url']) ?? '',
      stars: num(r['stargazers_count']),
      updated: str(r['pushed_at']),
      license: str(lic['spdx_id']) === 'NOASSERTION' ? undefined : str(lic['spdx_id']),
      sizeKb: num(r['size']),
      archived: r['archived'] === true,
      score: 0
    }
  })
}

// ---------------------------------------------------------------- npm

const NPM_EXACT = /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/

/** The package with exactly this name, when the query is one (the search can miss it, or rank it low). */
async function npmExact(query: string, deps: SourceDeps): Promise<Candidate | null> {
  const name = query.trim().toLowerCase()
  if (!NPM_EXACT.test(name) || name.length > 214) return null
  const enc = name.startsWith('@') ? name.replace('/', '%2f') : name
  try {
    const d = obj(await getJson(`https://registry.npmjs.org/${enc}/latest`, deps))
    return {
      source: 'npm',
      name,
      version: str(d['version']),
      description: str(d['description']) ?? '',
      url: `https://www.npmjs.com/package/${name}`,
      license: str(d['license']) ?? str(obj(d['license'])['type']),
      deprecated: typeof d['deprecated'] === 'string',
      score: 0
    }
  } catch {
    return null // no such package, or the lookup failed: the search below still runs
  }
}

export async function searchNpm(query: string, n: number, deps: SourceDeps): Promise<Candidate[]> {
  const [exact, json] = await Promise.all([
    npmExact(query, deps),
    getJson(
      `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(query)}&size=${n}`,
      deps
    )
      .then(obj)
      .catch((e: unknown) => {
        // an exact hit is still a result when the search itself is down
        if ((query.trim().match(/\s/) ?? false) || !NPM_EXACT.test(query.trim().toLowerCase()))
          throw e
        return null
      })
  ])
  const objects = Array.isArray(json?.['objects']) ? (json!['objects'] as unknown[]) : []
  const list = objects.map((raw): Candidate => {
    const o = obj(raw)
    const p = obj(o['package'])
    const links = obj(p['links'])
    const name = str(p['name']) ?? '?'
    return {
      source: 'npm',
      name,
      version: str(p['version']),
      description: str(p['description']) ?? '',
      url: str(links['npm']) ?? `https://www.npmjs.com/package/${name}`,
      downloads: num(obj(o['downloads'])['monthly']),
      license: str(p['license']),
      updated: str(p['date']),
      score: 0
    }
  })
  if (exact) {
    const i = list.findIndex((c) => c.name === exact.name)
    if (i >= 0)
      list[i] = { ...exact, ...list[i], description: list[i]!.description || exact.description }
    else list.unshift(exact)
  }
  return list
}

// ---------------------------------------------------------------- PyPI

const STOP = new Set([
  'a',
  'an',
  'the',
  'to',
  'for',
  'of',
  'and',
  'in',
  'on',
  'tool',
  'tools',
  'library',
  'python',
  'cli',
  'convert',
  'converter'
])

/** PyPI has no search API (its search page is behind a bot check). So: try names a package could have. */
export function pypiNameGuesses(query: string, extra: string[] = []): string[] {
  const words = query
    .toLowerCase()
    .split(/[^a-z0-9._-]+/)
    .filter(Boolean)
  const core = words.filter((w) => !STOP.has(w))
  const out: string[] = []
  const add = (s: string): void => {
    if (/^[a-z0-9][a-z0-9._-]{0,98}$/.test(s) && !out.includes(s)) out.push(s)
  }
  if (words.length === 1) add(words[0]!) // an exact name, e.g. "pillow-heif"
  if (core.length) {
    add(core.join('-'))
    add(core.join(''))
    add(`py${core.join('')}`)
    add(`${core.join('-')}-py`)
    for (const w of core) add(w)
  }
  for (const e of extra) add(e.toLowerCase())
  return out.slice(0, 10)
}

const LICENSE_CLASSIFIER = /License :: (?:OSI Approved :: )?(.+?)(?: License)?$/

function pypiCandidate(raw: unknown): Candidate | null {
  const d = obj(raw)
  const info = obj(d['info'])
  const name = str(info['name'])
  if (!name) return null
  const files = (Array.isArray(d['urls']) ? (d['urls'] as unknown[]) : []).map(obj)
  const sizes = files.map((f) => num(f['size'])).filter((s): s is number => s !== undefined)
  const classifiers = Array.isArray(info['classifiers']) ? (info['classifiers'] as string[]) : []
  const fromClassifier = classifiers
    .map((c) => LICENSE_CLASSIFIER.exec(c)?.[1])
    .find((x): x is string => !!x)
  const lic =
    str(info['license_expression']) ??
    (str(info['license']) && str(info['license'])!.length <= 40
      ? str(info['license'])
      : undefined) ??
    fromClassifier
  const yanked = files.length > 0 && files.every((f) => f['yanked'] === true)
  const urls = obj(info['project_urls'])
  return {
    source: 'pypi',
    name,
    version: str(info['version']),
    description: str(info['summary']) ?? '',
    url: str(info['package_url']) ?? `https://pypi.org/project/${name}/`,
    license: lic,
    updated: str(files[0]?.['upload_time_iso_8601']),
    sizeKb: sizes.length ? Math.round(Math.min(...sizes) / 1024) : undefined,
    deprecated:
      yanked || /deprecated|no longer maintained|unmaintained/i.test(str(info['summary']) ?? ''),
    score: 0,
    // the homepage helps the user judge it; kept in url when package_url is missing
    ...(str(urls['Homepage']) && !str(info['package_url']) ? { url: str(urls['Homepage'])! } : {})
  }
}

export async function searchPypi(
  query: string,
  extra: string[],
  deps: SourceDeps
): Promise<Candidate[]> {
  const names = pypiNameGuesses(query, extra)
  const found = await Promise.all(
    names.map(async (n) => {
      try {
        return pypiCandidate(
          await getJson(`https://pypi.org/pypi/${encodeURIComponent(n)}/json`, deps)
        )
      } catch {
        return null // no such package
      }
    })
  )
  return found.filter((c): c is Candidate => c !== null)
}

// ---------------------------------------------------------------- winget

/** Parses the fixed-width table `winget search` prints: columns are found from the header's offsets. */
export function parseWingetTable(out: string): Candidate[] {
  const lines = out.replace(/\r/g, '').split('\n')
  const sep = lines.findIndex((l) => /^-{5,}\s*$/.test(l.trim()))
  if (sep < 1) return []
  const header = lines[sep - 1]!
  const col = (label: string): number => header.indexOf(label)
  const iName = col('Name')
  const iId = col('Id')
  const iVer = col('Version')
  if (iName < 0 || iId < 0 || iVer < 0) return []
  const iMatch = col('Match')
  const iSource = col('Source')
  const ends = [iId, iVer, iMatch, iSource]
    .filter((x) => x > iVer || x === iVer)
    .sort((a, b) => a - b)
  const iAfterVer = ends.find((x) => x > iVer) ?? -1
  const out2: Candidate[] = []
  for (const line of lines.slice(sep + 1)) {
    if (!line.trim()) continue
    const name = line.slice(iName, iId).trim()
    const id = line.slice(iId, iVer).trim()
    const version = (iAfterVer > 0 ? line.slice(iVer, iAfterVer) : line.slice(iVer)).trim()
    if (!name || !id || /\s/.test(id)) continue
    // winget prints notes in the table ("<additional entries truncated due to result limit>"): only a real Id counts
    if (!/^[A-Za-z0-9][A-Za-z0-9._+-]*$/.test(id) || line.trimStart().startsWith('<')) continue
    // a long Id or name cut off with an ellipsis is not a usable Id
    if (id.includes('…') || id.endsWith('...')) continue
    out2.push({
      source: 'winget',
      name: id,
      version: version || undefined,
      description: name,
      url: `https://winget.run/pkg/${id.replace('.', '/')}`,
      score: 0
    })
  }
  return out2
}

/** Trailing release numbers: BtbN.FFmpeg.GPL.8.1 -> [8, 1]. */
const idTail = (id: string): number[] =>
  (/(?:\.\d+)+$/.exec(id)?.[0] ?? '').split('.').filter(Boolean).map(Number)

function newerTail(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0)
    if (d) return d
  }
  return 0
}

/**
 * winget lists one package once per release branch (BtbN.FFmpeg.GPL.5.1 ... .8.1). Fold those into the newest
 * one, so they do not crowd out the other builds, and remember the Ids that were folded.
 */
export function groupWingetVariants(list: Candidate[]): Candidate[] {
  const groups = new Map<string, Candidate[]>()
  const order: string[] = []
  for (const c of list) {
    const key = c.source === 'winget' ? c.name.replace(/(?:\.\d+)+$/, '') : `${c.source}:${c.name}`
    if (!groups.has(key)) {
      groups.set(key, [])
      order.push(key)
    }
    groups.get(key)!.push(c)
  }
  return order.map((k) => {
    const g = groups.get(k)!
    if (g.length === 1) return g[0]!
    const best = [...g].sort((a, b) => newerTail(idTail(b.name), idTail(a.name)))[0]!
    return { ...best, alsoIds: g.filter((x) => x !== best).map((x) => x.name) }
  })
}

export async function searchWinget(
  query: string,
  n: number,
  deps: SourceDeps
): Promise<Candidate[]> {
  // plain words only: this text can end up on a command line
  const q = query
    .replace(/[^A-Za-z0-9 ._+-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!q) return []
  const r = await deps.exec(
    'winget',
    [
      'search',
      '--query',
      q,
      '--count',
      String(n),
      '--accept-source-agreements',
      '--disable-interactivity'
    ],
    30_000
  )
  if (r === null) throw new MissingToolError(WINGET_MISSING)
  if (r.code !== 0 && !r.stdout.includes('---')) return [] // "no package found" exits non-zero
  return groupWingetVariants(parseWingetTable(r.stdout)).slice(0, n)
}

export const WINGET_MISSING =
  'winget is not installed, or the app cannot find it, on this PC. It cannot be searched. ' +
  'Fix: install "App Installer" from the Microsoft Store, or add %LOCALAPPDATA%\\Microsoft\\WindowsApps to PATH and restart Photon (check in PowerShell: winget --version). ' +
  'Do NOT try to run winget another way. Tell the user, and offer npm, pip or GitHub instead.'

/** What `winget show` says about one package (an exact Id). Null when winget cannot be run or knows no such Id. */
export interface WingetInfo {
  name?: string
  version?: string
  publisher?: string
  description?: string
  homepage?: string
  license?: string
  released?: string
}

export function parseWingetShow(out: string): WingetInfo {
  const info: WingetInfo = {}
  const lines = out.replace(/\r/g, '').split('\n')
  const head = /^Found (.+?) \[[^\]]+\]/.exec(lines.find((l) => l.startsWith('Found ')) ?? '')
  if (head) info.name = head[1]
  let current: string | undefined
  for (const line of lines) {
    if (/^Installer:/.test(line)) break
    const m = /^([A-Za-z][A-Za-z ]*):\s*(.*)$/.exec(line)
    if (m && !line.startsWith(' ')) {
      current = m[1]
      const v = m[2]!.trim()
      switch (current) {
        case 'Version':
          info.version = v
          break
        case 'Publisher':
          info.publisher = v
          break
        case 'Homepage':
          info.homepage = v
          break
        case 'License':
          info.license = v
          break
        case 'Description':
          info.description = v
          break
      }
    } else if (current === 'Description' && /^\s+\S/.test(line)) {
      info.description = `${info.description ?? ''} ${line.trim()}`.trim()
    } else {
      current = undefined
    }
  }
  return info
}

export async function showWinget(id: string, deps: SourceDeps): Promise<WingetInfo | null> {
  if (!/^[A-Za-z0-9][A-Za-z0-9._+-]{1,99}$/.test(id)) return null
  const r = await deps.exec(
    'winget',
    ['show', '--id', id, '--exact', '--accept-source-agreements', '--disable-interactivity'],
    30_000
  )
  if (r === null) throw new MissingToolError(WINGET_MISSING)
  if (r.code !== 0 && !r.stdout.includes('Found ')) return null
  return parseWingetShow(r.stdout)
}

// ---------------------------------------------------------------- details before an install

export interface ToolDetail {
  source: ToolSource
  name: string
  /** The exact version that would be installed. */
  version: string
  description: string
  url: string
  license?: string
  sizeKb?: number
  deprecated?: boolean
  /** winget: who publishes it. */
  publisher?: string
  /** npm: command names the package adds. */
  bins: string[]
  /** npm: scripts that would run during install. */
  installScripts: string[]
  /** npm: how many other packages come with it. */
  dependencies?: number
}

const INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall']

export async function describeTool(
  source: ToolSource,
  name: string,
  version: string | undefined,
  deps: SourceDeps
): Promise<ToolDetail> {
  if (source === 'npm') {
    const enc = name.startsWith('@') ? name.replace('/', '%2f') : name
    const d = obj(
      await getJson(
        `https://registry.npmjs.org/${enc}/${encodeURIComponent(version ?? 'latest')}`,
        deps
      )
    )
    const bin = d['bin']
    const bins = typeof bin === 'string' ? [name.replace(/^@[^/]+\//, '')] : Object.keys(obj(bin))
    const scripts = obj(d['scripts'])
    const dist = obj(d['dist'])
    const unpacked = num(dist['unpackedSize'])
    return {
      source,
      name,
      version: str(d['version']) ?? version ?? 'latest',
      description: str(d['description']) ?? '',
      url: `https://www.npmjs.com/package/${name}`,
      license: str(d['license']) ?? str(obj(d['license'])['type']),
      sizeKb: unpacked !== undefined ? Math.round(unpacked / 1024) : undefined,
      deprecated: typeof d['deprecated'] === 'string',
      bins,
      installScripts: INSTALL_SCRIPTS.filter((s) => typeof scripts[s] === 'string'),
      dependencies: Object.keys(obj(d['dependencies'])).length
    }
  }
  if (source === 'pypi') {
    const path = version
      ? `https://pypi.org/pypi/${encodeURIComponent(name)}/${encodeURIComponent(version)}/json`
      : `https://pypi.org/pypi/${encodeURIComponent(name)}/json`
    const c = pypiCandidate(await getJson(path, deps))
    if (!c) throw new SourceError('not found')
    return {
      source,
      name: c.name,
      version: c.version ?? version ?? '',
      description: c.description,
      url: c.url,
      license: c.license,
      sizeKb: c.sizeKb,
      deprecated: c.deprecated,
      bins: [],
      installScripts: []
    }
  }
  if (source === 'github') {
    const token = await deps.githubToken?.()
    const r = obj(
      await getJson(`https://api.github.com/repos/${name}`, deps, {
        accept: 'application/vnd.github+json',
        ...(token ? { authorization: `Bearer ${token}` } : {})
      })
    )
    const lic = str(obj(r['license'])['spdx_id'])
    return {
      source,
      name,
      version: version ?? str(r['default_branch']) ?? 'default branch',
      description: str(r['description']) ?? '',
      url: str(r['html_url']) ?? `https://github.com/${name}`,
      license: lic === 'NOASSERTION' ? undefined : lic,
      sizeKb: num(r['size']),
      deprecated: r['archived'] === true,
      bins: [],
      installScripts: []
    }
  }
  // winget: ask winget itself for the description, publisher and license
  const info = await showWinget(name, deps).catch((e: unknown) => {
    if (e instanceof MissingToolError) throw e
    return null
  })
  return {
    source,
    name,
    version: version ?? info?.version ?? 'latest',
    description: info?.description ?? info?.name ?? '',
    url: info?.homepage ?? `https://winget.run/pkg/${name.replace('.', '/')}`,
    license: info?.license,
    publisher: info?.publisher,
    bins: [],
    installScripts: []
  }
}
