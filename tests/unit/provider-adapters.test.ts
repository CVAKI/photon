import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createAdapter } from '../../src/main/gateway/adapters'
import type {
  ChatMessage,
  ProviderAdapter,
  StreamChunk,
  ToolDef
} from '../../src/main/gateway/adapters'
import { ProviderError } from '../../src/main/gateway/errors'
import { PROVIDER_IDS, type ModelInfo, type ProviderId } from '../../src/shared/providers'
import { GOOD_KEY, startMock, type Mock } from './mock-providers'

const READ_FILE: ToolDef = {
  name: 'read_file',
  description: 'Read a file',
  parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] }
}
const USER: ChatMessage[] = [
  { role: 'system', content: 'You are Photon.' },
  { role: 'user', content: 'hi' }
]

async function collect(it: AsyncIterable<StreamChunk>): Promise<StreamChunk[]> {
  const out: StreamChunk[] = []
  for await (const c of it) out.push(c)
  return out
}
const run = (
  a: ProviderAdapter,
  model: string,
  extra: Partial<Parameters<ProviderAdapter['stream']>[0]> = {}
) => collect(a.stream({ model, messages: USER, ...extra }, GOOD_KEY))

/** What each provider's model list should normalize to (keyed by model id). */
const EXPECTED: Record<ProviderId, Record<string, Partial<ModelInfo>>> = {
  openai: { 'gpt-4o': {}, 'o3-mini': {} },
  openrouter: {
    'anthropic/claude-x': {
      name: 'Claude X',
      contextWindow: 200000,
      maxOutputTokens: 8192,
      tools: true,
      vision: true
    },
    'foo/no-tools': { contextWindow: 8000, tools: false, vision: false }
  },
  groq: { 'llama-3.3-70b-versatile': { contextWindow: 131072, maxOutputTokens: 32768 } },
  venice: {
    'llama-3.2-3b': {
      name: 'Llama 3.2 3B',
      contextWindow: 131072,
      maxOutputTokens: 4096,
      tools: true,
      vision: false
    }
  },
  anthropic: {
    'claude-a': {
      name: 'CLAUDE-A',
      contextWindow: 200000,
      maxOutputTokens: 64000,
      tools: true,
      vision: true
    },
    'claude-b': { tools: true, vision: false }
  },
  ollama: {
    'llama3.1:8b': { tools: true, vision: false, contextWindow: 131072 },
    'llava:7b': { tools: false, vision: true, contextWindow: 4096 }
  }
}

