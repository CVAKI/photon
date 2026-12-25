import type { ErrorKind, KeyInfo, Strategy } from '@shared/providers'
import { TokenBucket } from './rate-limiter'

export type KeyState = KeyInfo['state']
export type { Strategy }

export interface PoolKey {
  id: string
  label: string
  secret: string
  /** Lower = tried first (failover). */
  priority: number
  state: KeyState
  /** While cooling: epoch ms when the key may be used again. */
  coolUntil: number
  lastError?: string
  /** Tokens used through this pool since the app started. */
  used: number
  /** Optional ceiling; the key counts as exhausted once it is reached. */
  budget?: number
}

export interface PoolOptions {
  strategy?: Strategy
  now?: () => number
  /** Per-key request limiter: `capacity` at once, `refillPerSec` sustained. */
  rate?: { capacity: number; refillPerSec: number }
  /** How long a 5xx / network failure keeps a key out. */
  serverCoolMs?: number
  /** Cool-down for a 429 that came without Retry-After. */
  rateCoolMs?: number
}

export interface ReportInfo {
  retryAfterMs?: number
  message?: string
  tokens?: number
  /** A rate limit or outage then rests the key for this model only. */
  model?: string
}

const DEFAULT_RATE = { capacity: 20, refillPerSec: 1 }

/** The keys of ONE provider, with their health. Secrets never leave this class except through acquire(). */
export class KeyPool {
  private keys: PoolKey[] = []
  private buckets = new Map<string, TokenBucket>()
  private rr = 0
  /** "keyId\nmodel" -> epoch ms until which that key is left alone for that model. */
  private modelCool = new Map<string, number>()
  private now: () => number
  private strategy: Strategy
  private rate: { capacity: number; refillPerSec: number }
  private serverCoolMs: number
  private rateCoolMs: number

  constructor(opts: PoolOptions = {}) {
    this.now = opts.now ?? Date.now
    this.strategy = opts.strategy ?? 'failover'
    this.rate = opts.rate ?? DEFAULT_RATE
    this.serverCoolMs = opts.serverCoolMs ?? 5_000
    this.rateCoolMs = opts.rateCoolMs ?? 30_000
  }

  /** Brings the pool in line with the saved keys: adds new ones, drops removed ones, keeps health of the rest. */
  sync(saved: { id: string; label: string; key: string; budget?: number }[]): void {
    const byId = new Map(this.keys.map((k) => [k.id, k]))
    this.keys = saved.map((s, i) => {
      const old = byId.get(s.id)
      if (old) {
        old.label = s.label
        old.secret = s.key
        old.priority = i
        old.budget = s.budget || undefined
        return old
      }
      this.buckets.set(s.id, new TokenBucket(this.rate.capacity, this.rate.refillPerSec, this.now))
      return {
        id: s.id,
        label: s.label,
        secret: s.key,
        priority: i,
        state: 'healthy' as KeyState,
        coolUntil: 0,
        used: 0,
        budget: s.budget || undefined
      }
    })
    for (const id of [...this.buckets.keys()]) {
      if (!this.keys.some((k) => k.id === id)) this.buckets.delete(id)
    }
  }

  private coolFor(id: string, model?: string): number {
    return model ? (this.modelCool.get(`${id}\n${model}`) ?? 0) : 0
  }

  private refresh(): void {
    const t = this.now()
    for (const [k, until] of this.modelCool) if (until <= t) this.modelCool.delete(k)
    for (const k of this.keys) {
      if (k.state === 'cooling' && k.coolUntil <= t) {
        k.state = 'healthy'
        k.coolUntil = 0
      }
    }
  }

  /** A usable key (and one rate-limit token spent on it), skipping `exclude`; null when none is usable right now. */
  acquire(exclude: ReadonlySet<string> = new Set(), model?: string): PoolKey | null {
    this.refresh()
    const ok = this.keys.filter(
      (k) =>
        k.state === 'healthy' &&
        !exclude.has(k.id) &&
        !this.coolFor(k.id, model) &&
        this.buckets.get(k.id)?.canTake()
    )
    if (!ok.length) return null
    let pick: PoolKey
    switch (this.strategy) {
      case 'round-robin':
        pick = ok[this.rr++ % ok.length]!
        break
      case 'least-used':
        pick = [...ok].sort((a, b) => a.used - b.used || a.priority - b.priority)[0]!
        break
      default:
        pick = [...ok].sort((a, b) => a.priority - b.priority)[0]!
    }
    this.buckets.get(pick.id)?.tryTake()
    return pick
  }

  /**
   * Shortest wait until some key could be used again: a cooling key recovering, or a rate-limit
   * bucket refilling. null = nothing will recover on its own (all dead / exhausted / no keys).
   */
  msUntilAvailable(model?: string): number | null {
    this.refresh()
    let best: number | null = null
    const t = this.now()
    for (const k of this.keys) {
      let ms: number | null = null
      if (k.state === 'cooling') ms = Math.max(0, k.coolUntil - t)
      else if (k.state === 'healthy')
        ms = Math.max(this.coolFor(k.id, model) - t, this.buckets.get(k.id)?.msUntil() ?? 0)
      if (ms !== null && (best === null || ms < best)) best = ms
    }
    return best
  }

  /** Records how a request with this key went. Returns a warning text when the key's budget is nearly used. */
  report(id: string, kind: ErrorKind | 'ok', info: ReportInfo = {}): string | undefined {
    const k = this.keys.find((x) => x.id === id)
    if (!k) return
    if (kind === 'ok') {
      k.used += info.tokens ?? 0
      if (k.budget && k.used >= k.budget) {
        k.state = 'exhausted'
        k.lastError = 'Token budget reached'
        return `${k.label} reached its token budget.`
      }
      if (k.budget && k.used >= k.budget * 0.8) return `${k.label} used 80% of its token budget.`
      return
    }
    k.lastError = info.message
    if (kind === 'auth') k.state = 'dead'
    else if (kind === 'credit') k.state = 'exhausted'
    else if (kind === 'rate' || kind === 'server' || kind === 'network') {
      const ms = kind === 'rate' ? (info.retryAfterMs ?? this.rateCoolMs) : this.serverCoolMs
      if (info.model) this.modelCool.set(`${id}\n${info.model}`, this.now() + ms)
      else {
        k.state = 'cooling'
        k.coolUntil = this.now() + ms
      }
    }
    // 'client' (a bad request) says nothing about the key
    return
  }

  /** The user re-enables a dead / exhausted key (after fixing or topping up). */
  revive(id: string): boolean {
    const k = this.keys.find((x) => x.id === id)
    if (!k) return false
    k.state = 'healthy'
    k.coolUntil = 0
    k.lastError = undefined
    for (const m of this.modelCool.keys()) if (m.startsWith(`${id}\n`)) this.modelCool.delete(m)
    return true
  }

  setStrategy(s: Strategy): void {
    this.strategy = s
  }

  /** Health of every key, without secrets. */
  snapshot(): { id: string; label: string; state: KeyState; lastError?: string; used: number }[] {
    this.refresh()
    return this.keys.map((k) => ({
      id: k.id,
      label: k.label,
      // resting for some model shows as cooling, though other models may still use it
      state:
        k.state === 'healthy' && [...this.modelCool.keys()].some((m) => m.startsWith(`${k.id}\n`))
          ? ('cooling' as const)
          : k.state,
      lastError: k.lastError,
      used: k.used
    }))
  }

  get size(): number {
    return this.keys.length
  }
}
