import { describe, expect, it } from 'vitest'
import type { ProviderAdapter, StreamChunk } from '../../src/main/gateway/adapters'
import { ProviderError } from '../../src/main/gateway/errors'
import { Gateway, type GatewayEvent } from '../../src/main/gateway/gateway'
import { Telemetry } from '../../src/main/telemetry/metrics'
import { buildOtlp, OtelExporter } from '../../src/main/telemetry/otel'
import { costOf, DEFAULT_PRICES, parsePriceTable, priceFor } from '../../src/main/telemetry/prices'
import { DEFAULT_BUDGET } from '../../src/shared/telemetry'

const base = {
  keyId: 'k1',
  provider: 'anthropic',
  model: 'claude-opus-5-5',
  inputTokens: 1000,
  outputTokens: 500,
  latencyMs: 800,
  ok: true
}

describe('price table', () => {
  it('the longest match wins and cost is tokens x price', () => {
    expect(priceFor(DEFAULT_PRICES, 'anthropic', 'claude-opus-5-5')).toEqual({
      input: 4,
      output: 20
    })
    expect(priceFor(DEFAULT_PRICES, 'openrouter', 'anthropic/claude-fable-5-2')).toEqual({
      input: 8,
      output: 40,
      cachedInput: 0.2
    })
    expect(costOf(DEFAULT_PRICES, 'anthropic', 'claude-opus-5-5', 1_000_000, 1_000_000)).toBe(24)
  })
  it('an unknown model has no price, a local model is free', () => {
    expect(costOf(DEFAULT_PRICES, 'openai', 'gpt-x', 10, 10)).toBeNull()
    expect(costOf(DEFAULT_PRICES, 'ollama', 'llama3', 5000, 5000)).toBe(0)
    expect(
      costOf(DEFAULT_PRICES, 'openrouter', 'nvidia/nemotron-3.5-lightning:free', 5000, 5000)
    ).toBe(0)
    // a line the user wrote wins over the free rule
    const own = { models: [{ match: 'nemotron', input: 1000, output: 1000 }] }
    expect(costOf(own, 'openrouter', 'nvidia/nemotron-3.5-lightning:free', 1000, 0)).toBe(1)
  })
  it('validates what the user edits', () => {
    expect(parsePriceTable('{').ok).toBe(false)
    expect(parsePriceTable('{"models":[{"match":"x","input":-1,"output":1}]}').ok).toBe(false)
    expect(parsePriceTable('{"models":[{"match":"x","input":1,"output":2}]}').ok).toBe(true)
  })
})

