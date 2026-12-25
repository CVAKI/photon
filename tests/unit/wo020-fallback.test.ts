import { describe, expect, it } from 'vitest'
import { ProviderError } from '../../src/main/gateway/errors'
import { Gateway } from '../../src/main/gateway/gateway'
import type { ProviderAdapter } from '../../src/main/gateway/adapters'
import { costOf, DEFAULT_PRICES } from '../../src/main/telemetry/prices'

const keys = [1, 2, 3, 4, 5, 6].map((n) => ({ id: `k${n}`, label: `Key ${n}`, key: 'x' }))
const chain = [
  { provider: 'openrouter' as const, model: 'busy' },
  { provider: 'openrouter' as const, model: 'good' }
]

function setup(status: 'rate' | 'client') {
  const asked: string[] = []
  const adapter = {
    async *stream(req: { model: string }) {
      asked.push(req.model)
      if (req.model === 'busy') throw new ProviderError(status, 'no')
      yield { type: 'end' as const }
    }
  } as unknown as ProviderAdapter
  const gateway = new Gateway({ keysFor: async () => keys, adapterFor: () => adapter })
  const run = async (): Promise<void> => {
    for await (const c of gateway.stream(chain, { messages: [], role: 'coder' })) void c
  }
  return { asked, run }
}

describe('WO-020 failing role model', () => {
  it('falls back after 3 keys, then skips it, and the keys still serve the fallback', async () => {
    const { asked, run } = setup('rate')
    await run()
    expect(asked).toEqual(['busy', 'busy', 'busy', 'good'])
    await run()
    expect(asked.slice(4)).toEqual(['good'])
  })

  it('falls back when the model rejects the request', async () => {
    const { asked, run } = setup('client')
    await run()
    expect(asked).toEqual(['busy', 'good'])
  })

  it('prices OpenRouter names written with dots', () => {
    expect(
      costOf(DEFAULT_PRICES, 'openrouter', 'anthropic/claude-opus-5.6', 1_000_000, 0)
    ).toBeCloseTo(4)
  })
})
