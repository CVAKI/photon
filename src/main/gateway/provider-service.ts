import { randomBytes } from 'node:crypto'
import {
  PROVIDER_IDS,
  PROVIDER_LABELS,
  type KeyInfo,
  type ModelInfo,
  type ModelsReply,
  type ChainStep,
  type ProbeReply,
  type ProviderId,
  type ProviderResult,
  type Strategy,
  type SaveKeyInput
} from '@shared/providers'
import type { ChatMessage, ChatRequest, ProviderAdapter, StreamChunk, ToolDef } from './adapters'
import { ProviderError } from './errors'
import type { KeyStore } from './key-store'

export interface ProviderServiceDeps {
  store: KeyStore
  adapterFor: (id: ProviderId) => ProviderAdapter
  now?: () => number
  /** The gateway's stream (key rotation + fallback). Used by the tool-calling test so it exercises rotation too. */
  stream?: (chain: ChainStep[], req: Omit<ChatRequest, 'model'>) => AsyncIterable<StreamChunk>
}

/** What a person should read when a provider call fails. */
export function friendlyError(
  provider: ProviderId,
  e: unknown,
  action: 'save' | 'list'
): { error: string; kind?: ProviderError['kind'] } {
  const name = PROVIDER_LABELS[provider]
  if (e instanceof ProviderError) {
    const tail = action === 'save' ? ' Nothing was saved.' : ''
    switch (e.kind) {
      case 'auth':
        return {
          kind: e.kind,
          error: `${name} rejected this key (invalid, revoked or missing permission).${tail}`
        }
      case 'credit':
        return {
          kind: e.kind,
          error: `${name} says the account is out of credit: ${e.message}.${tail}`
        }
      case 'rate':
        return {
          kind: e.kind,
          error: `${name} is rate limiting requests. Try again in a moment.${tail}`
        }
      case 'network':
        return {
          kind: e.kind,
          error:
            provider === 'ollama'
              ? `Could not reach Ollama. Is it running? (start it with "ollama serve")`
              : `${e.message}. Check your internet connection.${tail}`
        }
      default:
        return { kind: e.kind, error: `${name} returned an error: ${e.message}.${tail}` }
    }
  }
  return { error: `Unexpected error: ${e instanceof Error ? e.message : String(e)}` }
}

export class ProviderService {
  private now: () => number

  constructor(private d: ProviderServiceDeps) {
    this.now = d.now ?? Date.now
  }

  /** Checks the key with the provider, and only then stores it (encrypted). */
  async saveKey(
    input: SaveKeyInput
  ): Promise<ProviderResult<{ keyId: string; models: ModelInfo[] }>> {
    const { store } = this.d
    if (!(await store.secrets.available())) {
      return {
        ok: false,
        error: 'Secure storage is not available on this PC, so keys cannot be saved safely.'
      }
    }
    const data = await store.load()
    const key = input.key.trim()
    for (const k of data.keys.filter((k) => k.provider === input.provider)) {
      if ((await this.decrypt(k.enc)) === key)
        return { ok: false, error: `This key is already saved as "${k.label}".` }
    }
    let models: ModelInfo[]
    try {
      models = await this.d.adapterFor(input.provider).listModels(key)
    } catch (e) {
      return { ok: false, ...friendlyError(input.provider, e, 'save') }
    }
    const keyId = 'key_' + randomBytes(6).toString('hex')
    data.keys.push({
      id: keyId,
      provider: input.provider,
      label: input.label.trim(),
      enc: await store.secrets.encrypt(key),
      last4: key.slice(-4),
      createdAt: this.now()
    })
    data.models[input.provider] = { fetchedAt: this.now(), models }
    await store.save()
    return { ok: true, keyId, models }
  }

  /** `health` = the gateway's view of each key (state, last error, tokens used). */
  async listKeys(
    health: Record<string, { state: string; lastError?: string; used: number }> = {}
  ): Promise<KeyInfo[]> {
    const data = await this.d.store.load()
    return data.keys.map((k) => {
      const h = health[k.id]
      return {
        keyId: k.id,
        provider: k.provider,
        label: k.label,
        masked: '••••' + k.last4,
        state: (h?.state as KeyInfo['state'] | undefined) ?? 'healthy',
        lastError: h?.lastError,
        usedTokens: h?.used ?? 0,
        budget: k.budget
      }
    })
  }

