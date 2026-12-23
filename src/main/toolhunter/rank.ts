import type { Candidate } from '@shared/tools'

const PERMISSIVE = /^(mit|bsd|apache|isc|mpl|unlicense|0bsd|cc0|zlib|python|psf|bsl-1)/i
const COPYLEFT = /^(a?l?gpl|lgpl|eupl|cc-by-sa)/i

function words(s: string): string[] {
  return s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1)
}

/** Share of the query words that show up in the name or the description (0-1). */
export function relevance(query: string, c: Pick<Candidate, 'name' | 'description'>): number {
  const q = [...new Set(words(query))]
  if (!q.length) return 0
  const hay = `${c.name} ${c.description}`.toLowerCase()
  const nameHay = c.name.toLowerCase()
  let hit = 0
  for (const w of q) {
    if (nameHay.includes(w)) hit += 1
    else if (hay.includes(w)) hit += 0.6
  }
  return Math.min(1, hit / q.length)
}

function popularity(c: Candidate): number {
  const n = c.stars ?? (c.downloads !== undefined ? c.downloads / 40 : undefined)
  if (n === undefined || n <= 0) return 0.15
  return Math.min(1, Math.log10(n + 1) / 4.5) // ~30k stars (or 1M downloads/month) is the top
}

function recency(c: Candidate, now: number): number {
  if (!c.updated) return 0.3
  const days = (now - Date.parse(c.updated)) / 86_400_000
  if (!Number.isFinite(days)) return 0.3
  if (days < 90) return 1
  if (days < 365) return 0.75
  if (days < 730) return 0.4
  return 0.1
}

function licenseScore(c: Candidate): number {
  const l = (c.license ?? '').trim()
  if (!l || /^(none|noassertion|other|unknown)$/i.test(l)) return 0.2
  if (PERMISSIVE.test(l)) return 1
  if (COPYLEFT.test(l)) return 0.6
  return 0.5
}

function sizeScore(c: Candidate): number {
  if (c.sizeKb === undefined) return 0.5
  if (c.sizeKb < 2_000) return 1
  if (c.sizeKb < 20_000) return 0.7
  if (c.sizeKb < 200_000) return 0.4
  return 0.2
}

/** "heic to jpg" -> { from: 'heic', to: 'jpg' }. Null when the query is not a conversion. */
export function conversionOf(query: string): { from: string; to: string } | null {
  const m = /\b([a-z0-9]{2,10})\s*(?:to|2|->|→)\s*([a-z0-9]{2,10})\b/i.exec(query)
  return m ? { from: m[1]!.toLowerCase(), to: m[2]!.toLowerCase() } : null
}

/** Name and description in lower case, with camelCase split: BulkConverterToHeic -> "bulk converter to heic". */
const plain = (c: Pick<Candidate, 'name' | 'description'>): string =>
  `${c.name.split('/').pop() ?? c.name} ${c.description}`
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[-_./]+/g, ' ')
    .toLowerCase()

/** True when the tool seems to convert the other way round (to the format that was asked FROM). */
export function wrongDirection(query: string, c: Pick<Candidate, 'name' | 'description'>): boolean {
  const conv = conversionOf(query)
  if (!conv) return false
  const t = plain(c)
  const pointsAtSource = new RegExp(`\\bto\\s+(?:[a-z0-9/, ()]{0,30}?\\b)?${conv.from}\\b`).test(t)
  const pointsAtTarget = new RegExp(`\\bto\\s+(?:[a-z0-9/, ()]{0,30}?\\b)?${conv.to}\\b`).test(t)
  return pointsAtSource && !pointsAtTarget
}

const OTHER_OS = /\b(macos|mac os|os x|ios|iphone app|android|linux|ubuntu)\b/i
const WINDOWS_OK = /\b(windows|win32|win64|cross[- ]platform|electron|node|python|java)\b/i

/** Names the other operating system when the tool is clearly not for Windows. */
export function otherSystem(c: Pick<Candidate, 'name' | 'description'>): string | null {
  const text = `${c.name.replace(/[-_./]+/g, ' ')} ${c.description}`
  const m = OTHER_OS.exec(text)
  return m && !WINDOWS_OK.test(text) ? m[1]!.replace(/^./, (x) => x.toUpperCase()) : null
}

/** Fills in score (0-100): relevance 40, popularity 25, recency 15, license 10, size 10; bad signs subtract. */
export function rank(query: string, list: Candidate[], now = Date.now()): Candidate[] {
  return list
    .map((c) => {
      let s =
        40 * relevance(query, c) +
        25 * popularity(c) +
        15 * recency(c, now) +
        10 * licenseScore(c) +
        10 * sizeScore(c)
      const notes = [...(c.notes ?? [])]
      // Photon runs on Windows: a tool that says it is for another system only is a poor fit
      const os = otherSystem(c)
      if (os) {
        s -= 20
        notes.push(`made for ${os}, probably not for Windows`)
      }
      if (wrongDirection(query, c)) {
        s -= 30
        notes.push('seems to convert the OTHER way round')
      }
      if (c.archived) s -= 30
      if (c.deprecated) s -= 40
      if (c.source === 'npm' && c.name.startsWith('@types/')) s -= 35 // type definitions, not a tool
      return {
        ...c,
        ...(notes.length ? { notes } : {}),
        score: Math.max(0, Math.min(100, Math.round(s)))
      }
    })
    .sort((a, b) => b.score - a.score)
}

/** Evidence as short lines: what a person checks before saying yes. */
export function evidenceLines(c: Candidate): string[] {
  const out: string[] = []
  if (c.version) out.push(`version ${c.version}`)
  if (c.stars !== undefined) out.push(`${c.stars.toLocaleString('en-US')} stars`)
  if (c.downloads !== undefined) out.push(`${c.downloads.toLocaleString('en-US')} downloads/month`)
  if (c.updated) out.push(`updated ${c.updated.slice(0, 10)}`)
  out.push(`license ${c.license || 'not stated'}`)
  if (c.sizeKb !== undefined)
    out.push(c.sizeKb >= 1024 ? `${(c.sizeKb / 1024).toFixed(1)} MB` : `${Math.round(c.sizeKb)} KB`)
  if (c.archived) out.push('ARCHIVED (no longer maintained)')
  if (c.deprecated) out.push('DEPRECATED')
  for (const n of c.notes ?? []) out.push(`WARNING: ${n}`)
  if (c.alsoIds?.length)
    out.push(`also published as ${c.alsoIds.slice(0, 5).join(', ')} (other release branches)`)
  return out
}
