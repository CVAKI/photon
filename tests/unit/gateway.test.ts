import { describe, expect, it } from 'vitest'
import type { ProviderAdapter, StreamChunk } from '../../src/main/gateway/adapters'
import { ProviderError } from '../../src/main/gateway/errors'
import { Gateway, type GatewayEvent } from '../../src/main/gateway/gateway'
import { KeyPool } from '../../src/main/gateway/key-pool'
import { TokenBucket } from '../../src/main/gateway/rate-limiter'
import type { ProviderId } from '../../src/shared/providers'

type Script = (key: string) => StreamChunk[] | ProviderError

function adapterOf(script: Script, seen: string[] = []): ProviderAdapter {
  return {
    stream: async function* (_req: unknown, key: string) {
      seen.push(key)
      const r = script(key)
      if (r instanceof ProviderError) throw r
      for (const c of r) yield c
    }
  } as unknown as ProviderAdapter
}

const OK: StreamChunk[] = [
  { type: 'text', text: 'hi' },
  { type: 'usage', inputTokens: 3, outputTokens: 2 },
  { type: 'end' }
]

function setup(
  keys: Partial<Record<ProviderId, string[]>>,
  scripts: Partial<Record<ProviderId, Script>>
) {
  let clock = 1_000_000
  const events: GatewayEvent[] = []
  const seen: Record<string, string[]> = {}
  const sleeps: number[] = []
  const gw = new Gateway({
    keysFor: async (p) =>
      (keys[p] ?? []).map((k, i) => ({ id: `${p}-${i + 1}`, label: `Key ${i + 1}`, key: k })),
    adapterFor: (p) => adapterOf(scripts[p] ?? (() => OK), (seen[p] ??= [])),
    onEvent: (e) => events.push(e),
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms)
      clock += ms
    }
  })
  return { gw, events, seen, sleeps, advance: (ms: number) => (clock += ms) }
}

async function run(gw: Gateway, chain: { provider: ProviderId; model: string }[]) {
  const out: StreamChunk[] = []
  for await (const c of gw.stream(chain, { messages: [] })) out.push(c)
  return out
}

const C = (provider: ProviderId) => [{ provider, model: 'm' }]

describe('Gateway key rotation', () => {
  it('401: the key is marked dead and the next key answers', async () => {
    const t = setup(
      { openrouter: ['bad', 'good'] },
      { openrouter: (k) => (k === 'bad' ? new ProviderError('auth', 'no', 401) : OK) }
    )
    const out = await run(t.gw, C('openrouter'))
    expect(out[0]).toEqual({ type: 'text', text: 'hi' })
    expect(t.seen.openrouter).toEqual(['bad', 'good'])
    expect(t.gw.states()['openrouter-1']!.state).toBe('dead')
    expect(t.events).toContainEqual({
      type: 'key_switched',
      provider: 'openrouter',
      from: 'Key 1',
      to: 'Key 2',
      reason: 'auth'
    })
  })

  it('402: the key is marked exhausted and the next key answers', async () => {
    const t = setup(
      { groq: ['a', 'b'] },
      { groq: (k) => (k === 'a' ? new ProviderError('credit', 'out', 402) : OK) }
    )
    await run(t.gw, C('groq'))
    expect(t.gw.states()['groq-1']!.state).toBe('exhausted')
  })

  it('429 + Retry-After: cooling, then recovers and works again', async () => {
    let calls = 0
    const t = setup(
      { openai: ['only'] },
      {
        openai: () => (calls++ === 0 ? new ProviderError('rate', 'slow', 429, 2000) : OK)
      }
    )
    const out = await run(t.gw, C('openai'))
    expect(out[0]).toEqual({ type: 'text', text: 'hi' })
    expect(t.sleeps).toEqual([2000]) // waited exactly the Retry-After
    expect(calls).toBe(2)
    expect(t.gw.states()['openai-1']!.state).toBe('healthy')
  })

  it('5xx: retried on the next key', async () => {
    const t = setup(
      { venice: ['a', 'b'] },
      { venice: (k) => (k === 'a' ? new ProviderError('server', 'boom', 503) : OK) }
    )
    await run(t.gw, C('venice'))
    expect(t.seen.venice).toEqual(['a', 'b'])
    expect(t.sleeps).toEqual([]) // no waiting: the other key was ready
  })

  it('all keys dead: falls to the next provider in the chain', async () => {
    const t = setup(
      { openrouter: ['x', 'y'], groq: ['g'] },
      { openrouter: () => new ProviderError('auth', 'no', 401) }
    )
    const out = await run(t.gw, [
      { provider: 'openrouter', model: 'a' },
      { provider: 'groq', model: 'b' }
    ])
    expect(out[0]).toEqual({ type: 'text', text: 'hi' })
    expect(t.events).toContainEqual({
      type: 'provider_switched',
      from: 'openrouter',
      to: 'groq',
      reason: 'auth'
    })
  })

  it('every provider fails: one clear error naming each', async () => {
    const t = setup(
      { openrouter: ['x'], groq: ['g'] },
      {
        openrouter: () => new ProviderError('auth', 'bad key', 401),
        groq: () => new ProviderError('credit', 'no credit', 402)
      }
    )
    await expect(
      run(t.gw, [
        { provider: 'openrouter', model: 'a' },
        { provider: 'groq', model: 'b' }
      ])
    ).rejects.toThrow(/No provider could answer.*OpenRouter: bad key.*Groq: no credit/)
  })

  it('a provider with no key is skipped', async () => {
    const t = setup({ groq: ['g'] }, {})
    const out = await run(t.gw, [
      { provider: 'openai', model: 'a' },
      { provider: 'groq', model: 'b' }
    ])
    expect(out[0]).toEqual({ type: 'text', text: 'hi' })
  })

  it('a bad request (400) is not retried on other keys', async () => {
    const t = setup(
      { openai: ['a', 'b'] },
      { openai: () => new ProviderError('client', 'bad model', 400) }
    )
    await expect(run(t.gw, C('openai'))).rejects.toThrow('bad model')
    expect(t.seen.openai).toEqual(['a'])
    expect(t.gw.states()['openai-1']!.state).toBe('healthy')
  })

  it('a failure after text was already delivered is thrown, not replayed', async () => {
    const t = setup(
      { openai: ['a', 'b'] },
      {
        openai: () => {
          throw new Error('unused')
        }
      }
    )
    const gw = new Gateway({
      keysFor: async () => [
        { id: 'k1', label: 'Key 1', key: 'a' },
        { id: 'k2', label: 'Key 2', key: 'b' }
      ],
      adapterFor: () =>
        ({
          stream: async function* () {
            yield { type: 'text', text: 'partial' }
            throw new ProviderError('server', 'cut', 500)
          }
        }) as unknown as ProviderAdapter
    })
    const got: StreamChunk[] = []
    await expect(
      (async () => {
        for await (const c of gw.stream(C('openai'), { messages: [] })) got.push(c)
      })()
    ).rejects.toThrow('cut')
    expect(got).toEqual([{ type: 'text', text: 'partial' }])
    void t
  })

  it('revive puts a dead key back in play', async () => {
    const t = setup({ openai: ['a'] }, { openai: () => new ProviderError('auth', 'no', 401) })
    await expect(run(t.gw, C('openai'))).rejects.toThrow()
    expect(t.gw.states()['openai-1']!.state).toBe('dead')
    expect(t.gw.revive('openai-1')).toBe(true)
    expect(t.gw.states()['openai-1']!.state).toBe('healthy')
  })

  it('snapshots and events never contain a secret key', async () => {
    const t = setup(
      { openai: ['sk-SECRET-1', 'sk-SECRET-2'] },
      { openai: (k) => (k === 'sk-SECRET-1' ? new ProviderError('auth', 'no', 401) : OK) }
    )
    await run(t.gw, C('openai'))
    const dump = JSON.stringify([t.gw.states(), t.events])
    expect(dump).not.toContain('SECRET')
  })
})