  async setBudget(keyId: string, budget: number | null): Promise<ProviderResult> {
    const data = await this.d.store.load()
    const k = data.keys.find((x) => x.id === keyId)
    if (!k) return { ok: false, error: 'That key no longer exists.' }
    if (budget) k.budget = budget
    else delete k.budget
    await this.d.store.save()
    return { ok: true }
  }

  /** Moves a key up or down among the keys of its provider (priority for failover). */
  async moveKey(keyId: string, dir: 'up' | 'down'): Promise<ProviderResult> {
    const data = await this.d.store.load()
    const k = data.keys.find((x) => x.id === keyId)
    if (!k) return { ok: false, error: 'That key no longer exists.' }
    const same = data.keys.filter((x) => x.provider === k.provider)
    const i = same.indexOf(k)
    const other = same[dir === 'up' ? i - 1 : i + 1]
    if (!other) return { ok: true }
    const a = data.keys.indexOf(k)
    const b = data.keys.indexOf(other)
    data.keys[a] = other
    data.keys[b] = k
    await this.d.store.save()
    return { ok: true }
  }

  async getStrategy(): Promise<Strategy> {
    return (await this.d.store.load()).strategy
  }

  async setStrategy(strategy: Strategy): Promise<void> {
    const data = await this.d.store.load()
    data.strategy = strategy
    await this.d.store.save()
  }

  /**
   * Who answers an agent request: the fallback chain when one is set, otherwise the provider
   * whose model was picked last (or the first provider that has a key and a default model).
   * Providers without a key are left out. Empty = the user has not chosen a model yet.
   */
  async resolveChain(): Promise<ChainStep[]> {
    const data = await this.d.store.load()
    const usable = (p: ProviderId): boolean =>
      p === 'ollama' || data.keys.some((k) => k.provider === p)
    const chain = data.chain.filter((s) => usable(s.provider))
    if (chain.length) return chain
    const order = [data.active, ...PROVIDER_IDS].filter((p): p is ProviderId => !!p)
    for (const p of order) {
      const model = data.defaults[p]
      if (model && usable(p)) return [{ provider: p, model }]
    }
    return []
  }

  async getChain(): Promise<ChainStep[]> {
    return [...(await this.d.store.load()).chain]
  }

  async setChain(chain: ChainStep[]): Promise<void> {
    const data = await this.d.store.load()
    data.chain = chain
    await this.d.store.save()
  }

  async deleteKey(keyId: string): Promise<ProviderResult> {
    const data = await this.d.store.load()
    const k = data.keys.find((x) => x.id === keyId)
    if (!k) return { ok: false, error: 'That key no longer exists.' }
    data.keys = data.keys.filter((x) => x.id !== keyId)
    if (!data.keys.some((x) => x.provider === k.provider)) {
      delete data.models[k.provider]
      delete data.defaults[k.provider]
    }
    await this.d.store.save()
    return { ok: true }
  }

  /** Models for a provider: the cached list, or a fresh one (first saved key). */
  async models(provider: ProviderId, refresh = false): Promise<ProviderResult<ModelsReply>> {
    const data = await this.d.store.load()
    const cached = data.models[provider]
    if (cached && !refresh)
      return { ok: true, models: cached.models, fetchedAt: cached.fetchedAt, fromCache: true }
    let key = ''
    if (provider !== 'ollama') {
      const k = data.keys.find((x) => x.provider === provider)
      if (!k) return { ok: false, error: `Add a ${PROVIDER_LABELS[provider]} API key first.` }
      key = await this.decrypt(k.enc)
    }
    try {
      const models = await this.d.adapterFor(provider).listModels(key)
      const fetchedAt = this.now()
      data.models[provider] = { fetchedAt, models }
      await this.d.store.save()
      return { ok: true, models, fetchedAt, fromCache: false }
    } catch (e) {
      return { ok: false, ...friendlyError(provider, e, 'list') }
    }
  }

  async getDefaults(): Promise<Partial<Record<ProviderId, string>>> {
    return { ...(await this.d.store.load()).defaults }
  }

