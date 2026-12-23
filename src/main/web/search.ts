import { decodeEntities } from './extract'
import { RateLimiter, sleep, USER_AGENT, type Fetcher } from './net'

export interface SearchResult {
  title: string
  url: string
  snippet: string
}

const strip = (html: string): string =>
  decodeEntities(html.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()

const attr = (tag: string, name: string): string =>
  new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag)?.slice(1).find(Boolean) ??
  ''

/** DuckDuckGo wraps result links in a redirect: the real address is in the uddg parameter. */
export function realUrl(href: string): string | null {
  const h = decodeEntities(href.trim())
  if (!h) return null
  let u: URL
  try {
    u = new URL(h.startsWith('//') ? `https:${h}` : h)
  } catch {
    return null
  }
  if (/(^|\.)duckduckgo\.com$/.test(u.hostname)) {
    const target = u.searchParams.get('uddg')
    if (!target) return null // an ad (y.js) or an internal link
    try {
      const t = new URL(target)
      return t.protocol === 'http:' || t.protocol === 'https:' ? t.href : null
    } catch {
      return null
    }
  }
  return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null
}

interface Layout {
  anchor: RegExp
  classOf: string
  snippet: RegExp
}

const HTML_LAYOUT: Layout = {
  anchor: /<a\b[^>]*>/gi,
  classOf: 'result__a',
  snippet: /class=["'][^"']*result__snippet[^"']*["'][^>]*>([\s\S]*?)<\/(?:a|div|td|span)>/i
}
const LITE_LAYOUT: Layout = {
  anchor: /<a\b[^>]*>/gi,
  classOf: 'result-link',
  snippet: /class=["'][^"']*result-snippet[^"']*["'][^>]*>([\s\S]*?)<\/td>/i
}

function parseWith(html: string, layout: Layout): SearchResult[] {
  const anchors = [...html.matchAll(layout.anchor)].filter((m) =>
    attr(m[0], 'class').split(/\s+/).includes(layout.classOf)
  )
  const out: SearchResult[] = []
  anchors.forEach((m, i) => {
    const start = m.index + m[0].length
    const close = html.indexOf('</a>', start)
    if (close < 0) return
    const next = anchors[i + 1]?.index ?? html.length
    const url = realUrl(attr(m[0], 'href'))
    const title = strip(html.slice(start, close))
    if (!url || !title) return
    const snippet = strip(layout.snippet.exec(html.slice(close, next))?.[1] ?? '')
    if (!out.some((r) => r.url === url)) out.push({ title, url, snippet })
  })
  return out
}

/** Results from html.duckduckgo.com/html. */
export const parseDdgHtml = (html: string): SearchResult[] => parseWith(html, HTML_LAYOUT)
/** Results from lite.duckduckgo.com/lite, the fallback. */
export const parseDdgLite = (html: string): SearchResult[] => parseWith(html, LITE_LAYOUT)

/** DuckDuckGo answers 202, 403 or 429, or shows a "bots" page, when it wants us to slow down. */
export function throttled(status: number, body: string): boolean {
  return (
    status === 202 ||
    status === 403 ||
    status === 429 ||
    status === 503 ||
    /anomaly|unusual traffic|bots use duckduckgo|are you a robot/i.test(body.slice(0, 6000))
  )
}

export class SearchError extends Error {}

export interface SearchDeps {
  fetcher?: Fetcher
  wait?: (ms: number) => Promise<void>
  /** Pause between retries, in ms. */
  backoff?: number[]
  limiter?: RateLimiter
  timeoutMs?: number
  signal?: () => AbortSignal | undefined
}

const ENDPOINTS = [
  { url: 'https://html.duckduckgo.com/html/', parse: parseDdgHtml },
  { url: 'https://lite.duckduckgo.com/lite/', parse: parseDdgLite }
]

/** Searches DuckDuckGo without a library: the HTML page, with retries, then the lite page. */
export class WebSearch {
  private fetcher: Fetcher
  private wait: (ms: number) => Promise<void>
  private backoff: number[]
  private limiter: RateLimiter
  private timeoutMs: number
  private cache = new Map<string, { at: number; results: SearchResult[] }>()

  constructor(private deps: SearchDeps = {}) {
    this.fetcher = deps.fetcher ?? ((u, i) => fetch(u, i))
    this.wait = deps.wait ?? sleep
    this.backoff = deps.backoff ?? [1000, 2500]
    this.limiter = deps.limiter ?? new RateLimiter(1500)
    this.timeoutMs = deps.timeoutMs ?? 15_000
  }

  async search(query: string, n = 8): Promise<SearchResult[]> {
    const q = query.trim()
    const key = q.toLowerCase()
    const hit = this.cache.get(key)
    if (hit && Date.now() - hit.at < 10 * 60_000) return hit.results.slice(0, n)
    const log: string[] = []
    let blocked = false
    for (const [e, endpoint] of ENDPOINTS.entries()) {
      const name = e === 0 ? 'html' : 'lite'
      // the HTML page gets retries; the lite page is one more chance
      const tries = e === 0 ? this.backoff.length + 1 : 1
      for (let t = 0; t < tries; t++) {
        await this.limiter.turn()
        const res = await this.request(endpoint.url, q)
        if (res.error) {
          log.push(`${name}: ${res.error}`)
          blocked = true
          break
        }
        if (throttled(res.status, res.body)) {
          log.push(`${name}: HTTP ${res.status}${res.body ? ' (asked us to slow down)' : ''}`)
          blocked = true
          if (t < tries - 1) await this.wait(this.backoff[t] ?? 2000)
          continue
        }
        const results = endpoint.parse(res.body)
        if (results.length) {
          this.cache.set(key, { at: Date.now(), results })
          if (this.cache.size > 50) this.cache.delete(this.cache.keys().next().value!)
          return results.slice(0, n)
        }
        if (/no results|did not match any/i.test(res.body)) return []
        log.push(
          `${name}: HTTP ${res.status}, ${res.body.length} characters, no results found in it`
        )
        console.warn(
          `web_search: unreadable ${name} reply:`,
          res.body.slice(0, 300).replace(/\s+/g, ' ')
        )
        break // loaded, but nothing we can read: try the other page
      }
    }
    const detail = [...new Set(log)].join('; ')
    throw new SearchError(
      (blocked
        ? 'DuckDuckGo is limiting requests right now, or the network blocked it. Wait a minute and try again, or ask the user to check their connection.'
        : 'DuckDuckGo answered, but the results could not be read (its page layout may have changed).') +
        ` Details: ${detail}.`
    )
  }

  private async request(
    url: string,
    q: string
  ): Promise<{ status: number; body: string; error?: string }> {
    const ac = new AbortController()
    const timer = setTimeout(() => ac.abort(), this.timeoutMs)
    const outer = this.deps.signal?.()
    const onAbort = (): void => ac.abort()
    outer?.addEventListener('abort', onAbort, { once: true })
    try {
      const res = await this.fetcher(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'user-agent': USER_AGENT,
          accept: 'text/html,application/xhtml+xml',
          'accept-language': 'en-US,en;q=0.9',
          origin: new URL(url).origin,
          referer: `${new URL(url).origin}/`
        },
        body: `q=${encodeURIComponent(q)}&b=`,
        signal: ac.signal
      })
      return { status: res.status, body: (await res.text()).slice(0, 600_000) }
    } catch (e) {
      if (outer?.aborted) throw e
      const why = e instanceof Error ? e.message : String(e)
      return {
        status: 0,
        body: '',
        error: ac.signal.aborted ? 'no answer within the time limit' : `network error (${why})`
      }
    } finally {
      clearTimeout(timer)
      outer?.removeEventListener('abort', onAbort)
    }
  }
}
