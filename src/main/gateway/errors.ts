import type { ErrorKind } from '@shared/providers'

export type { ErrorKind }

export class ProviderError extends Error {
  constructor(
    public kind: ErrorKind,
    message: string,
    public status?: number,
    public retryAfterMs?: number
  ) {
    super(message)
    this.name = 'ProviderError'
  }
}

/** Pulls a human message out of the usual error bodies: {error:{message}}, {error:"..."}, {message}. */
export function errorMessage(body: string): string {
  try {
    const j = JSON.parse(body) as Record<string, unknown>
    const e = j['error']
    if (typeof e === 'string') return e
    if (e && typeof e === 'object') {
      const m = (e as Record<string, unknown>)['message']
      if (typeof m === 'string') return m
    }
    if (typeof j['message'] === 'string') return j['message']
  } catch {
    // not JSON
  }
  return body.trim().slice(0, 300)
}

/** `retry-after` (seconds or an HTTP date) or `retry-after-ms`, as milliseconds. */
export function retryAfterMs(headers: Headers): number | undefined {
  const ms = Number(headers.get('retry-after-ms'))
  if (Number.isFinite(ms) && ms > 0) return Math.round(ms)
  const v = headers.get('retry-after')
  if (!v) return undefined
  const s = Number(v)
  if (Number.isFinite(s)) return Math.max(0, Math.round(s * 1000))
  const t = Date.parse(v)
  return Number.isNaN(t) ? undefined : Math.max(0, t - Date.now())
}

// Credit/billing problems arrive with different status codes per provider (402, 400, 429), so look at the text too.
const CREDIT_RE =
  /(insufficient|not enough)[ _-]?(quota|funds|credits?|balance|usd|diem)|credit balance is too low|exceeded your current quota|out of credits|add (more )?credits|payment required|billing/i

/** Status + message based classification shared by all providers. Adapters call this, then add their quirks. */
export function genericClassify(status: number, body: string, headers: Headers): ProviderError {
  const msg = errorMessage(body) || `HTTP ${status}`
  const retry = retryAfterMs(headers)
  let kind: ErrorKind
  if (status === 401 || status === 403) kind = 'auth'
  else if (status === 402 || CREDIT_RE.test(msg) || /insufficient_quota/.test(body)) kind = 'credit'
  else if (status === 429) kind = 'rate'
  else if (status === 408 || status === 409 || status === 425 || status >= 500) kind = 'server'
  else kind = 'client'
  return new ProviderError(kind, msg, status, retry)
}
