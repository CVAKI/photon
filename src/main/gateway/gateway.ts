import {
  PROVIDER_LABELS,
  type ChainStep,
  type ErrorKind,
  type ProviderId,
  type Strategy
} from '@shared/providers'
import type { ChatRequest, ProviderAdapter, StreamChunk } from './adapters'
import { ProviderError } from './errors'
import { KeyPool, type PoolOptions } from './key-pool'

export type { ChainStep }

export type GatewayEvent =
  | {
      type: 'key_switched'
      provider: ProviderId
      from: string
      to: string
      reason: ErrorKind
    }
  | {
      type: 'provider_switched'
      from: ProviderId
      to: ProviderId
      reason: ErrorKind | 'no_keys'
    }
  | { type: 'key_state'; provider: ProviderId }
  | { type: 'budget_warning'; provider: ProviderId; message: string }

/** WO-014: what the gateway reports and asks. Implemented by Telemetry; optional so tests and tools can skip it. */
export interface GatewayTelemetry {
  usage(u: {
    keyId: string
    provider: ProviderId
    model: string
    inputTokens: number
    outputTokens: number
    latencyMs: number
    ok: boolean
    errorKind?: string
    sessionId?: string
    role?: string
    cachedTokens?: number
    cacheWriteTokens?: number
  }): void
  keyEvent(e: { keyId: string; kind: string; message: string }): void
  /** Before a request: the day and chat budgets. */
  guardRequest(sessionId?: string): { level: 'ok' | 'warn' | 'block'; message?: string }
  /** Before a key is used: its daily budget. */
  guardKey(keyId: string, label: string): { level: 'ok' | 'warn' | 'block'; message?: string }
}

export interface GatewayDeps {
  /** Decrypted keys of a provider, in saved order (ProviderService.keysFor). */
  keysFor(
    provider: ProviderId
  ): Promise<{ id: string; label: string; key: string; budget?: number }[]>
  adapterFor(id: ProviderId): ProviderAdapter
  onEvent?: (e: GatewayEvent) => void
  now?: () => number
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  pool?: PoolOptions
  /** Longest we wait for a cooling key before giving up on a provider. */
  maxWaitMs?: number
  /** How many times one request may wait for a key to recover. */
  maxWaits?: number
  /** Current key-choice strategy (saved setting). */
  strategy?: () => Promise<Strategy>
  telemetry?: GatewayTelemetry
}

const defaultSleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    const t = setTimeout(resolve, ms)
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t)
        resolve()
      },
      { once: true }
    )
  })

/** A model that kept failing is skipped this long, as long as another one can answer. */
const REST_MS = 3 * 60_000
/** Keys tried on one failing model before moving to the fallback. */
const TRIES_WITH_FALLBACK = 3

const LOCAL_KEY = { id: 'ollama:local', label: 'Local', key: '' }

/**
 * Sends a chat request through the key pool of each provider in the chain. A dead, empty or
 * rate-limited key never reaches the agent: the next key is tried, then the next provider.
 * A failure after the first chunk was already delivered cannot be replayed and is thrown.
 */
export class Gateway {
  private pools = new Map<ProviderId, KeyPool>()
  private resting = new Map<string, number>()
  private maxWaitMs: number
  private maxWaits: number
  private sleep: (ms: number, signal?: AbortSignal) => Promise<void>

  constructor(private d: GatewayDeps) {
    this.maxWaitMs = d.maxWaitMs ?? 10_000
    this.maxWaits = d.maxWaits ?? 3
    this.sleep = d.sleep ?? defaultSleep
  }

  private emit(e: GatewayEvent): void {
    this.d.onEvent?.(e)
  }

  private async poolFor(provider: ProviderId): Promise<KeyPool> {
    let pool = this.pools.get(provider)
    if (!pool) {
      pool = new KeyPool({ ...this.d.pool, now: this.d.now })
      this.pools.set(provider, pool)
    }
    const saved = provider === 'ollama' ? [LOCAL_KEY] : await this.d.keysFor(provider)
    pool.sync(saved)
    if (this.d.strategy) pool.setStrategy(await this.d.strategy())
    return pool
  }

  setStrategy(strategy: Strategy): void {
    for (const p of this.pools.values()) p.setStrategy(strategy)
  }

  /** Health of every known key by id, for the key list. */
  states(): Record<string, { state: string; lastError?: string; used: number }> {
    const out: Record<string, { state: string; lastError?: string; used: number }> = {}
    for (const pool of this.pools.values())
      for (const k of pool.snapshot())
        out[k.id] = { state: k.state, lastError: k.lastError, used: k.used }
    return out
  }

  revive(keyId: string): boolean {
    for (const [provider, pool] of this.pools) {
      if (pool.revive(keyId)) {
        this.d.telemetry?.keyEvent({
          keyId,
          kind: 'revived',
          message: 'Put back in use by the user'
        })
        this.emit({ type: 'key_state', provider })
        return true
      }
    }
    return false
  }

