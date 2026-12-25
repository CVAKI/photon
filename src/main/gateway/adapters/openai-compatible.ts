import type { ModelInfo, ProviderId } from '@shared/providers'
import { genericClassify, ProviderError } from '../errors'
import { sseEvents } from '../stream-readers'
import { fetchJson, openResponse } from './http'
import type {
  AdapterOptions,
  ChatMessage,
  ChatRequest,
  ProviderAdapter,
  StreamChunk,
  ToolDef
} from './types'

interface OpenAIToolCallDelta {
  index?: number
  id?: string
  function?: { name?: string; arguments?: string }
}
interface OpenAIUsage {
  prompt_tokens?: number
  completion_tokens?: number
  prompt_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number } | null
}
interface OpenAIChunk {
  choices?: {
    delta?: { content?: string | null; tool_calls?: OpenAIToolCallDelta[] }
    finish_reason?: string | null
  }[]
  usage?: OpenAIUsage | null
  x_groq?: { usage?: OpenAIUsage }
  error?: { message?: string; code?: number | string }
}

export function toOpenAIMessages(msgs: ChatMessage[]): object[] {
  return msgs.map((m) => {
    if (m.role === 'tool') return { role: 'tool', tool_call_id: m.toolCallId, content: m.content }
    if (m.role === 'assistant' && m.toolCalls?.length) {
      return {
        role: 'assistant',
        content: m.content || null,
        tool_calls: m.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: { name: tc.name, arguments: JSON.stringify(tc.args ?? {}) }
        }))
      }
    }
    return { role: m.role, content: m.content }
  })
}

export function toOpenAITools(tools: ToolDef[]): object[] {
  return tools.map((t) => ({
    type: 'function',
    function: { name: t.name, description: t.description, parameters: t.parameters }
  }))
}

export function parseToolArgs(raw: string): unknown {
  if (!raw.trim()) return {}
  try {
    return JSON.parse(raw)
  } catch {
    // Hand the raw text on: the tool layer rejects it and tells the model, which usually fixes it.
    return raw
  }
}

/**
 * Chat Completions wire format, shared by OpenAI, OpenRouter, Groq and Venice.
 * Streaming: SSE `data: {chunk}` lines ending with `data: [DONE]`. Tool calls arrive in pieces keyed by
 * `index` (id + name first, then `arguments` text fragments). Usage arrives in a last chunk when asked for.
 */
export abstract class OpenAICompatibleAdapter implements ProviderAdapter {
  abstract readonly id: ProviderId
  protected abstract readonly defaultBaseUrl: string
  /** OpenAI's newer models reject max_tokens; the others accept either. */
  protected maxTokensParam: 'max_tokens' | 'max_completion_tokens' = 'max_completion_tokens'
  protected modelsPath = '/models'
  protected chatPath = '/chat/completions'

  constructor(protected opts: AdapterOptions = {}) {}

  protected get baseUrl(): string {
    return (this.opts.baseUrl ?? this.defaultBaseUrl).replace(/\/+$/, '')
  }

  protected headers(apiKey: string): Record<string, string> {
    return { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }
  }

  /** Extra body fields for this provider. */
  protected extraBody(): Record<string, unknown> {
    return {}
  }

  /** Turns the provider's model list into chat models (drops embeddings, audio, ...). */
  protected abstract parseModels(json: unknown): ModelInfo[]

  classifyError(status: number, body: string, headers: Headers): ProviderError {
    return genericClassify(status, body, headers)
  }

  async listModels(apiKey: string, signal?: AbortSignal): Promise<ModelInfo[]> {
    const json = await fetchJson<unknown>(
      this.baseUrl + this.modelsPath,
      { headers: this.headers(apiKey) },
      {
        timeoutMs: this.opts.listTimeoutMs ?? 10_000,
        signal,
        classify: (s, b, h) => this.classifyError(s, b, h)
      }
    )
    return this.parseModels(json).sort((a, b) => a.id.localeCompare(b.id))
  }

