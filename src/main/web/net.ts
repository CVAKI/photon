import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

export const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Photon/0.1 (desktop agent; acting for its user)'

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>
export type Resolver = (host: string) => Promise<{ address: string }[]>

export const defaultResolver: Resolver = (host) => lookup(host, { all: true })

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** True for addresses that are not on the public internet: loopback, private, link-local, reserved. */
export function isPrivateAddress(ip: string): boolean {
  const v6 = ip.toLowerCase()
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v6)
  if (mapped) return isPrivateAddress(mapped[1]!)
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number) as [number, number]
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19))
    )
  }
  if (isIP(ip) === 6)
    return (
      v6 === '::' ||
      v6 === '::1' ||
      /^f[cd]/.test(v6) || // unique local fc00::/7
      /^fe[89ab]/.test(v6) || // link-local fe80::/10
      v6.startsWith('ff') // multicast
    )
  return true // not an address at all: do not trust it
}

export class BlockedUrlError extends Error {}

/**
 * Only public web addresses: http or https, no credentials, and a host that does not point into this
 * computer or the local network. A page cannot make the agent read a router or a cloud metadata service.
 */
export async function assertPublicUrl(
  raw: string,
  resolve: Resolver = defaultResolver
): Promise<URL> {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new BlockedUrlError(`"${raw.slice(0, 120)}" is not a valid URL.`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    throw new BlockedUrlError(`Only http and https addresses can be fetched, not ${url.protocol}`)
  if (url.username || url.password)
    throw new BlockedUrlError('Addresses with a user name or password are not fetched.')
  const host = url.hostname
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
    .toLowerCase()
  const local =
    'This address points to this computer or the local network, so fetch_url will not open it. ' +
    'Use run_command for local servers.'
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw new BlockedUrlError(local)
    return url
  }
  if (!host.includes('.') || /\.(localhost|local|internal|lan|home|corp)$/.test(host))
    throw new BlockedUrlError(local)
  let found: { address: string }[]
  try {
    found = await resolve(host)
  } catch {
    throw new BlockedUrlError(`The host "${host}" could not be found.`)
  }
  if (!found.length || found.some((f) => isPrivateAddress(f.address)))
    throw new BlockedUrlError(local)
  return url
}

/** At most one call per interval: callers wait their turn. */
export class RateLimiter {
  private next = 0
  constructor(
    private minMs: number,
    private now: () => number = Date.now,
    private wait: (ms: number) => Promise<void> = sleep
  ) {}
  async turn(): Promise<void> {
    const t = this.now()
    const at = Math.max(t, this.next)
    this.next = at + this.minMs
    if (at > t) await this.wait(at - t)
  }
}

/** Reads a response body, stopping at maxBytes. */
export async function readCapped(
  res: Response,
  maxBytes: number
): Promise<{ bytes: Uint8Array; truncated: boolean }> {
  if (!res.body)
    return { bytes: new Uint8Array(await res.arrayBuffer()).slice(0, maxBytes), truncated: false }
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  let truncated = false
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    size += value.length
    if (size >= maxBytes) {
      truncated = true
      await reader.cancel().catch(() => undefined)
      break
    }
  }
  const all = new Uint8Array(Math.min(size, maxBytes))
  let at = 0
  for (const c of chunks) {
    const part = c.subarray(0, Math.max(0, all.length - at))
    all.set(part, at)
    at += part.length
  }
  return { bytes: all, truncated }
}

/** Decodes bytes using the charset from the header or a <meta>, UTF-8 by default. */
export function decodeBody(bytes: Uint8Array, contentType: string): string {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 2048))
  const label =
    /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ??
    /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1]
  try {
    return new TextDecoder(label ?? 'utf-8').decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}
