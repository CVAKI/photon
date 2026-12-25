import type { ModelInfo } from '@shared/providers'
import { genericClassify, ProviderError } from '../errors'
import { sseEvents } from '../stream-readers'
import { fetchJson, openResponse } from './http'
import { parseToolArgs } from './openai-compatible'
import type {
  AdapterOptions,
  ChatMessage,
  ChatRequest,
  ProviderAdapter,
  StreamChunk
} from './types'

// Verified against platform.claude.com/docs (Dec 2026):
//  - GET /v1/models, headers x-api-key + anthropic-version: 2023-06-01. Paginated (default 20, max limit
//    1000; has_more + last_id -> after_id). Each model: id, display_name, max_input_tokens, max_tokens,
//    capabilities.image_input.supported.
//  - POST /v1/messages with stream:true. SSE events: message_start (usage.input_tokens), content_block_start
//    (tool_use has id + name), content_block_delta (text_delta.text | input_json_delta.partial_json),
//    content_block_stop, message_delta (stop_reason, usage.output_tokens), message_stop, ping, error.
//  - temperature/top_p are rejected (400) on the newest models, so they are only sent when the caller asks.
//  - tool results go back as a user message holding tool_result blocks.
const VERSION = '2023-06-01'
const DEFAULT_MAX_TOKENS = 8192

interface AnthropicModel {
  id: string
  display_name?: string
  max_input_tokens?: number | null
  max_tokens?: number | null
  capabilities?: { image_input?: { supported?: boolean } } | null
}

type Block =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; tool_use_id: string; content: string }
interface AMessage {
  role: 'user' | 'assistant'
  content: Block[]
}

/** System messages go in a top-level field; tool results are user blocks; same-role neighbours merge. */
export function toAnthropicMessages(msgs: ChatMessage[]): { system: string; messages: AMessage[] } {
  const system: string[] = []
  const out: AMessage[] = []
  const push = (role: 'user' | 'assistant', blocks: Block[]): void => {
    if (!blocks.length) return
    const last = out[out.length - 1]
    if (last && last.role === role) last.content.push(...blocks)
    else out.push({ role, content: [...blocks] })
  }
  for (const m of msgs) {
    if (m.role === 'system') {
      if (m.content) system.push(m.content)
    } else if (m.role === 'user') {
      push('user', m.content ? [{ type: 'text', text: m.content }] : [])
    } else if (m.role === 'assistant') {
      const blocks: Block[] = []
      if (m.content) blocks.push({ type: 'text', text: m.content })
      for (const tc of m.toolCalls ?? [])
        blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.args ?? {} })
      push('assistant', blocks)
    } else {
      push('user', [{ type: 'tool_result', tool_use_id: m.toolCallId ?? '', content: m.content }])
    }
  }
  return { system: system.join('\n\n'), messages: out }
}

const ERROR_KINDS: Record<string, ProviderError['kind']> = {
  authentication_error: 'auth',
  permission_error: 'auth',
  billing_error: 'credit',
  rate_limit_error: 'rate',
  overloaded_error: 'server',
  api_error: 'server',
  timeout_error: 'server',
  invalid_request_error: 'client',
  not_found_error: 'client',
  request_too_large: 'client'
}

export class AnthropicAdapter implements ProviderAdapter {
  readonly id = 'anthropic' as const

  constructor(private opts: AdapterOptions = {}) {}

  private get baseUrl(): string {
    return (this.opts.baseUrl ?? 'https://api.anthropic.com/v1').replace(/\/+$/, '')
  }

  private headers(apiKey: string): Record<string, string> {
    return { 'x-api-key': apiKey, 'anthropic-version': VERSION, 'content-type': 'application/json' }
  }

  classifyError(status: number, body: string, headers: Headers): ProviderError {
    const err = genericClassify(status, body, headers)
    // Anthropic puts the error type in the body: {"type":"error","error":{"type":"...","message":"..."}}
    try {
      const t = (JSON.parse(body) as { error?: { type?: string } }).error?.type
      const kind = t ? ERROR_KINDS[t] : undefined
      // a low credit balance comes back as 400 invalid_request_error; genericClassify already spots the text
      if (kind && err.kind !== 'credit') err.kind = kind
    } catch {
      // not JSON
    }
    if (status === 529) err.kind = 'server' // overloaded
    return err
  }

