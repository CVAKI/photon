import type { ToolOutcome } from '@shared/agent-tools'
import { extractReadable } from './extract'
import {
  assertPublicUrl,
  BlockedUrlError,
  decodeBody,
  defaultResolver,
  RateLimiter,
  readCapped,
  sleep,
  USER_AGENT,
  type Fetcher,
  type Resolver
} from './net'
import { robotsAllows } from './robots'
import { injectionHits, wrapUntrusted } from './safety'
import { SearchError, WebSearch, type SearchResult } from './search'

/** What the agent's tool registry needs. */
export interface WebTools {
  search(query: string, n: number): Promise<ToolOutcome>
  fetchUrl(url: string, maxChars: number, startAt: number): Promise<ToolOutcome>
  /** Stop what is running (the Stop button). */
  interrupt(): void
}

export interface WebDeps {
  fetcher?: Fetcher
  /** For DuckDuckGo only. The app passes Electron's Chromium network stack, which looks like a browser and follows the system proxy. */
  searchFetcher?: Fetcher
  resolve?: Resolver
  wait?: (ms: number) => Promise<void>
  search?: WebSearch
  timeoutMs?: number
  /** Minimum pause between two requests to one host, in ms. */
  pace?: number
  /** Pages are read only up to this size. */
  maxBytes?: number
}

interface Page {
  finalUrl: string
  status: number
  type: string
  title: string
  text: string
}

const TEXT_TYPES =
  /^(text\/|application\/(json|xml|xhtml\+xml|javascript|x-yaml|yaml|rss\+xml|atom\+xml))/

export function formatResults(query: string, results: SearchResult[]): string {
  const list = results
    .map((r, i) => `${i + 1}. ${r.title}\n   ${r.url}${r.snippet ? `\n   ${r.snippet}` : ''}`)
    .join('\n')
  return `Search results for "${query}" (${results.length}):\n${list}`
}

export class WebService implements WebTools {
  private fetcher: Fetcher
  private resolve: Resolver
  private wait: (ms: number) => Promise<void>
  private searcher: WebSearch
  private timeoutMs: number
  private maxBytes: number
  private pace: number
  private active = new Set<AbortController>()
  /** The search in progress, so Stop can cancel it. */
  private searching: AbortController | undefined
  private hosts = new Map<string, RateLimiter>()
  private robots = new Map<string, { at: number; text: string }>()
  private pages = new Map<string, { at: number; page: Page }>()

  constructor(deps: WebDeps = {}) {
    this.fetcher = deps.fetcher ?? ((u, i) => fetch(u, i))
    this.resolve = deps.resolve ?? defaultResolver
    this.wait = deps.wait ?? sleep
    this.timeoutMs = deps.timeoutMs ?? 15_000
    this.maxBytes = deps.maxBytes ?? 2_000_000
    this.pace = deps.pace ?? 400
    this.searcher =
      deps.search ??
      new WebSearch({
        fetcher: deps.searchFetcher ?? this.fetcher,
        wait: this.wait,
        limiter: new RateLimiter(deps.pace === undefined ? 1500 : deps.pace, Date.now, this.wait),
        signal: () => this.searching?.signal
      })
  }

  interrupt(): void {
    for (const ac of this.active) ac.abort()
    this.active.clear()
  }

  async search(query: string, n: number): Promise<ToolOutcome> {
    const ac = new AbortController()
    this.active.add(ac)
    this.searching = ac
    try {
      const results = await this.searcher.search(query, n)
      return this.finishSearch(query, results)
    } catch (e) {
      return this.searchFailure(e)
    } finally {
      this.active.delete(ac)
      if (this.searching === ac) this.searching = undefined
    }
  }

  private finishSearch(query: string, results: SearchResult[]): ToolOutcome {
    if (!results.length)
      return { ok: true, text: `No results for "${query}". Try different or fewer words.` }
    const body = formatResults(query, results)
    const wrapped = wrapUntrusted('DuckDuckGo search results', body, injectionHits(body))
    return {
      ok: true,
      text: `${wrapped}\nCite the URLs you use. To read a page, call fetch_url with its address.`
    }
  }

  private searchFailure(e: unknown): ToolOutcome {
    if (e instanceof SearchError)
      return { ok: false, text: `ERROR: web_search failed: ${e.message}` }
    if (e instanceof Error && e.name === 'AbortError')
      return { ok: false, text: 'ERROR: web_search was stopped.' }
    return {
      ok: false,
      text: `ERROR: web_search failed: ${e instanceof Error ? e.message : String(e)}`
    }
  }

