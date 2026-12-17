import { useEffect, useState } from 'react'

/** "12s" / "1m 05s" / "0.3s" */
export function fmtElapsed(ms: number): string {
  if (ms < 10_000) return `${(Math.max(0, ms) / 1000).toFixed(1)}s`
  const s = Math.floor(ms / 1000)
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`
}

/** Milliseconds since `startedAt`, ticking every 500 ms while `running`; frozen at `endedAt` afterwards. */
export function useElapsed(startedAt: number | undefined, running: boolean, endedAt?: number): number | null {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!running) return
    setNow(Date.now())
    const h = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(h)
  }, [running])
  if (startedAt === undefined) return null
  return (running ? now : (endedAt ?? now)) - startedAt
}