describe('Telemetry', () => {
  it('records requests and sums them by provider, model and key', () => {
    const t = new Telemetry(':memory:')
    t.record(base)
    t.record({ ...base, keyId: 'k2', provider: 'openai', model: 'gpt-x' })
    t.record({ ...base, ok: false, errorKind: 'rate' })
    const s = t.summary('24h')
    expect(s.totals.requests).toBe(3)
    expect(s.totals.errors).toBe(1)
    expect(s.totals.inputTokens).toBe(3000)
    // 1000 in x $4 + 500 out x $20 per million = $0.014; the failed request and the unpriced model cost 0
    expect(s.totals.costUsd).toBeCloseTo(0.014, 6)
    expect(s.totals.unpriced).toBe(1)
    expect(s.byProvider.map((r) => r.id).sort()).toEqual(['anthropic', 'openai'])
    expect(s.byKey.find((r) => r.id === 'k1')!.errors).toBe(1)
    expect(s.byModel[0]!.id).toBe('claude-opus-5-5')
  })

  it('the price table can be edited and reset', () => {
    const t = new Telemetry(':memory:')
    expect(t.setPrices('{"models":[{"match":"gpt-x","input":1,"output":2}]}')).toEqual({ ok: true })
    t.record({
      ...base,
      provider: 'openai',
      model: 'gpt-x',
      inputTokens: 1_000_000,
      outputTokens: 0
    })
    expect(t.summary('24h').totals.costUsd).toBe(1)
    expect(t.setPrices('nope').ok).toBe(false)
    expect(t.setPrices(null)).toEqual({ ok: true })
    expect(t.pricesCustom()).toBe(false)
  })

  it('error rate, latency and the p95', () => {
    const t = new Telemetry(':memory:')
    for (let i = 1; i <= 100; i++) t.record({ ...base, latencyMs: i * 10 })
    t.record({ ...base, ok: false, latencyMs: 99999 })
    const s = t.summary('1h')
    expect(s.totals.avgLatencyMs).toBe(505)
    expect(s.totals.p95LatencyMs).toBe(950)
    expect(s.totals.errors).toBe(1)
  })

  it('the timeline has a slot for every period, empty ones included', () => {
    let now = Date.UTC(2026, 11, 21, 12, 0, 0)
    const t = new Telemetry(':memory:', { now: () => now })
    t.record({ ...base, at: now - 30 * 60_000 })
    t.record({ ...base, at: now - 30 * 60_000, ok: false })
    const s = t.summary('1h')
    expect(s.timeline.length).toBeGreaterThanOrEqual(60)
    expect(s.timeline.reduce((n, p) => n + p.requests, 0)).toBe(2)
    expect(s.timeline.find((p) => p.requests > 0)).toMatchObject({ requests: 2, errors: 1 })
    expect(s.timeline.filter((p) => p.requests === 0).length).toBeGreaterThan(50)
    now += 1
  })

  it("every range puts today's requests into the last buckets (not only the 1 hour one)", () => {
    const t = new Telemetry(':memory:')
    t.record(base)
    t.record({ ...base, ok: false })
    for (const range of ['1h', '24h', '7d', '30d'] as const) {
      const s = t.summary(range)
      expect(
        s.timeline.reduce((n, p) => n + p.requests, 0),
        range
      ).toBe(2)
      expect(
        s.timeline.reduce((n, p) => n + p.errors, 0),
        range
      ).toBe(1)
    }
  })

  it('tells the window when something is recorded', () => {
    let n = 0
    const t = new Telemetry(':memory:', { onChange: () => n++ })
    t.record(base)
    t.recordKeyEvent({ keyId: 'k1', kind: 'rate', message: 'slow down' })
    expect(n).toBe(2)
    expect(t.summary('1h').keyEvents[0]).toMatchObject({ keyId: 'k1', kind: 'rate' })
  })

  it('a database failure never reaches the caller', () => {
    const t = new Telemetry(':memory:')
    t.close()
    expect(() => t.record(base)).not.toThrow()
    expect(() => t.recordKeyEvent({ keyId: 'k', kind: 'x', message: 'y' })).not.toThrow()
  })

  it('stays fast with 100k rows', () => {
    const t = new Telemetry(':memory:')
    const db = (
      t as unknown as {
        db: { exec(s: string): void; prepare(s: string): { run(...a: unknown[]): void } }
      }
    ).db
    const now = Date.now()
    db.exec('BEGIN')
    const ins = db.prepare(
      'INSERT INTO usage (key_id, provider, model, input_tokens, output_tokens, cost_usd, latency_ms, ok, at, session_id) VALUES (?,?,?,?,?,?,?,?,?,?)'
    )
    for (let i = 0; i < 100_000; i++)
      ins.run(
        `k${i % 5}`,
        i % 2 ? 'anthropic' : 'openai',
        `m${i % 20}`,
        100,
        50,
        0.001,
        200 + (i % 900),
        i % 40 ? 1 : 0,
        now - (i % 600) * 60_000,
        `s${i % 50}`
      )
    db.exec('COMMIT')
    // best of three: the first run is cold and a busy PC (other test files run at the same time) can slow one run
    let best = Infinity
    let requests = 0
    for (let run = 0; run < 3; run++) {
      const t0 = performance.now()
      const s = t.summary('7d', 's1')
      t.guardRequest('s1')
      t.guardKey('k1')
      best = Math.min(best, performance.now() - t0)
      requests = s.totals.requests
    }
    expect(requests).toBe(100_000)
    expect(best).toBeLessThan(1000)
  })
})

