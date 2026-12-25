import type { ModelInfo } from '@shared/providers'
import { genericClassify, ProviderError } from '../errors'
import { ndjsonLines } from '../stream-readers'
import { fetchJson, openResponse } from './http'
import type { AdapterOptions, ChatRequest, ProviderAdapter, StreamChunk } from './types'
import { toOpenAITools } from './openai-compatible'

// Verified against docs.ollama.com: no key. GET /api/tags -> {models:[{name,...}]}; POST /api/show {model}
// -> {capabilities:["completion","tools","vision",...], model_info:{"<arch>.context_length": N}}.
// POST /api/chat streams NDJSON: {message:{content, tool_calls:[{function:{name, arguments:{...}}}]}, done}.
// Tool calls have no id (we make one up) and arguments are already an object. The final line has
// done:true with prompt_eval_count / eval_count.
interface ShowReply {
  capabilities?: string[]
  model_info?: Record<string, unknown>
}

/** Room for the request and the reply, in two steps so Ollama does not reload the model every turn. */
export function contextSize(chars: number, maxTokens = 4096): number {
  return Math.ceil(chars / 3) + maxTokens <= 16_384 ? 16_384 : 32_768
}

export class OllamaAdapter implements ProviderAdapter {
  readonly id = 'ollama' as const

  constructor(private opts: AdapterOptions = {}) {}

  private get baseUrl(): string {
    return (this.opts.baseUrl ?? 'http://localhost:11434').replace(/\/+$/, '')
  }

  classifyError(status: number, body: string, headers: Headers): ProviderError {
    const e = genericClassify(status, body, headers)
    if (status === 404) e.message = `${e.message} (is the model pulled? try "ollama pull <model>")`
    return e
  }

  private classify = (s: number, b: string, h: Headers): ProviderError =>
    this.classifyError(s, b, h)

  async listModels(_apiKey: string, signal?: AbortSignal): Promise<ModelInfo[]> {
    const timeoutMs = this.opts.listTimeoutMs ?? 10_000
    const tags = await fetchJson<{ models?: { name: string }[] }>(
      `${this.baseUrl}/api/tags`,
      {},
      { timeoutMs, signal, classify: this.classify }
    )
    const names = (tags.models ?? []).map((m) => m.name)
    const out: ModelInfo[] = names.map((id) => ({ id }))
    // capabilities need one /api/show per model: do a few at a time and ignore failures
    let next = 0
    const worker = async (): Promise<void> => {
      while (next < out.length) {
        const m = out[next++]!
        try {
          const show = await fetchJson<ShowReply>(
            `${this.baseUrl}/api/show`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ model: m.id })
            },
            { timeoutMs: 2500, signal, classify: this.classify }
          )
          if (show.capabilities) {
            m.tools = show.capabilities.includes('tools')
            m.vision = show.capabilities.includes('vision')
          }
          const ctxKey = Object.keys(show.model_info ?? {}).find((k) =>
            k.endsWith('.context_length')
          )
          const ctx = ctxKey ? Number(show.model_info![ctxKey]) : NaN
          if (Number.isFinite(ctx) && ctx > 0) m.contextWindow = ctx
        } catch (e) {
          if (signal?.aborted) throw e
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(6, out.length) }, worker))
    return out.sort((a, b) => a.id.localeCompare(b.id))
  }

  async verifyKey(apiKey: string, signal?: AbortSignal): Promise<void> {
    await this.listModels(apiKey, signal)
  }

  async *stream(req: ChatRequest): AsyncGenerator<StreamChunk> {
    const messages = req.messages.map((m) => {
      if (m.role === 'tool') return { role: 'tool', content: m.content }
      if (m.role === 'assistant' && m.toolCalls?.length) {
        return {
          role: 'assistant',
          content: m.content,
          tool_calls: m.toolCalls.map((tc) => ({
            function: { name: tc.name, arguments: tc.args ?? {} }
          }))
        }
      }
      return { role: m.role, content: m.content }
    })
    const options: Record<string, unknown> = {}
    if (req.temperature !== undefined) options['temperature'] = req.temperature
    if (req.maxTokens) options['num_predict'] = req.maxTokens
    const body: Record<string, unknown> = { model: req.model, messages, stream: true }
    if (req.tools?.length) body['tools'] = toOpenAITools(req.tools)
    // without num_ctx Ollama uses a small window and silently drops the start of a long prompt
    options['num_ctx'] = contextSize(JSON.stringify(body).length, req.maxTokens)
    body['options'] = options

    const { res, release } = await openResponse(
      `${this.baseUrl}/api/chat`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      },
      {
        timeoutMs: this.opts.connectTimeoutMs ?? 60_000,
        signal: req.signal,
        classify: this.classify
      }
    )
    release()
    if (!res.body) throw new ProviderError('server', 'Ollama sent an empty reply')

    let n = 0
    for await (const line of ndjsonLines(res.body)) {
      let d: {
        error?: string
        message?: {
          content?: string
          tool_calls?: { function?: { name?: string; arguments?: unknown } }[]
        }
        done?: boolean
        prompt_eval_count?: number
        eval_count?: number
      }
      try {
        d = JSON.parse(line)
      } catch {
        continue
      }
      if (d.error) throw new ProviderError('server', d.error)
      if (d.message?.content) yield { type: 'text', text: d.message.content }
      for (const tc of d.message?.tool_calls ?? []) {
        if (!tc.function?.name) continue
        let args = tc.function.arguments ?? {}
        if (typeof args === 'string') {
          try {
            args = JSON.parse(args)
          } catch {
            // keep the raw text; the tool layer reports it to the model
          }
        }
        yield {
          type: 'tool_call',
          id: `ollama_${Date.now().toString(36)}_${n++}`,
          name: tc.function.name,
          args
        }
      }
      if (d.done) {
        yield {
          type: 'usage',
          inputTokens: d.prompt_eval_count ?? 0,
          outputTokens: d.eval_count ?? 0
        }
        break
      }
    }
    yield { type: 'end' }
  }
}
