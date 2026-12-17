import { useEffect, useState } from 'react'

/** Types the lines out one character at a time. Returns the text shown so far for each line. */
export function useTyping(lines: string[], speed = 34): string[] {
  const total = lines.reduce((a, l) => a + l.length, 0)
  const still =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  const [n, setN] = useState(still ? total : 0)
  useEffect(() => {
    if (n >= total) return
    const t = setTimeout(() => setN(n + 1), n === 0 ? 350 : speed)
    return () => clearTimeout(t)
  }, [n, total, speed])
  let left = n
  return lines.map((l) => {
    const k = Math.max(0, Math.min(l.length, left))
    left -= k
    return l.slice(0, k)
  })
}