  async setDefault(provider: ProviderId, model: string): Promise<void> {
    const data = await this.d.store.load()
    data.defaults[provider] = model
    data.active = provider
    await this.d.store.save()
  }

  /**
   * Live tool-call round trip, for the "Test tool calling" button: the model is asked a weather question
   * with a fake get_weather tool; we answer the call and check that it then uses the result.
   */
  async probe(provider: ProviderId, model: string): Promise<ProviderResult<ProbeReply>> {
    const started = this.now()
    const data = await this.d.store.load()
    let key = ''
    if (provider !== 'ollama') {
      const k = data.keys.find((x) => x.provider === provider)
      if (!k) return { ok: false, error: `Add a ${PROVIDER_LABELS[provider]} API key first.` }
      key = await this.decrypt(k.enc)
    }
    const adapter = this.d.adapterFor(provider)
    const tool: ToolDef = {
      name: 'get_weather',
      description: 'Get the current weather for a city.',
      parameters: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] }
    }
    const signal = AbortSignal.timeout(60_000)
    type ToolCallChunk = Extract<StreamChunk, { type: 'tool_call' }>
    const take = async (
      messages: ChatMessage[]
    ): Promise<{ text: string; calls: ToolCallChunk[]; tokens: number }> => {
      let text = ''
      let tokens = 0
      const calls: ToolCallChunk[] = []
      const source = this.d.stream
        ? this.d.stream([{ provider, model }], { messages, tools: [tool], maxTokens: 1024, signal })
        : adapter.stream({ model, messages, tools: [tool], maxTokens: 1024, signal }, key)
      for await (const c of source) {
        if (c.type === 'text') text += c.text
        else if (c.type === 'tool_call') calls.push(c)
        else if (c.type === 'usage') tokens += c.inputTokens + c.outputTokens
      }
      return { text, calls, tokens }
    }
    const done = (passed: boolean, lines: string[]): ProviderResult<ProbeReply> => ({
      ok: true,
      passed,
      report: lines.join('\n'),
      ms: this.now() - started
    })
    try {
      const history: ChatMessage[] = [
        {
          role: 'system',
          content:
            'You are a test assistant. When asked about the weather, you must call the get_weather tool.'
        },
        {
          role: 'user',
          content: 'What is the weather in Paris right now? Use the get_weather tool.'
        }
      ]
      const first = await take(history)
      const call = first.calls[0]
      if (!call) {
        const said = first.text.trim()
        return done(false, [
          'The model did not call the tool; it answered in text instead.',
          ...(said ? [`It said: ${said.slice(0, 200)}`] : []),
          'This model may not support tool calling. Pick another model for the agent.'
        ])
      }
      const lines = [`1. The model called ${call.name} with ${JSON.stringify(call.args)}`]
      history.push(
        {
          role: 'assistant',
          content: first.text,
          toolCalls: [{ id: call.id, name: call.name, args: call.args }]
        },
        {
          role: 'tool',
          toolCallId: call.id,
          content: JSON.stringify({ city: 'Paris', temp_c: 18, sky: 'cloudy' })
        }
      )
      const second = await take(history)
      if (!second.text.trim())
        return done(false, [...lines, '2. After receiving the tool result the model said nothing.'])
      lines.push(`2. After the tool result it answered: ${second.text.trim().slice(0, 200)}`)
      lines.push(`Tokens used: ${first.tokens + second.tokens || 'not reported'}`)
      return done(call.name === 'get_weather', lines)
    } catch (e) {
      return { ok: false, ...friendlyError(provider, e, 'list') }
    }
  }

  /** For the gateway (WO-006): decrypted keys of a provider, in saved order. */
  async keysFor(
    provider: ProviderId
  ): Promise<{ id: string; label: string; key: string; budget?: number }[]> {
    const data = await this.d.store.load()
    const mine = data.keys
      .filter((k) => k.provider === provider)
      .map(async (k) => ({
        id: k.id,
        label: k.label,
        key: await this.decrypt(k.enc),
        budget: k.budget
      }))
    return Promise.all(mine)
  }

  private decrypt(enc: string): Promise<string> {
    return this.d.store.secrets.decrypt(enc)
  }
}
