const STOP = new Set(
  'a an and are as at be but by can do for from how i in is it me my of on or our please that the this to use was we what when where which with you your'.split(
    ' '
  )
)

/** An FTS5 query: any of the meaningful words. Quoted, so the text cannot act as query syntax. */
export function ftsQuery(text: string): string {
  const words = text.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []
  const useful = [...new Set(words.filter((w) => w.length > 1 && !STOP.has(w)))].slice(0, 24)
  return useful.map((w) => `"${w}"`).join(' OR ')
}

export function cosine(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) return 0
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!
    na += a[i]! * a[i]!
    nb += b[i]! * b[i]!
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0
}

/** Reciprocal rank fusion of several best-first id lists. */
export function fuse(lists: number[][], k = 60): number[] {
  const score = new Map<number, number>()
  for (const list of lists)
    list.forEach((id, rank) => score.set(id, (score.get(id) ?? 0) + 1 / (k + rank + 1)))
  return [...score.keys()].sort((a, b) => score.get(b)! - score.get(a)!)
}