describe('budgets', () => {
  const on = { ...DEFAULT_BUDGET, enabled: true }

  it('warns at 80% and again at 100%, once each', () => {
    const t = new Telemetry(':memory:')
    t.setBudget({ ...on, dayUsd: 0.1 })
    expect(t.guardRequest().level).toBe('ok')
    t.record({ ...base, inputTokens: 0, outputTokens: 4000 }) // $0.08 = 80%
    const w = t.guardRequest()
    expect(w.level).toBe('warn')
    expect(w.message).toMatch(/80%/)
    expect(t.guardRequest().level).toBe('ok') // already told
    t.record({ ...base, inputTokens: 0, outputTokens: 1000 }) // $0.10 = 100%
    expect(t.guardRequest()).toMatchObject({
      level: 'warn',
      message: expect.stringMatching(/Over the limit/)
    })
    expect(t.guardRequest().level).toBe('ok')
  })

  it('blocks at 100% only when blocking is on', () => {
    const t = new Telemetry(':memory:')
    t.record({ ...base, inputTokens: 0, outputTokens: 5000 }) // $0.10
    t.setBudget({ ...on, block: true, dayUsd: 0.1 })
    expect(t.guardRequest().level).toBe('block')
    expect(t.guardRequest().level).toBe('block') // stays blocked
    t.setBudget({ ...on, block: false, dayUsd: 0.1 })
    expect(t.guardRequest().level).toBe('warn')
    t.setBudget({ ...on, block: true, dayUsd: 0.1, enabled: false })
    expect(t.guardRequest().level).toBe('ok')
  })

  it('has a limit for one chat and one for one key', () => {
    const t = new Telemetry(':memory:')
    t.record({ ...base, sessionId: 'a', inputTokens: 0, outputTokens: 5000 })
    t.setBudget({ ...on, block: true, sessionUsd: 0.1, keyUsd: { k1: 0.05 } })
    expect(t.guardRequest('a').level).toBe('block')
    expect(t.guardRequest('b').level).toBe('ok')
    expect(t.guardKey('k1').level).toBe('block')
    expect(t.guardKey('k2').level).toBe('ok')
  })

  it("yesterday's spending does not count today", () => {
    let now = Date.now()
    const t = new Telemetry(':memory:', { now: () => now })
    t.record({ ...base, inputTokens: 0, outputTokens: 5000, at: now - 2 * 86_400_000 })
    t.setBudget({ ...on, block: true, dayUsd: 0.1 })
    expect(t.guardRequest().level).toBe('ok')
    now += 1
  })
})

// --------------------------------------------------------------------------- gateway

function gatewayWith(
  t: Telemetry,
  script: (key: string) => StreamChunk[] | ProviderError,
  keys = ['a', 'b']
) {
  const events: GatewayEvent[] = []
  const adapter = {
    stream: async function* (_r: unknown, key: string) {
      const r = script(key)
      if (r instanceof ProviderError) throw r
      for (const c of r) yield c
    }
  } as unknown as ProviderAdapter
  const gw = new Gateway({
    keysFor: async () =>
      keys.map((k, i) => ({ id: `anthropic-${i + 1}`, label: `Key ${i + 1}`, key: k })),
    adapterFor: () => adapter,
    onEvent: (e) => events.push(e),
    telemetry: t
  })
  return { gw, events }
}
const OK: StreamChunk[] = [
  { type: 'text', text: 'hi' },
  { type: 'usage', inputTokens: 1000, outputTokens: 500 },
  { type: 'end' }
]
const chain = [{ provider: 'anthropic' as const, model: 'claude-opus-5-5' }]
async function drain(gw: Gateway, sessionId?: string) {
  const out: StreamChunk[] = []
  for await (const c of gw.stream(chain, { messages: [], sessionId })) out.push(c)
  return out
}