  async listModels(apiKey: string, signal?: AbortSignal): Promise<ModelInfo[]> {
    const models: ModelInfo[] = []
    let after: string | undefined
    for (let page = 0; page < 10; page++) {
      const q = new URLSearchParams({ limit: '1000' })
      if (after) q.set('after_id', after)
      const json = await fetchJson<{
        data?: AnthropicModel[]
        has_more?: boolean
        last_id?: string | null
      }>(
        `${this.baseUrl}/models?${q}`,
        { headers: this.headers(apiKey) },
        {
          timeoutMs: this.opts.listTimeoutMs ?? 10_000,
          signal,
          classify: (s, b, h) => this.classifyError(s, b, h)
        }
      )
      for (const m of json.data ?? []) {
        models.push({
          id: m.id,
          name: m.display_name,
          contextWindow: m.max_input_tokens ?? undefined,
          maxOutputTokens: m.max_tokens ?? undefined,
          tools: true, // every Claude chat model supports tool use
          vision: m.capabilities?.image_input?.supported
        })
      }
      if (!json.has_more || !json.last_id) break
      after = json.last_id
    }
    return models
  }

  async verifyKey(apiKey: string, signal?: AbortSignal): Promise<void> {
    await this.listModels(apiKey, signal)
  }

  async *stream(req: ChatRequest, apiKey: string): AsyncGenerator<StreamChunk> {
    const { system, messages } = toAnthropicMessages(req.messages)
    const body: Record<string, unknown> = {
      model: req.model,
      max_tokens: req.maxTokens ?? DEFAULT_MAX_TOKENS,
      messages,
      stream: true
    }
    if (system) body['system'] = system
    if (req.tools?.length) {
      body['tools'] = req.tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.parameters
      }))
    }
    if (req.temperature !== undefined) body['temperature'] = req.temperature
    // WO-020: cache the agent loop. One marker after tools + system, one that follows the conversation.
    // One-off side jobs have no tools and are not cached: a cache write costs more than plain input.
    if (req.tools?.length) {
      const marker = { type: 'ephemeral' }
      body['cache_control'] = marker
      if (system) body['system'] = [{ type: 'text', text: system, cache_control: marker }]
    }

    const { res, release } = await openResponse(
      `${this.baseUrl}/messages`,
      { method: 'POST', headers: this.headers(apiKey), body: JSON.stringify(body) },
      {
        timeoutMs: this.opts.connectTimeoutMs ?? 30_000,
        signal: req.signal,
        classify: (s, b, h) => this.classifyError(s, b, h)
      }
    )
    release()
    if (!res.body) throw new ProviderError('server', 'The provider sent an empty reply')

    const tools = new Map<number, { id: string; name: string; json: string }>()
    let inputTokens = 0
    let outputTokens = 0
    let cachedTokens = 0
    let cacheWriteTokens = 0

    for await (const ev of sseEvents(res.body)) {
      let d: Record<string, unknown>
      try {
        d = JSON.parse(ev.data) as Record<string, unknown>
      } catch {
        continue
      }
      switch (d['type']) {
        case 'message_start': {
          const u = (d['message'] as { usage?: Record<string, number> } | undefined)?.usage
          inputTokens =
            (u?.['input_tokens'] ?? 0) +
            (u?.['cache_creation_input_tokens'] ?? 0) +
            (u?.['cache_read_input_tokens'] ?? 0)
          outputTokens = u?.['output_tokens'] ?? 0
          cachedTokens = u?.['cache_read_input_tokens'] ?? 0
          cacheWriteTokens = u?.['cache_creation_input_tokens'] ?? 0
          break
        }
        case 'content_block_start': {
          const b = d['content_block'] as { type?: string; id?: string; name?: string } | undefined
          if (b?.type === 'tool_use')
            tools.set(d['index'] as number, { id: b.id ?? '', name: b.name ?? '', json: '' })
          break
        }
        case 'content_block_delta': {
          const delta = d['delta'] as
            { type?: string; text?: string; partial_json?: string } | undefined
          if (delta?.type === 'text_delta' && delta.text) yield { type: 'text', text: delta.text }
          else if (delta?.type === 'input_json_delta') {
            const t = tools.get(d['index'] as number)
            if (t) t.json += delta.partial_json ?? ''
          }
          break
        }
        case 'content_block_stop': {
          const idx = d['index'] as number
          const t = tools.get(idx)
          if (t) {
            tools.delete(idx)
            yield { type: 'tool_call', id: t.id, name: t.name, args: parseToolArgs(t.json) }
          }
          break
        }
        case 'message_delta': {
          const u = d['usage'] as { output_tokens?: number } | undefined
          if (u?.output_tokens !== undefined) outputTokens = u.output_tokens
          break
        }
        case 'error': {
          const e = d['error'] as { type?: string; message?: string } | undefined
          throw new ProviderError(
            ERROR_KINDS[e?.type ?? ''] ?? 'server',
            e?.message ?? 'The provider reported an error'
          )
        }
        default:
          break // ping, message_stop, thinking, unknown future events
      }
    }
    yield {
      type: 'usage',
      inputTokens,
      outputTokens,
      ...(cachedTokens ? { cachedTokens } : {}),
      ...(cacheWriteTokens ? { cacheWriteTokens } : {})
    }
    yield { type: 'end' }
  }
}
