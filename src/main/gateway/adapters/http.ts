import { ProviderError } from '../errors'

export interface HttpOptions {
  timeoutMs: number
  signal?: AbortSignal
  classify: (status: number, body: string, headers: Headers) => ProviderError
}

/**
 * fetch + error mapping. Non-2xx throws a classified ProviderError; network failures and timeouts become
 * kind "network". The timeout covers connecting and the response headers (call release() once you have
 * what you need; for a stream that is right away). A caller abort is re-thrown untouched.
 */
export async function openResponse(
  url: string,
  init: RequestInit,
  o: HttpOptions
): Promise<{ res: Response; release: () => void }> {
  const connect = new AbortController()
  const signal = o.signal ? AbortSignal.any([connect.signal, o.signal]) : connect.signal
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    connect.abort()
  }, o.timeoutMs)
  const release = (): void => clearTimeout(timer)
  try {
    const res = await fetch(url, { ...init, signal })
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      throw o.classify(res.status, body, res.headers)
    }
    return { res, release }
  } catch (e) {
    release()
    if (e instanceof ProviderError) throw e
    if (o.signal?.aborted) throw e
    const why = timedOut ? `no response after ${Math.round(o.timeoutMs / 1000)}s` : errText(e)
    throw new ProviderError('network', `Could not reach the provider: ${why}`)
  }
}

export async function fetchJson<T>(url: string, init: RequestInit, o: HttpOptions): Promise<T> {
  const { res, release } = await openResponse(url, init, o)
  try {
    return (await res.json()) as T
  } catch (e) {
    if (o.signal?.aborted) throw e
    throw new ProviderError('server', 'The provider returned a reply that is not valid JSON')
  } finally {
    release()
  }
}

function errText(e: unknown): string {
  if (e instanceof Error) {
    const cause = (e as Error & { cause?: { code?: string; message?: string } }).cause
    return cause?.code ?? cause?.message ?? e.message
  }
  return String(e)
}
