import { describe, expect, it, vi } from 'vitest'
import type { ProviderAdapter } from '../../src/main/gateway/adapters'
import { ProviderError } from '../../src/main/gateway/errors'
import { KeyStore, type DocStore, type Secrets } from '../../src/main/gateway/key-store'
import { ProviderService } from '../../src/main/gateway/provider-service'
import type { ModelInfo, ProviderId } from '../../src/shared/providers'

class MemFile implements DocStore {
  text: string | null = null
  writes = 0
  async read() {
    return this.text
  }
  async write(d: string) {
    this.text = d
    this.writes++
  }
}
// "encryption" you can recognise in the file: reversed + prefix
const fakeSecrets = (available = true): Secrets => ({
  available: async () => available,
  encrypt: async (p) => 'enc:' + [...p].reverse().join(''),
  decrypt: async (e) => [...e.slice(4)].reverse().join('')
})

const MODELS: ModelInfo[] = [{ id: 'm1', tools: true }, { id: 'm2' }]

function setup(
  opts: { list?: (key: string) => Promise<ModelInfo[]>; secrets?: Secrets; file?: MemFile } = {}
) {
  const file = opts.file ?? new MemFile()
  const list = vi.fn(opts.list ?? (async () => MODELS))
  const adapter = { listModels: (key: string) => list(key) } as unknown as ProviderAdapter
  const store = new KeyStore(file, opts.secrets ?? fakeSecrets())
  const svc = new ProviderService({ store, adapterFor: () => adapter, now: () => 1000 })
  return { file, list, svc }
}