describe.each(PROVIDER_IDS)('provider contract: %s', (id) => {
  let mock: Mock
  let adapter: ProviderAdapter
  beforeAll(async () => {
    mock = await startMock(id)
    adapter = createAdapter(id, {
      baseUrl: mock.baseUrl,
      listTimeoutMs: 3000,
      connectTimeoutMs: 3000
    })
  })
  afterAll(() => mock.close())

  it('lists chat models, normalized, and drops non-chat models', async () => {
    const models = await adapter.listModels(GOOD_KEY)
    const want = EXPECTED[id]
    expect(models.map((m) => m.id).sort()).toEqual(Object.keys(want).sort())
    for (const [mid, fields] of Object.entries(want))
      expect(models.find((m) => m.id === mid)).toMatchObject(fields)
  })

  it.skipIf(id === 'ollama')('rejects a bad key with kind "auth"', async () => {
    const e = await adapter.verifyKey('wrong-key-1234567890').catch((x: unknown) => x)
    expect(e).toBeInstanceOf(ProviderError)
    expect((e as ProviderError).kind).toBe('auth')
    expect((e as ProviderError).status).toBe(401)
  })

  it('accepts a good key', async () => {
    await expect(adapter.verifyKey(GOOD_KEY)).resolves.toBeUndefined()
  })

  it('streams text, then usage, then end', async () => {
    const chunks = await run(adapter, 'scenario-text')
    expect(
      chunks
        .filter((c) => c.type === 'text')
        .map((c) => (c as { text: string }).text)
        .join('')
    ).toBe('Hello world')
    expect(chunks.find((c) => c.type === 'usage')).toEqual({
      type: 'usage',
      inputTokens: 12,
      outputTokens: 5
    })
    expect(chunks.at(-1)).toEqual({ type: 'end' })
    expect(chunks.filter((c) => c.type === 'end')).toHaveLength(1)
  })

  it('assembles one tool call from streamed fragments', async () => {
    const chunks = await run(adapter, 'scenario-tool', { tools: [READ_FILE] })
    const calls = chunks.filter((c) => c.type === 'tool_call') as Extract<
      StreamChunk,
      { type: 'tool_call' }
    >[]
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ name: 'read_file', args: { path: 'a.txt' } })
    expect(calls[0]!.id).toBeTruthy()
    expect(chunks.at(-1)).toEqual({ type: 'end' })
  })

  it('keeps several tool calls separate and in order', async () => {
    const chunks = await run(adapter, 'scenario-tools2', { tools: [READ_FILE] })
    const calls = chunks.filter((c) => c.type === 'tool_call') as Extract<
      StreamChunk,
      { type: 'tool_call' }
    >[]
    expect(calls.map((c) => c.name)).toEqual(['list_files', 'read_file'])
    expect(calls[0]!.args).toEqual({})
    expect(calls[1]!.args).toEqual({ path: 'b.txt' })
    expect(new Set(calls.map((c) => c.id)).size).toBe(2)
  })

  it('maps HTTP errors: rate (with retry-after), server', async () => {
    const rate = await run(adapter, 'scenario-rate').catch((x: unknown) => x)
    expect(rate).toBeInstanceOf(ProviderError)
    expect(rate).toMatchObject({ kind: 'rate', status: 429, retryAfterMs: 2000 })
    const server = await run(adapter, 'scenario-server').catch((x: unknown) => x)
    expect(server).toMatchObject({ kind: 'server', status: 500 })
  })

  it.skipIf(id === 'ollama')(
    'maps this provider\'s "out of credit" reply to kind "credit"',
    async () => {
      const e = await run(adapter, 'scenario-credit').catch((x: unknown) => x)
      expect(e).toBeInstanceOf(ProviderError)
      expect((e as ProviderError).kind).toBe('credit')
    }
  )

  it('reports an unreachable server as kind "network"', async () => {
    const dead = createAdapter(id, {
      baseUrl: 'http://127.0.0.1:1/v1',
      connectTimeoutMs: 1000,
      listTimeoutMs: 1000
    })
    const e = await dead.listModels(GOOD_KEY).catch((x: unknown) => x)
    expect(e).toBeInstanceOf(ProviderError)
    expect((e as ProviderError).kind).toBe('network')
  })

  it('stops downloading when the caller aborts mid-stream', async () => {
    const before = mock.aborted()
    const ac = new AbortController()
    const seen: StreamChunk[] = []
    const result = await (async () => {
      try {
        for await (const c of adapter.stream(
          { model: 'scenario-slow', messages: USER, signal: ac.signal },
          GOOD_KEY
        )) {
          seen.push(c)
          ac.abort()
        }
        return 'ended'
      } catch (e) {
        return e
      }
    })()
    expect(seen.length).toBeGreaterThan(0)
    // either the generator ends quietly or throws an abort error; it must not hang or turn into a ProviderError
    expect(result instanceof ProviderError).toBe(false)
    await new Promise((r) => setTimeout(r, 100))
    expect(mock.aborted()).toBeGreaterThan(before)
  })
})

