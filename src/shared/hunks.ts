/** WO-018: an edit split into separate changes, so each one can be accepted or rejected. */
export interface Hunk {
  /** The unchanged line just above, for the reader. */
  above: string
  old: string[]
  new: string[]
}

type Part = { same: string } | { hunk: Hunk }

const MAX_CELLS = 4_000_000
const lines = (t: string): string[] => (t ? t.split(/\r?\n/) : [])

function parts(before: string, after: string): Part[] {
  const a = lines(before)
  const b = lines(after)
  let s = 0
  while (s < a.length && s < b.length && a[s] === b[s]) s++
  let e = 0
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++
  const x = a.slice(s, a.length - e)
  const y = b.slice(s, b.length - e)
  const out: Part[] = a.slice(0, s).map((same) => ({ same }))
  let open: Hunk | null = null
  let last = a[s - 1] ?? ''
  const change = (): Hunk => {
    if (!open) out.push({ hunk: (open = { above: last, old: [], new: [] }) })
    return open
  }
  if (x.length * y.length > MAX_CELLS) {
    // too large to compare line by line: one change
    change().old.push(...x)
    change().new.push(...y)
  } else {
    // longest common subsequence, filled from the end
    const w = y.length + 1
    const t = new Uint32Array((x.length + 1) * w)
    for (let i = x.length - 1; i >= 0; i--)
      for (let j = y.length - 1; j >= 0; j--)
        t[i * w + j] =
          x[i] === y[j]
            ? t[(i + 1) * w + j + 1]! + 1
            : Math.max(t[(i + 1) * w + j]!, t[i * w + j + 1]!)
    let i = 0
    let j = 0
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) {
        out.push({ same: x[i]! })
        last = x[i]!
        open = null
        i++
        j++
      } else if (j >= y.length || (i < x.length && t[(i + 1) * w + j]! >= t[i * w + j + 1]!)) {
        change().old.push(x[i++]!)
      } else change().new.push(y[j++]!)
    }
  }
  return [...out, ...a.slice(a.length - e).map((same) => ({ same }))]
}

export function hunksOf(before: string, after: string): Hunk[] {
  return parts(before, after).flatMap((p) => ('hunk' in p ? [p.hunk] : []))
}

/** The text with only the accepted changes (by index) made. */
export function applyHunks(before: string, after: string, accepted: number[]): string {
  const eol = (before || after).includes('\r\n') ? '\r\n' : '\n'
  let n = 0
  return parts(before, after)
    .flatMap((p) => ('same' in p ? [p.same] : accepted.includes(n++) ? p.hunk.new : p.hunk.old))
    .join(eol)
}