describe('ProviderService', () => {
  it('saves a key the provider accepts: encrypted on disk, masked in the list, models cached', async () => {
    const { svc, file, list } = setup()
    const r = await svc.saveKey({ provider: 'openai', label: 'Work', key: 'sk-secret-abcdef1234' })
    expect(r).toMatchObject({ ok: true, models: MODELS })
    expect(list).toHaveBeenCalledWith('sk-secret-abcdef1234')
    expect(file.text).not.toContain('sk-secret-abcdef1234')
    expect(file.text).toContain('enc:')
    const keys = await svc.listKeys()
    expect(keys).toHaveLength(1)
    expect(keys[0]).toMatchObject({
      provider: 'openai',
      label: 'Work',
      masked: '••••1234',
      state: 'healthy'
    })
    expect(JSON.stringify(keys)).not.toContain('secret')
  })

  it('does NOT save a key the provider rejects, and says why', async () => {
    const { svc, file } = setup({
      list: async () => Promise.reject(new ProviderError('auth', 'Invalid API key', 401))
    })
    const r = await svc.saveKey({ provider: 'anthropic', label: 'x', key: 'bad-key-12345678' })
    expect(r).toMatchObject({ ok: false, kind: 'auth' })
    expect((r as { error: string }).error).toMatch(/rejected this key/)
    expect((r as { error: string }).error).toMatch(/Nothing was saved/)
    expect(await svc.listKeys()).toEqual([])
    expect(file.writes).toBe(0)
  })

  it('explains network failures without saving', async () => {
    const { svc } = setup({
      list: async () =>
        Promise.reject(new ProviderError('network', 'Could not reach the provider: ENOTFOUND'))
    })
    const r = await svc.saveKey({ provider: 'groq', label: 'x', key: 'gsk_abcdefgh1234' })
    expect(r).toMatchObject({ ok: false, kind: 'network' })
    expect((r as { error: string }).error).toMatch(/internet connection/)
    expect(await svc.listKeys()).toEqual([])
  })

  it('refuses to save when secure storage is unavailable', async () => {
    const { svc, list } = setup({ secrets: fakeSecrets(false) })
    const r = await svc.saveKey({ provider: 'openai', label: 'x', key: 'sk-abcdefgh1234' })
    expect(r).toMatchObject({ ok: false })
    expect((r as { error: string }).error).toMatch(/Secure storage/)
    expect(list).not.toHaveBeenCalled()
  })

  it('rejects the same key twice', async () => {
    const { svc } = setup()
    await svc.saveKey({ provider: 'openai', label: 'First', key: 'sk-same-key-123456' })
    const r = await svc.saveKey({ provider: 'openai', label: 'Second', key: 'sk-same-key-123456' })
    expect(r).toMatchObject({ ok: false })
    expect((r as { error: string }).error).toContain('"First"')
    expect(await svc.listKeys()).toHaveLength(1)
  })

  it('serves cached models until asked to refresh', async () => {
    const { svc, list } = setup()
    await svc.saveKey({ provider: 'openai', label: 'a', key: 'sk-abcdefgh1234' })
    expect(list).toHaveBeenCalledTimes(1)
    const cached = await svc.models('openai')
    expect(cached).toMatchObject({ ok: true, fromCache: true, models: MODELS, fetchedAt: 1000 })
    expect(list).toHaveBeenCalledTimes(1)
    const fresh = await svc.models('openai', true)
    expect(fresh).toMatchObject({ ok: true, fromCache: false })
    expect(list).toHaveBeenCalledTimes(2)
    expect(list).toHaveBeenLastCalledWith('sk-abcdefgh1234')
  })

  it('asks for a key when there is none, but lists Ollama without one', async () => {
    const { svc, list } = setup()
    const r = await svc.models('openai')
    expect(r).toMatchObject({ ok: false })
    expect((r as { error: string }).error).toMatch(/API key first/)
    expect(await svc.models('ollama')).toMatchObject({ ok: true, models: MODELS })
    expect(list).toHaveBeenCalledWith('')
  })

  it('a failed refresh reports the error and keeps the old list', async () => {
    let fail = false
    const { svc } = setup({
      list: async () => (fail ? Promise.reject(new ProviderError('server', 'boom', 500)) : MODELS)
    })
    await svc.saveKey({ provider: 'venice', label: 'a', key: 'venice-key-12345' })
    fail = true
    expect(await svc.models('venice', true)).toMatchObject({ ok: false, kind: 'server' })
    expect(await svc.models('venice')).toMatchObject({ ok: true, fromCache: true })
  })

  it("deleting the last key clears that provider's cache and default", async () => {
    const { svc } = setup()
    const a = await svc.saveKey({ provider: 'openai', label: 'a', key: 'sk-aaaaaaaa1111' })
    const b = await svc.saveKey({ provider: 'openai', label: 'b', key: 'sk-bbbbbbbb2222' })
    if (!a.ok || !b.ok) throw new Error('save failed')
    await svc.setDefault('openai', 'm1')
    await svc.deleteKey(a.keyId)
    expect(await svc.getDefaults()).toEqual({ openai: 'm1' })
    expect(await svc.models('openai')).toMatchObject({ ok: true })
    await svc.deleteKey(b.keyId)
    expect(await svc.getDefaults()).toEqual({})
    expect(await svc.models('openai')).toMatchObject({ ok: false })
    expect(await svc.deleteKey('nope')).toMatchObject({ ok: false })
  })

  it('remembers keys, models and defaults after a restart', async () => {
    const file = new MemFile()
    const first = setup({ file })
    await first.svc.saveKey({ provider: 'groq', label: 'g', key: 'gsk_persist_5678' })
    await first.svc.setDefault('groq', 'm2')

    const second = setup({ file })
    expect((await second.svc.listKeys())[0]).toMatchObject({ provider: 'groq', masked: '••••5678' })
    expect(await second.svc.getDefaults()).toEqual({ groq: 'm2' })
    expect(await second.svc.models('groq')).toMatchObject({ ok: true, fromCache: true })
    expect(await second.svc.keysFor('groq' as ProviderId)).toEqual([
      expect.objectContaining({ label: 'g', key: 'gsk_persist_5678' })
    ])
  })

  it('survives a corrupt file by starting empty', async () => {
    const file = new MemFile()
    file.text = '{not json'
    const { svc } = setup({ file })
    expect(await svc.listKeys()).toEqual([])
    expect((await svc.saveKey({ provider: 'openai', label: 'a', key: 'sk-abcdefgh1234' })).ok).toBe(
      true
    )
  })
})