describe('KeyPool', () => {
  const saved = [
    { id: 'a', label: 'A', key: 'ka' },
    { id: 'b', label: 'B', key: 'kb' },
    { id: 'c', label: 'C', key: 'kc' }
  ]
  it('failover uses the first healthy key; round-robin rotates; least-used balances', () => {
    const f = new KeyPool()
    f.sync(saved)
    expect(f.acquire()?.id).toBe('a')
    expect(f.acquire()?.id).toBe('a')

    const rr = new KeyPool({ strategy: 'round-robin' })
    rr.sync(saved)
    expect([rr.acquire()?.id, rr.acquire()?.id, rr.acquire()?.id]).toEqual(['a', 'b', 'c'])

    const lu = new KeyPool({ strategy: 'least-used' })
    lu.sync(saved)
    lu.report('a', 'ok', { tokens: 100 })
    lu.report('b', 'ok', { tokens: 10 })
    expect(lu.acquire()?.id).toBe('c')
  })

  it('sync keeps health of existing keys and drops removed ones', () => {
    const p = new KeyPool()
    p.sync(saved)
    p.report('a', 'auth')
    p.sync([saved[0]!, saved[2]!])
    expect(p.snapshot().map((k) => [k.id, k.state])).toEqual([
      ['a', 'dead'],
      ['c', 'healthy']
    ])
  })

  it('a budget exhausts the key and warns at 80%', () => {
    const p = new KeyPool()
    p.sync([{ ...saved[0]!, budget: 100 }])
    expect(p.report('a', 'ok', { tokens: 85 })).toMatch(/80%/)
    expect(p.report('a', 'ok', { tokens: 20 })).toMatch(/budget/)
    expect(p.snapshot()[0]!.state).toBe('exhausted')
  })

  it('the rate limiter holds a key back when its bucket is empty', () => {
    let t = 0
    const p = new KeyPool({ now: () => t, rate: { capacity: 2, refillPerSec: 1 } })
    p.sync([saved[0]!])
    expect(p.acquire()).not.toBeNull()
    expect(p.acquire()).not.toBeNull()
    expect(p.acquire()).toBeNull()
    expect(p.msUntilAvailable()).toBe(1000)
    t += 1000
    expect(p.acquire()).not.toBeNull()
  })
})

describe('TokenBucket', () => {
  it('refills over time up to capacity', () => {
    let t = 0
    const b = new TokenBucket(3, 1, () => t)
    expect([b.tryTake(), b.tryTake(), b.tryTake(), b.tryTake()]).toEqual([true, true, true, false])
    t += 10_000
    expect(b.canTake(3)).toBe(true)
    expect(b.canTake(4)).toBe(false)
  })
})
