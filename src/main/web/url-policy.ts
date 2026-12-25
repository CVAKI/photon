import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

const PRIVATE =
  /^(0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/

/** null when the address may load, else why not. Only https and our own preview server pass. */
export function urlProblem(raw: string, preview = ''): string | null {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return 'That is not a valid address.'
  }
  if (preview && url.origin === preview) return null
  if (url.protocol !== 'https:' && url.protocol !== 'wss:')
    return `Only https pages and the workspace preview open here, not ${url.protocol}`
  if (url.username || url.password) return 'Addresses with a user name are refused.'
  const host = url.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
  const local = host === 'localhost' || /\.(localhost|local|internal)$/.test(host)
  const v6 = isIP(host) === 6 && (/^(::|f[cd]|fe[89ab])/.test(host) || host.includes('.'))
  if (local || v6 || (isIP(host) === 4 && PRIVATE.test(host)))
    return 'Addresses on this PC or the local network are refused.'
  return null
}

type Lookup = (host: string) => Promise<{ address: string; family: number }[]>

/** True when a public-looking name points at this PC or the local network, or does not resolve. */
export async function resolvesPrivate(
  raw: string,
  find: Lookup = (h) => lookup(h, { all: true })
): Promise<boolean> {
  const host = new URL(raw).hostname.replace(/^\[|\]$/g, '')
  if (isIP(host)) return false // literal addresses are checked by urlProblem
  try {
    return (await find(host)).some(
      (a) => !!urlProblem(`https://${a.family === 6 ? `[${a.address}]` : a.address}`)
    )
  } catch {
    return true
  }
}