describe('Gateway + telemetry', () => {
  it('records a successful request with tokens, cost, key and chat', async () => {
    const t = new Telemetry(':memory:')
    const { gw } = gatewayWith(t, () => OK)
    await drain(gw, 'chat-1')
    const s = t.summary('1h', 'chat-1')
    expect(s.totals).toMatchObject({ requests: 1, errors: 0, inputTokens: 1000, outputTokens: 500 })
    expect(s.totals.costUsd).toBeCloseTo(0.014, 6)
    expect(s.byKey[0]!.id).toBe('anthropic-1')
    expect(s.spend.sessionUsd).toBeCloseTo(0.014, 6)
  })

  it('a failing key is recorded as an error plus a key event, and the next key answers', async () => {
    const t = new Telemetry(':memory:')
    const { gw } = gatewayWith(t, (k) =>
      k === 'a' ? new ProviderError('auth', 'bad key', 401) : OK
    )
    await drain(gw)
    const s = t.summary('1h')
    expect(s.totals).toMatchObject({ requests: 2, errors: 1 })
    expect(s.keyEvents.map((e) => e.kind)).toEqual(['auth'])
    expect(s.keyEvents[0]!.keyId).toBe('anthropic-1')
  })

  it('does not count a request the user stopped', async () => {
    const t = new Telemetry(':memory:')
    const ac = new AbortController()
    const { gw } = gatewayWith(t, () => {
      ac.abort()
      return new ProviderError('network', 'Request cancelled')
    })
    await expect(
      (async () => {
        for await (const c of gw.stream(chain, { messages: [], signal: ac.signal })) void c
      })()
    ).rejects.toThrow()
    expect(t.summary('1h').totals.requests).toBe(0)
  })

  it('refuses the request at 100% of the day budget and never calls the provider', async () => {
    const t = new Telemetry(':memory:')
    t.record({ ...base, inputTokens: 0, outputTokens: 5000 })
    t.setBudget({ ...DEFAULT_BUDGET, enabled: true, block: true, dayUsd: 0.1 })
    let calls = 0
    const { gw } = gatewayWith(t, () => {
      calls++
      return OK
    })
    await expect(drain(gw)).rejects.toThrow(/Daily budget/)
    expect(calls).toBe(0)
  })

  it('shows a budget warning at 80%', async () => {
    const t = new Telemetry(':memory:')
    t.record({ ...base, inputTokens: 0, outputTokens: 4000 })
    t.setBudget({ ...DEFAULT_BUDGET, enabled: true, dayUsd: 0.1 })
    const { gw, events } = gatewayWith(t, () => OK)
    await drain(gw)
    expect(events.find((e) => e.type === 'budget_warning')).toMatchObject({
      message: expect.stringMatching(/80%/)
    })
  })

  it('skips a key whose own daily budget is used up, without marking it dead', async () => {
    const t = new Telemetry(':memory:')
    t.record({ ...base, keyId: 'anthropic-1', inputTokens: 0, outputTokens: 5000 })
    t.setBudget({ ...DEFAULT_BUDGET, enabled: true, block: true, keyUsd: { 'anthropic-1': 0.1 } })
    const seen: string[] = []
    const { gw } = gatewayWith(t, (k) => {
      seen.push(k)
      return OK
    })
    await drain(gw)
    expect(seen).toEqual(['b'])
    expect(gw.states()['anthropic-1']!.state).toBe('healthy')
  })

  it('records when a key is revived', async () => {
    const t = new Telemetry(':memory:')
    const { gw } = gatewayWith(t, (k) => (k === 'a' ? new ProviderError('auth', 'x', 401) : OK))
    await drain(gw)
    expect(gw.revive('anthropic-1')).toBe(true)
    expect(t.summary('1h').keyEvents[0]!.kind).toBe('revived')
  })
})

// --------------------------------------------------------------------------- OpenTelemetry

describe('OpenTelemetry export', () => {
  it('builds OTLP metrics with delta sums per provider and model', () => {
    const body = buildOtlp(
      [
        {
          provider: 'anthropic',
          model: 'm',
          requests: 2,
          errors: 1,
          inputTokens: 10,
          outputTokens: 5,
          costUsd: 0.5
        }
      ],
      1000,
      2000,
      '1.0.0'
    ) as {
      resourceMetrics: {
        scopeMetrics: {
          metrics: {
            name: string
            sum: { aggregationTemporality: number; dataPoints: Record<string, unknown>[] }
          }[]
        }[]
      }[]
    }
    const metrics = body.resourceMetrics[0]!.scopeMetrics[0]!.metrics
    expect(metrics.map((m) => m.name)).toEqual([
      'photon.requests',
      'photon.errors',
      'photon.tokens.input',
      'photon.tokens.output',
      'photon.cost.estimate'
    ])
    expect(metrics[0]!.sum.aggregationTemporality).toBe(1)
    expect(metrics[0]!.sum.dataPoints[0]).toMatchObject({
      asInt: '2',
      startTimeUnixNano: '1000000000'
    })
    expect(metrics[4]!.sum.dataPoints[0]).toMatchObject({ asDouble: 0.5 })
    expect(JSON.stringify(body)).not.toMatch(/prompt|content/)
  })

  it('sends only what is new, keeps it on failure and replays nothing when switched on', async () => {
    const t = new Telemetry(':memory:')
    t.record(base) // before the export is on: never sent
    const sent: string[] = []
    let ok = false
    const ex = new OtelExporter({
      telemetry: t,
      version: '1',
      fetcher: async (_u, init) => {
        sent.push(init.body)
        return { ok, status: ok ? 200 : 503 }
      }
    })
    const cfg = { enabled: true, endpoint: 'http://localhost:4318/v1/metrics', intervalSec: 60 }
    ex.apply(cfg)
    await ex.flush(cfg)
    expect(sent).toHaveLength(0)
    t.record(base)
    await ex.flush(cfg) // collector down
    expect(sent).toHaveLength(1)
    expect(ex.lastError).toMatch(/503/)
    ok = true
    await ex.flush(cfg) // the same row again, now accepted
    expect(sent).toHaveLength(2)
    await ex.flush(cfg) // nothing new
    expect(sent).toHaveLength(2)
    ex.stop()
  })
})
