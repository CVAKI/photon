/* eslint-disable @typescript-eslint/no-explicit-any */
import type { WebContents } from 'electron'

const SECRET_KEY = /pass|pwd|token|secret|auth|session|api[-_]?key|cookie|credential/i

/** Hides what looks like a secret before text reaches the model. */
export function mask(text: string, known: string[] = []): string {
  let out = text
  for (const k of known) if (k) out = out.split(k).join('[masked]')
  return out
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[masked]')
    .replace(/\b(sk|pk|ghp|gho|xox[abp])[-_][\w-]{12,}/g, '[masked]')
    .replace(/(Bearer\s+)[\w.~+/=-]+/gi, '$1[masked]')
    .replace(
      /((?:pass|pwd|token|secret|auth|session|api[-_]?key|credential)[\w-]*["']?\s*[:=]\s*["']?)[^"'&\s,;{}[\]]+/gi,
      '$1[masked]'
    )
}

export const maskEntries = (o: Record<string, string>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(o).map(([k, v]) => [k, SECRET_KEY.test(k) ? '[masked]' : v.slice(0, 200)])
  )

interface Line {
  level: string
  text: string
}
interface Request {
  method: string
  url: string
  status: number | string
  start: number
  ms?: number
}

const KEEP = 200

/** Records the web view's console and network through the DevTools protocol. */
export class Inspector {
  private lines: Line[] = []
  private requests = new Map<string, Request>()

  attach(wc: WebContents): void {
    try {
      wc.debugger.attach('1.3')
    } catch {
      return // DevTools already holds it: the other inspector tools still work
    }
    wc.debugger.on('message', (_e, method, params) => this.on(method, params))
    for (const domain of ['Runtime', 'Log', 'Network'])
      void wc.debugger.sendCommand(`${domain}.enable`).catch(() => undefined)
  }

  private mainFrame?: string

  clear(): void {
    this.lines = []
    this.requests.clear()
  }

  /** A line from the user or the agent in the console. */
  note(level: string, text: string): void {
    this.add(level, text)
  }

  private add(level: string, text: string): void {
    this.lines.push({ level: level === 'warn' ? 'warning' : level, text: text.slice(0, 500) })
    if (this.lines.length > KEEP) this.lines.shift()
  }

  on(method: string, p: any): void {
    if (method === 'Runtime.consoleAPICalled')
      this.add(p.type, p.args.map((a: any) => String(a.value ?? a.description ?? a.type)).join(' '))
    else if (method === 'Runtime.exceptionThrown') {
      const d = p.exceptionDetails
      this.add(
        'error',
        `${d.exception?.description ?? d.text} (${d.url ?? ''}:${d.lineNumber + 1})`
      )
    } else if (method === 'Log.entryAdded')
      this.add(p.entry.level, `${p.entry.text} ${p.entry.url ?? ''}`)
    else if (method === 'Network.requestWillBeSent') {
      // a new page in the main frame (reload, link, back) starts with an empty log
      if (p.type === 'Document' && p.requestId === p.loaderId) {
        this.mainFrame ??= p.frameId
        if (p.frameId === this.mainFrame) this.clear()
      }
      this.requests.set(p.requestId, {
        method: p.request.method,
        url: p.request.url.slice(0, 300),
        status: 'pending',
        start: p.timestamp
      })
      if (this.requests.size > KEEP) this.requests.delete(this.requests.keys().next().value!)
    } else {
      const r = this.requests.get(p?.requestId)
      if (!r) return
      if (method === 'Network.responseReceived') r.status = p.response.status
      else if (method === 'Network.loadingFailed') r.status = `failed: ${p.errorText}`
      else if (method !== 'Network.loadingFinished') return
      r.ms = Math.round((p.timestamp - r.start) * 1000)
    }
  }

  console(level = ''): string {
    const found = this.lines.filter((l) => !level || l.level === level)
    if (found.length) return mask(found.map((l) => `[${l.level}] ${l.text}`).join('\n'))
    const other = [...new Set(this.lines.map((l) => l.level))].join(', ')
    return other
      ? `No ${level} messages. There are messages at: ${other}. Call again without level.`
      : 'No console messages.'
  }

  network(failedOnly = false): string {
    const found = [...this.requests.values()].filter(
      (r) => !failedOnly || typeof r.status === 'string' || r.status >= 400
    )
    return (
      mask(found.map((r) => `${r.status} ${r.method} ${r.url} ${r.ms ?? '?'}ms`).join('\n')) ||
      'No requests.'
    )
  }

  errorText(): string {
    return mask(
      this.lines
        .filter((l) => l.level === 'error')
        .map((l) => l.text)
        .join('\n')
    )
  }

  /** The id of the latest request whose address contains `part`. */
  find(part: string): string | undefined {
    return [...this.requests].reverse().find(([, r]) => r.url.includes(part))?.[0]
  }

  errors(): number {
    return this.lines.filter((l) => l.level === 'error').length
  }
}