describe('ProviderService.probe (tool-call round trip)', () => {
  const make = (stream: ProviderAdapter['stream']) => {
    const file = new MemFile()
    const adapter = { listModels: async () => MODELS, stream } as unknown as ProviderAdapter
    const svc = new ProviderService({
      store: new KeyStore(file, fakeSecrets()),
      adapterFor: () => adapter,
      now: () => 1000
    })
    return svc
  }
  it('passes when the model calls the tool and then uses the result', async () => {
    const seen: unknown[] = []
    let round = 0
    const svc = make(async function* (req: { messages: unknown[] }) {
      seen.push(JSON.parse(JSON.stringify(req.messages)))
      if (round++ === 0) {
        yield { type: 'tool_call', id: 'c1', name: 'get_weather', args: { city: 'Paris' } }
        yield { type: 'usage', inputTokens: 40, outputTokens: 10 }
      } else {
        yield { type: 'text', text: 'It is 18C and cloudy in Paris.' }
        yield { type: 'usage', inputTokens: 60, outputTokens: 12 }
      }
      yield { type: 'end' }
    } as unknown as ProviderAdapter['stream'])
    await svc.saveKey({ provider: 'openai', label: 'a', key: 'sk-abcdefgh1234' })
    const r = await svc.probe('openai', 'gpt-x')
    expect(r).toMatchObject({ ok: true, passed: true })
    expect((r as { report: string }).report).toContain('get_weather')
    expect((r as { report: string }).report).toContain('18C and cloudy')
    expect((r as { report: string }).report).toContain('Tokens used: 122')
    // the second request carried the assistant tool call and the tool result back
    const second = seen[1] as { role: string; toolCallId?: string; toolCalls?: unknown[] }[]
    expect(second.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'tool'])
    expect(second[2]!.toolCalls).toEqual([
      { id: 'c1', name: 'get_weather', args: { city: 'Paris' } }
    ])
    expect(second[3]!.toolCallId).toBe('c1')
  })

  it('fails with an explanation when the model never calls the tool', async () => {
    const svc = make(async function* () {
      yield { type: 'text', text: 'It is probably sunny.' }
      yield { type: 'end' }
    } as unknown as ProviderAdapter['stream'])
    await svc.saveKey({ provider: 'groq', label: 'a', key: 'gsk_abcdefgh1234' })
    const r = await svc.probe('groq', 'tiny-model')
    expect(r).toMatchObject({ ok: true, passed: false })
    expect((r as { report: string }).report).toMatch(/may not support tool calling/)
  })

  it('reports provider errors in plain words, and needs a key first', async () => {
    const svc = make(async function* () {
      throw new ProviderError('credit', 'Insufficient credits', 402)
      yield { type: 'end' }
    } as unknown as ProviderAdapter['stream'])
    expect(await svc.probe('openrouter', 'x')).toMatchObject({ ok: false })
    await svc.saveKey({ provider: 'openrouter', label: 'a', key: 'sk-or-abcdefgh1234' })
    const r = await svc.probe('openrouter', 'x')
    expect(r).toMatchObject({ ok: false, kind: 'credit' })
    expect((r as { error: string }).error).toMatch(/out of credit/)
  })
})

