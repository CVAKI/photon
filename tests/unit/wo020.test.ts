import { describe, expect, it } from 'vitest'
import { Router } from '../../src/main/gateway/router'
import { costOf, DEFAULT_PRICES } from '../../src/main/telemetry/prices'
import { Telemetry } from '../../src/main/telemetry/metrics'

const file = { read: async () => null, write: async () => {} }
const base = [{ provider: 'ollama' as const, model: 'big' }]

describe('WO-020 roles', () => {
  it('uses the role model with the default as fallback, at once', async () => {
    const r = new Router(file)
    expect(r.chain('fast', base)).toEqual(base)
    await r.set({ fast: { provider: 'ollama', model: 'small' } })
    expect(r.chain('fast', base).map((s) => s.model)).toEqual(['small', 'big'])
  })

  it('escalates only when set up', async () => {
    const r = new Router(file)
    expect(r.escalate(5)).toBe(false)
    await r.set({ strong: { provider: 'ollama', model: 's' }, escalateAfter: 2 })
    expect([r.escalate(1), r.escalate(2)]).toEqual([false, true])
  })
})

describe('WO-020 cache cost', () => {
  it('prices Claude cache reads and writes', () => {
    const cost = (read: number, write: number) =>
      costOf(DEFAULT_PRICES, 'anthropic', 'claude-sonnet-4-6', 1_000_000, 0, read, write)
    expect(cost(0, 0)).toBeCloseTo(3)
    expect(cost(1_000_000, 0)).toBeCloseTo(0.3)
    expect(cost(0, 1_000_000)).toBeCloseTo(3.75)
  })

  it('records cached tokens, savings and the role', () => {
    const t = new Telemetry(':memory:')
    t.record({
      keyId: 'k',
      provider: 'anthropic',
      model: 'claude-sonnet-4-6',
      inputTokens: 1_000_000,
      outputTokens: 0,
      cachedTokens: 1_000_000,
      role: 'fast',
      latencyMs: 1,
      ok: true
    })
    const s = t.summary('1h')
    expect(s.totals.cachedTokens).toBe(1_000_000)
    expect(s.totals.savedUsd).toBeCloseTo(2.7)
    expect(s.byRole[0]?.id).toBe('fast: claude-sonnet-4-6')
    t.close()
  })
})