  async *stream(
    chain: ChainStep[],
    req: Omit<ChatRequest, 'model'>
  ): AsyncGenerator<StreamChunk, void, void> {
    if (!chain.length) throw new ProviderError('client', 'No model is chosen for this request.')
    const tel = this.d.telemetry
    const gate = tel?.guardRequest(req.sessionId)
    if (gate?.level === 'block')
      throw new ProviderError('client', gate.message ?? 'Budget reached.')
    if (gate?.level === 'warn' && gate.message)
      this.emit({ type: 'budget_warning', provider: chain[0]!.provider, message: gate.message })
    const problems: string[] = []
    let lastKind: ErrorKind = 'server'

    for (const [i, step] of chain.entries()) {
      const name = PROVIDER_LABELS[step.provider]
      const next = chain[i + 1]
      const modelId = `${step.provider}|${step.model}`
      const clock = this.d.now ?? Date.now
      const rests = (s: ChainStep): boolean =>
        (this.resting.get(`${s.provider}|${s.model}`) ?? 0) > clock()
      if (rests(step) && chain.slice(i + 1).some((s) => !rests(s))) {
        problems.push(`${name}: ${step.model} is resting after repeated failures`)
        continue
      }
      let busy = 0
      const pool = await this.poolFor(step.provider)
      if (pool.size === 0) {
        problems.push(`${name}: no key saved`)
        if (next)
          this.emit({
            type: 'provider_switched',
            from: step.provider,
            to: next.provider,
            reason: 'no_keys'
          })
        continue
      }
      const adapter = this.d.adapterFor(step.provider)
      const tried = new Set<string>()
      let waits = 0
      let prev: { label: string; kind: ErrorKind } | null = null
      let failure: ProviderError | null = null

      for (;;) {
        if (req.signal?.aborted) throw new ProviderError('network', 'Request cancelled')
        const key = pool.acquire(tried, step.model)
        if (!key) {
          const wait = pool.msUntilAvailable(step.model)
          if (wait !== null && wait <= this.maxWaitMs && waits < this.maxWaits) {
            waits++
            await this.sleep(wait, req.signal)
            tried.clear()
            continue
          }
          break
        }
        const kg = tel?.guardKey(key.id, key.label)
        if (kg?.level === 'block') {
          // this key's own daily budget is used up: skip it for this request, it is not dead
          tried.add(key.id)
          failure = failure ?? new ProviderError('credit', kg.message ?? 'Key budget reached.')
          continue
        }
        if (kg?.level === 'warn' && kg.message)
          this.emit({ type: 'budget_warning', provider: step.provider, message: kg.message })
        if (prev) {
          this.emit({
            type: 'key_switched',
            provider: step.provider,
            from: prev.label,
            to: key.label,
            reason: prev.kind
          })
        }

        let delivered = false
        let tokens = 0
        let tokensIn = 0
        let tokensOut = 0
        let cached = 0
        let written = 0
        const started = (this.d.now ?? Date.now)()
        const tally = (ok: boolean, errorKind?: string): void => {
          if (req.signal?.aborted) return // the user pressed Stop: not a provider result
          tel?.usage({
            keyId: key.id,
            provider: step.provider,
            model: step.model,
            inputTokens: tokensIn,
            outputTokens: tokensOut,
            latencyMs: (this.d.now ?? Date.now)() - started,
            ok,
            errorKind,
            sessionId: req.sessionId,
            role: req.role,
            cachedTokens: cached,
            cacheWriteTokens: written
          })
        }
        try {
          for await (const c of adapter.stream({ ...req, model: step.model }, key.secret)) {
            if (c.type === 'usage') {
              tokens += c.inputTokens + c.outputTokens
              tokensIn += c.inputTokens
              tokensOut += c.outputTokens
              cached += c.cachedTokens ?? 0
              written += c.cacheWriteTokens ?? 0
            }
            delivered = true
            yield c
          }
          tally(true)
          this.resting.delete(modelId)
          const warn = pool.report(key.id, 'ok', { tokens })
          if (warn) this.emit({ type: 'budget_warning', provider: step.provider, message: warn })
          return
        } catch (e) {
          if (!(e instanceof ProviderError)) throw e
          tally(false, e.kind)
          if (e.kind !== 'client' && !req.signal?.aborted)
            tel?.keyEvent({ keyId: key.id, kind: e.kind, message: e.message })
          if (e.kind === 'client' && !delivered) {
            // a bad request fails on every key; a role's model may still have a fallback that works
            if (!next || !req.role) throw e
            this.resting.set(modelId, clock() + REST_MS)
            failure = e
            lastKind = e.kind
            break
          }
          pool.report(key.id, e.kind, {
            retryAfterMs: e.retryAfterMs,
            message: e.message,
            model: step.model
          })
          this.emit({ type: 'key_state', provider: step.provider })
          if (delivered) throw e // part of the answer is already out; it cannot be replayed
          failure = e
          lastKind = e.kind
          tried.add(key.id)
          prev = { label: key.label, kind: e.kind }
          if (e.kind === 'rate' || e.kind === 'server' || e.kind === 'network') {
            busy++
            if (next && busy >= TRIES_WITH_FALLBACK) break
          }
        }
      }

      if (busy) this.resting.set(modelId, clock() + REST_MS)

      problems.push(
        `${name}: ${failure ? failure.message : 'all keys are unavailable (dead, out of credit or cooling)'}`
      )
      if (next) {
        this.emit({
          type: 'provider_switched',
          from: step.provider,
          to: next.provider,
          reason: failure ? failure.kind : 'server'
        })
      }
    }

    throw new ProviderError(
      lastKind === 'client' ? 'server' : lastKind,
      `No provider could answer. ${problems.join(' | ')}`
    )
  }
}