  async fetchUrl(raw: string, maxChars: number, startAt: number): Promise<ToolOutcome> {
    const input = raw.trim()
    const url = /^[a-z][a-z0-9+.-]*:/i.test(input) ? input : `https://${input}`
    const ac = new AbortController()
    this.active.add(ac)
    try {
      const cached = this.pages.get(url)
      const page =
        cached && Date.now() - cached.at < 10 * 60_000
          ? cached.page
          : await this.load(url, ac.signal)
      this.pages.set(url, { at: Date.now(), page })
      if (this.pages.size > 20) this.pages.delete(this.pages.keys().next().value!)
      const total = page.text.length
      if (startAt >= total && total > 0)
        return {
          ok: false,
          text: `ERROR: startAt ${startAt} is past the end of the page (${total} characters).`
        }
      const slice = page.text.slice(startAt, startAt + maxChars)
      const end = startAt + slice.length
      const lines = [
        `Fetched ${page.finalUrl} (HTTP ${page.status}, ${page.type || 'unknown type'})${page.title ? ` "${page.title}"` : ''}`,
        end < total
          ? `Showing characters ${startAt}-${end} of ${total}. Call fetch_url again with startAt=${end} to read more.`
          : `Showing ${startAt ? `characters ${startAt}-${end} of ${total}` : `all ${total} characters`}.`
      ]
      const body = wrapUntrusted(
        page.finalUrl,
        slice || '(the page has no readable text)',
        injectionHits(slice)
      )
      return { ok: true, text: `${lines.join('\n')}\n${body}\nCite this URL if you use it.` }
    } catch (e) {
      if (e instanceof BlockedUrlError) return { ok: false, text: `ERROR: ${e.message}` }
      if (e instanceof Error && e.name === 'AbortError')
        return { ok: false, text: 'ERROR: fetch_url was stopped or timed out.' }
      return {
        ok: false,
        text: `ERROR: fetch_url failed: ${e instanceof Error ? e.message : String(e)}`
      }
    } finally {
      this.active.delete(ac)
    }
  }

  private limiterFor(host: string): RateLimiter {
    let l = this.hosts.get(host)
    if (!l) this.hosts.set(host, (l = new RateLimiter(this.pace, Date.now, this.wait)))
    return l
  }

  private async get(url: URL, outer: AbortSignal, timeoutMs = this.timeoutMs): Promise<Response> {
    await this.limiterFor(url.host).turn()
    const ac = new AbortController()
    const timer = setTimeout(() => ac.abort(), timeoutMs)
    const onAbort = (): void => ac.abort()
    outer.addEventListener('abort', onAbort, { once: true })
    try {
      return await this.fetcher(url.href, {
        redirect: 'manual',
        signal: ac.signal,
        headers: {
          'user-agent': USER_AGENT,
          accept:
            'text/html,application/xhtml+xml,text/plain;q=0.9,application/json;q=0.8,*/*;q=0.3',
          'accept-language': 'en-US,en;q=0.9'
        }
      })
    } finally {
      clearTimeout(timer)
      outer.removeEventListener('abort', onAbort)
    }
  }

  /** robots.txt, best effort: if it cannot be read, the page is allowed. */
  private async allowedByRobots(url: URL, signal: AbortSignal): Promise<boolean> {
    const hit = this.robots.get(url.origin)
    let text = hit && Date.now() - hit.at < 3_600_000 ? hit.text : null
    if (text === null) {
      text = ''
      try {
        const res = await this.get(new URL('/robots.txt', url.origin), signal, 5000)
        if (res.status === 200) text = decodeBody((await readCapped(res, 200_000)).bytes, '')
        else await res.body?.cancel().catch(() => undefined)
      } catch {
        text = ''
      }
      this.robots.set(url.origin, { at: Date.now(), text })
    }
    return robotsAllows(text, url.pathname + url.search)
  }

  private async load(raw: string, signal: AbortSignal): Promise<Page> {
    let url = await assertPublicUrl(raw, this.resolve)
    for (let hop = 0; hop <= 5; hop++) {
      if (!(await this.allowedByRobots(url, signal)))
        throw new Error(
          `The site's robots.txt does not allow reading ${url.pathname}. Tell the user; do not try another way around it.`
        )
      let res = await this.get(url, signal)
      for (let retry = 0; retry < 2 && (res.status === 429 || res.status === 503); retry++) {
        const after = Number(res.headers.get('retry-after'))
        await res.body?.cancel().catch(() => undefined)
        await this.wait(
          Math.min(5000, Number.isFinite(after) && after > 0 ? after * 1000 : 1000 * (retry + 1))
        )
        res = await this.get(url, signal)
      }
      const location = res.headers.get('location')
      if (res.status >= 300 && res.status < 400 && location) {
        await res.body?.cancel().catch(() => undefined)
        url = await assertPublicUrl(new URL(location, url).href, this.resolve) // every hop is checked
        continue
      }
      if (res.status >= 400) {
        await res.body?.cancel().catch(() => undefined)
        throw new Error(
          `The server answered HTTP ${res.status}${res.status === 404 ? ' (page not found)' : ''}.`
        )
      }
      const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase()
      if (type && !TEXT_TYPES.test(type)) {
        await res.body?.cancel().catch(() => undefined)
        throw new Error(`This is ${type}, not a text page, so it cannot be read here.`)
      }
      const { bytes } = await readCapped(res, this.maxBytes)
      const body = decodeBody(bytes, res.headers.get('content-type') ?? '')
      const isHtml =
        type === 'text/html' ||
        type === 'application/xhtml+xml' ||
        (!type && /<html|<body/i.test(body.slice(0, 2000)))
      const { title, text } = isHtml
        ? extractReadable(body, url.href)
        : { title: '', text: body.trim() }
      return { finalUrl: url.href, status: res.status, type, title, text }
    }
    throw new Error('Too many redirects.')
  }
}
