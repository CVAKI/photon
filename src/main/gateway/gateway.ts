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

const LOCAL_KEY = { id: 'ollama:local', label: 'Local', key: '' }

/**
 * Sends a chat request through the key pool of each provider in the chain. A dead, empty or
 * rate-limited key never reaches the agent: the next key is tried, then the next provider.
 * A failure after the first chunk was already delivered cannot be replayed and is thrown.
 */
export class Gateway {
  private pools = new Map<ProviderId, KeyPool>()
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
    const problems: string[] = []
    let lastKind: ErrorKind = 'server'

    for (const [i, step] of chain.entries()) {
      const name = PROVIDER_LABELS[step.provider]
      const next = chain[i + 1]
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
        const key = pool.acquire(tried)
        if (!key) {
          const wait = pool.msUntilAvailable()
          if (wait !== null && wait <= this.maxWaitMs && waits < this.maxWaits) {
            waits++
            await this.sleep(wait, req.signal)
            tried.clear()
            continue
          }
          break
        }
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
        try {
          for await (const c of adapter.stream({ ...req, model: step.model }, key.secret)) {
            if (c.type === 'usage') tokens += c.inputTokens + c.outputTokens
            delivered = true
            yield c
          }
          const warn = pool.report(key.id, 'ok', { tokens })
          if (warn) this.emit({ type: 'budget_warning', provider: step.provider, message: warn })
          return
        } catch (e) {
          if (!(e instanceof ProviderError)) throw e
          if (e.kind === 'client' && !delivered) throw e // a bad request fails on every key
          pool.report(key.id, e.kind, { retryAfterMs: e.retryAfterMs, message: e.message })
          this.emit({ type: 'key_state', provider: step.provider })
          if (delivered) throw e // part of the answer is already out; it cannot be replayed
          failure = e
          lastKind = e.kind
          tried.add(key.id)
          prev = { label: key.label, kind: e.kind }
        }
      }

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
