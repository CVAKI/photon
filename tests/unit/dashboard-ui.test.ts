import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Telemetry } from '../../src/main/telemetry/metrics'
import { Breakdown, Meter, Timeline } from '../../src/renderer/panels/Dashboard'

const base = {
  keyId: 'k1',
  provider: 'anthropic',
  model: 'claude-opus-5-5',
  inputTokens: 1200,
  outputTokens: 300,
  latencyMs: 900,
  ok: true
}

describe('Dashboard pieces', () => {
  it('draw real data without crashing', () => {
    const t = new Telemetry(':memory:')
    for (let i = 0; i < 5; i++) t.record(base)
    t.record({ ...base, ok: false })
    const s = t.summary('24h')
    const chart = renderToStaticMarkup(createElement(Timeline, { s }))
    expect(chart).toContain('<svg')
    expect(chart).toContain('6 requests, 1 failed')
    const table = renderToStaticMarkup(
      createElement(Breakdown, {
        title: 'By model',
        rows: s.byModel,
        name: (r) => r.id,
        empty: 'none'
      })
    )
    expect(table).toContain('claude-opus-5-5')
    expect(table).toContain('1 (17%)')
  })

  it('shows the empty text, and a meter in the right colour', () => {
    expect(
      renderToStaticMarkup(
        createElement(Breakdown, {
          title: 'x',
          rows: [],
          name: (r) => r.id,
          empty: 'No requests yet.'
        })
      )
    ).toContain('No requests yet.')
    expect(
      renderToStaticMarkup(createElement(Meter, { label: 'Today', used: 0.09, cap: 0.1 }))
    ).toContain('class="warn"')
    expect(
      renderToStaticMarkup(createElement(Meter, { label: 'Today', used: 0.2, cap: 0.1 }))
    ).toContain('class="over"')
    expect(
      renderToStaticMarkup(createElement(Meter, { label: 'Today', used: 0.2, cap: null }))
    ).toBe('')
  })
})