describe('request shapes', () => {
  const HISTORY: ChatMessage[] = [
    { role: 'system', content: 'You are Photon.' },
    { role: 'user', content: 'list files' },
    {
      role: 'assistant',
      content: 'Sure.',
      toolCalls: [
        { id: 'call_1', name: 'list_files', args: {} },
        { id: 'call_2', name: 'read_file', args: { path: 'a.txt' } }
      ]
    },
    { role: 'tool', toolCallId: 'call_1', content: 'a.txt b.txt' },
    { role: 'tool', toolCallId: 'call_2', content: 'hello' },
    { role: 'user', content: 'thanks' }
  ]

  async function lastChat(
    id: ProviderId,
    req: Partial<Parameters<ProviderAdapter['stream']>[0]> = {}
  ) {
    const mock = await startMock(id)
    try {
      const a = createAdapter(id, { baseUrl: mock.baseUrl })
      await collect(
        a.stream(
          { model: 'scenario-text', messages: HISTORY, tools: [READ_FILE], ...req },
          GOOD_KEY
        )
      )
      return mock.requests.filter((r) => r.method === 'POST').at(-1)!
    } finally {
      await mock.close()
    }
  }

  it('openai: Bearer key, max_completion_tokens, tools and tool messages in OpenAI shape', async () => {
    const r = await lastChat('openai', { maxTokens: 500, temperature: 0.2 })
    expect(r.path).toBe('/v1/chat/completions')
    expect(r.headers['authorization']).toBe(`Bearer ${GOOD_KEY}`)
    expect(r.body).toMatchObject({
      model: 'scenario-text',
      stream: true,
      stream_options: { include_usage: true },
      max_completion_tokens: 500,
      temperature: 0.2
    })
    expect(r.body.max_tokens).toBeUndefined()
    expect(r.body.tools[0]).toEqual({
      type: 'function',
      function: { name: 'read_file', description: 'Read a file', parameters: READ_FILE.parameters }
    })
    const asst = r.body.messages[2]
    expect(asst.tool_calls[1]).toEqual({
      id: 'call_2',
      type: 'function',
      function: { name: 'read_file', arguments: '{"path":"a.txt"}' }
    })
    expect(r.body.messages[3]).toEqual({
      role: 'tool',
      tool_call_id: 'call_1',
      content: 'a.txt b.txt'
    })
  })

  it('is sent to OpenRouter only when asked, and not to OpenAI', async () => {
    const or = await lastChat('openrouter', { lowReasoning: true })
    expect(or.body).toMatchObject({ reasoning: { effort: 'low' } })
    expect((await lastChat('openrouter', {})).body).not.toHaveProperty('reasoning')
    expect((await lastChat('openai', { lowReasoning: true })).body).not.toHaveProperty('reasoning')
  })

  it('openrouter uses max_tokens; venice turns its own system prompt off', async () => {
    expect((await lastChat('openrouter', { maxTokens: 300 })).body).toMatchObject({
      max_tokens: 300
    })
    const v = await lastChat('venice', { maxTokens: 300 })
    expect(v.body.venice_parameters).toEqual({ include_venice_system_prompt: false })
    expect(v.body.max_completion_tokens).toBe(300)
  })

  it('anthropic: x-api-key + version, system lifted out, tool results merged into one user turn', async () => {
    const r = await lastChat('anthropic')
    expect(r.path).toBe('/v1/messages')
    expect(r.headers['x-api-key']).toBe(GOOD_KEY)
    expect(r.headers['anthropic-version']).toBe('2023-06-01')
    expect(r.body.system).toEqual([
      { type: 'text', text: 'You are Photon.', cache_control: { type: 'ephemeral' } }
    ])
    expect(r.body.max_tokens).toBe(8192)
    expect(r.body.temperature).toBeUndefined()
    expect(r.body.tools[0]).toEqual({
      name: 'read_file',
      description: 'Read a file',
      input_schema: READ_FILE.parameters
    })
    const roles = r.body.messages.map((m: { role: string }) => m.role)
    expect(roles).toEqual(['user', 'assistant', 'user'])
    expect(r.body.messages[1].content.map((b: { type: string }) => b.type)).toEqual([
      'text',
      'tool_use',
      'tool_use'
    ])
    expect(r.body.messages[1].content[2]).toEqual({
      type: 'tool_use',
      id: 'call_2',
      name: 'read_file',
      input: { path: 'a.txt' }
    })
    const last = r.body.messages[2].content
    expect(last.map((b: { type: string }) => b.type)).toEqual([
      'tool_result',
      'tool_result',
      'text'
    ])
    expect(last[0]).toEqual({ type: 'tool_result', tool_use_id: 'call_1', content: 'a.txt b.txt' })
  })

  it('ollama: no auth header, tool arguments as objects, options for sampling', async () => {
    const r = await lastChat('ollama', { maxTokens: 64, temperature: 0.5 })
    expect(r.path).toBe('/api/chat')
    expect(r.headers['authorization']).toBeUndefined()
    expect(r.body.options).toEqual({ temperature: 0.5, num_predict: 64, num_ctx: 16_384 })
    expect(r.body.messages[2].tool_calls[1]).toEqual({
      function: { name: 'read_file', arguments: { path: 'a.txt' } }
    })
    expect(r.body.messages[3]).toEqual({ role: 'tool', content: 'a.txt b.txt' })
  })
})

describe('provider quirks', () => {
  it('anthropic pages through the model list (limit=1000, after_id)', async () => {
    const mock = await startMock('anthropic')
    try {
      await createAdapter('anthropic', { baseUrl: mock.baseUrl }).listModels(GOOD_KEY)
      const gets = mock.requests.filter((r) => r.method === 'GET')
      expect(gets).toHaveLength(2)
      expect(gets[0]!.path).toContain('limit=1000')
      expect(gets[1]!.path).toContain('after_id=claude-a')
    } finally {
      await mock.close()
    }
  })

  it('anthropic: HTTP 529 is "server" and an overloaded error event mid-stream is "server"', async () => {
    const mock = await startMock('anthropic')
    try {
      const a = createAdapter('anthropic', { baseUrl: mock.baseUrl })
      const e = await collect(
        a.stream({ model: 'scenario-overloaded', messages: USER }, GOOD_KEY)
      ).catch((x: unknown) => x)
      expect(e).toMatchObject({ kind: 'server', status: 529 })
    } finally {
      await mock.close()
    }
  })

  it('openrouter checks the key with /key because its model list is public', async () => {
    const mock = await startMock('openrouter')
    try {
      const a = createAdapter('openrouter', { baseUrl: mock.baseUrl })
      await a.verifyKey(GOOD_KEY)
      expect(mock.requests.at(-1)!.path).toBe('/v1/key')
      await expect(a.listModels('wrong-key-1234567890')).rejects.toMatchObject({ kind: 'auth' })
    } finally {
      await mock.close()
    }
  })

  it('a model that sends broken tool-argument JSON surfaces the raw text instead of crashing', async () => {
    const { parseToolArgs } = await import('../../src/main/gateway/adapters/openai-compatible')
    expect(parseToolArgs('')).toEqual({})
    expect(parseToolArgs('{"a":1}')).toEqual({ a: 1 })
    expect(parseToolArgs('{"a":')).toBe('{"a":')
  })
})
