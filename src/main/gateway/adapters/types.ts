import type { ModelInfo, ProviderId } from '@shared/providers'
import type { ProviderError } from '../errors'

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  /** For role "tool": the id of the tool call this answers. */
  toolCallId?: string
  /** For role "assistant": the tool calls the model made. */
  toolCalls?: { id: string; name: string; args: unknown }[]
}

export interface ToolDef {
  name: string
  description: string
  /** JSON schema of the arguments. */
  parameters: object
}

export interface ChatRequest {
  model: string
  messages: ChatMessage[]
  tools?: ToolDef[]
  maxTokens?: number
  temperature?: number
  /** For small side jobs: ask a thinking model to think briefly, so there is room left for the answer. */
  lowReasoning?: boolean
  signal?: AbortSignal
  /** Which chat this request belongs to. Only used for usage accounting and budgets; adapters ignore it. */
  sessionId?: string
  /** WO-020: the job this call does. Only used for the usage log. */
  role?: string
}

export type StreamChunk =
  | { type: 'text'; text: string }
  | { type: 'tool_call'; id: string; name: string; args: unknown }
  | {
      type: 'usage'
      /** All input tokens, cached ones included. */
      inputTokens: number
      outputTokens: number
      cachedTokens?: number
      cacheWriteTokens?: number
    }
  | { type: 'end' }

export interface ProviderAdapter {
  readonly id: ProviderId
  /** Lists chat models for this key. Throws ProviderError (bad key => kind "auth"). */
  listModels(apiKey: string, signal?: AbortSignal): Promise<ModelInfo[]>
  /** Cheap check that a key works. Defaults to listModels; OpenRouter overrides (its model list is public). */
  verifyKey(apiKey: string, signal?: AbortSignal): Promise<void>
  stream(req: ChatRequest, apiKey: string): AsyncIterable<StreamChunk>
  /** Maps an HTTP failure to a ProviderError. Provider-specific credit messages live here. */
  classifyError(status: number, body: string, headers: Headers): ProviderError
}

export interface AdapterOptions {
  /** Override the API base URL (tests, proxies, a different Ollama host). */
  baseUrl?: string
  /** Time allowed to connect / get response headers for a chat request. */
  connectTimeoutMs?: number
  /** Time allowed for a model-list request. */
  listTimeoutMs?: number
}