  async verifyKey(apiKey: string, signal?: AbortSignal): Promise<void> {
    await this.listModels(apiKey, signal)
  }

  /** Most providers cache by themselves; one that needs a marker adds it here. */
  protected cacheBody(req: ChatRequest): Record<string, unknown> {
    void req
    return {}
  }

  /** Only providers that document a reasoning setting send one. */
  protected reasoningBody(req: ChatRequest): Record<string, unknown> {
    void req
    return {}
  }

  async *stream(req: ChatRequest, apiKey: string): AsyncGenerator<StreamChunk> {
    const body: Record<string, unknown> = {
      model: req.model,
      messages: toOpenAIMessages(req.messages),
      stream: true,
      stream_options: { include_usage: true },
      ...this.extraBody()
    }
    if (req.tools?.length) body['tools'] = toOpenAITools(req.tools)
    if (req.maxTokens) body[this.maxTokensParam] = req.maxTokens
    if (req.temperature !== undefined) body['temperature'] = req.temperature
    Object.assign(body, this.reasoningBody(req), this.cacheBody(req))

    const { res, release } = await openResponse(
      this.baseUrl + this.chatPath,
      { method: 'POST', headers: this.headers(apiKey), body: JSON.stringify(body) },
      {
        timeoutMs: this.opts.connectTimeoutMs ?? 30_000,
        signal: req.signal,
        classify: (s, b, h) => this.classifyError(s, b, h)
      }
    )
    release()
    if (!res.body) throw new ProviderError('server', 'The provider sent an empty reply')

    const calls = new Map<number, { id: string; name: string; args: string }>()
    const flush = function* (): Generator<StreamChunk> {
      for (const [, c] of [...calls.entries()].sort((a, b) => a[0] - b[0])) {
        if (c.name) yield { type: 'tool_call', id: c.id, name: c.name, args: parseToolArgs(c.args) }
      }
      calls.clear()
    }

    for await (const ev of sseEvents(res.body)) {
      if (ev.data === '[DONE]') break
      let chunk: OpenAIChunk
      try {
        chunk = JSON.parse(ev.data) as OpenAIChunk
      } catch {
        continue
      }
      if (chunk.error) {
        const code = Number(chunk.error.code)
        throw this.classifyError(
          Number.isFinite(code) && code >= 400 ? code : 500,
          JSON.stringify({ error: chunk.error }),
          new Headers()
        )
      }
      const choice = chunk.choices?.[0]
      const delta = choice?.delta
      if (delta?.content) yield { type: 'text', text: delta.content }
      for (const [pos, tc] of (delta?.tool_calls ?? []).entries()) {
        const idx = tc.index ?? pos
        const cur = calls.get(idx) ?? { id: '', name: '', args: '' }
        if (tc.id && !cur.id) cur.id = tc.id
        if (tc.function?.name && !cur.name) cur.name = tc.function.name
        if (tc.function?.arguments) cur.args += tc.function.arguments
        if (!cur.id) cur.id = `call_${idx}_${Date.now().toString(36)}`
        calls.set(idx, cur)
      }
      if (choice?.finish_reason) yield* flush()
      const u = chunk.usage ?? chunk.x_groq?.usage
      if (u && (u.prompt_tokens !== undefined || u.completion_tokens !== undefined)) {
        yield {
          type: 'usage',
          inputTokens: u.prompt_tokens ?? 0,
          outputTokens: u.completion_tokens ?? 0,
          ...(u.prompt_tokens_details?.cached_tokens
            ? { cachedTokens: u.prompt_tokens_details.cached_tokens }
            : {}),
          ...(u.prompt_tokens_details?.cache_write_tokens
            ? { cacheWriteTokens: u.prompt_tokens_details.cache_write_tokens }
            : {})
        }
      }
    }
    yield* flush()
    yield { type: 'end' }
  }
}