describe('ProviderService key settings (WO-006)', () => {
  async function three() {
    const t = setup()
    const ids: string[] = []
    for (const k of ['sk-aaaaaaaa1111', 'sk-bbbbbbbb2222', 'sk-cccccccc3333']) {
      const r = await t.svc.saveKey({ provider: 'openrouter', label: k.slice(3, 4), key: k })
      if (r.ok) ids.push(r.keyId)
    }
    return { ...t, ids }
  }

  it('moves a key up and down among its provider keys, and ignores the ends', async () => {
    const { svc, ids } = await three()
    await svc.moveKey(ids[2]!, 'up')
    expect((await svc.listKeys()).map((k) => k.label)).toEqual(['a', 'c', 'b'])
    await svc.moveKey(ids[0]!, 'up') // already first
    await svc.moveKey(ids[0]!, 'down')
    expect((await svc.listKeys()).map((k) => k.label)).toEqual(['c', 'a', 'b'])
    expect((await svc.keysFor('openrouter')).map((k) => k.label)).toEqual(['c', 'a', 'b'])
  })

  it('stores a budget, shows it in the list, and clears it with null', async () => {
    const { svc, ids } = await three()
    await svc.setBudget(ids[0]!, 5000)
    expect((await svc.listKeys())[0]).toMatchObject({ budget: 5000 })
    expect((await svc.keysFor('openrouter'))[0]).toMatchObject({ budget: 5000 })
    await svc.setBudget(ids[0]!, null)
    expect((await svc.listKeys())[0]!.budget).toBeUndefined()
    expect(await svc.setBudget('nope', 1)).toMatchObject({ ok: false })
  })

  it('saves the key-choice strategy and the fallback chain', async () => {
    const { svc, file } = await three()
    expect(await svc.getStrategy()).toBe('failover')
    await svc.setStrategy('round-robin')
    await svc.setChain([{ provider: 'groq', model: 'x' }])
    expect(JSON.parse(file.text!)).toMatchObject({
      strategy: 'round-robin',
      chain: [{ provider: 'groq', model: 'x' }]
    })
  })

  it('a key from the gateway pool with a budget is exhausted when used up', async () => {
    const { Gateway } = await import('../../src/main/gateway/gateway')
    const { svc, ids } = await three()
    await svc.setBudget(ids[0]!, 10)
    const gw = new Gateway({
      keysFor: (p) => svc.keysFor(p),
      strategy: () => svc.getStrategy(),
      adapterFor: () =>
        ({
          stream: async function* () {
            yield { type: 'usage', inputTokens: 8, outputTokens: 4 }
            yield { type: 'end' }
          }
        }) as unknown as ProviderAdapter
    })
    for await (const c of gw.stream([{ provider: 'openrouter', model: 'm' }], { messages: [] }))
      void c
    expect(gw.states()[ids[0]!]).toMatchObject({ state: 'exhausted', used: 12 })
    // the next request uses key 2
    for await (const c of gw.stream([{ provider: 'openrouter', model: 'm' }], { messages: [] }))
      void c
    expect(gw.states()[ids[1]!]!.used).toBe(12)
  })
})

describe('ProviderService.resolveChain (WO-007)', () => {
  it('is empty until a model is chosen', async () => {
    const { svc } = setup()
    expect(await svc.resolveChain()).toEqual([])
    await svc.saveKey({ provider: 'groq', label: 'g', key: 'gsk_aaaaaaaa1111' })
    expect(await svc.resolveChain()).toEqual([])
  })

  it('uses the provider whose default was picked last; drops providers without a key', async () => {
    const { svc } = setup()
    await svc.saveKey({ provider: 'groq', label: 'g', key: 'gsk_aaaaaaaa1111' })
    await svc.saveKey({ provider: 'openai', label: 'o', key: 'sk-bbbbbbbb2222' })
    await svc.setDefault('groq', 'llama')
    await svc.setDefault('openai', 'gpt')
    expect(await svc.resolveChain()).toEqual([{ provider: 'openai', model: 'gpt' }])
    await svc.setChain([
      { provider: 'anthropic', model: 'claude' }, // no key: skipped
      { provider: 'groq', model: 'llama' }
    ])
    expect(await svc.resolveChain()).toEqual([{ provider: 'groq', model: 'llama' }])
  })
})
