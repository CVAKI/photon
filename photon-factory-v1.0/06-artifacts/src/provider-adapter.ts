import type { ModelInfo, ProviderId } from './ipc-channels';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  toolCallId?: string;
  toolCalls?: { id: string; name: string; args: unknown }[];
}
export interface ToolDef { name: string; description: string; parameters: object /* JSON schema */ }
export interface ChatRequest { model: string; messages: ChatMessage[]; tools?: ToolDef[]; maxTokens?: number; temperature?: number; signal?: AbortSignal }

export type StreamChunk =
  | { type: 'text'; text: string }
  | { type: 'tool_call'; id: string; name: string; args: unknown }
  | { type: 'usage'; inputTokens: number; outputTokens: number }
  | { type: 'end' };

export type ErrorKind = 'auth' | 'credit' | 'rate' | 'server' | 'client';
export class ProviderError extends Error {
  constructor(public kind: ErrorKind, message: string, public status?: number, public retryAfterMs?: number) { super(message); }
}

export interface ProviderAdapter {
  id: ProviderId;
  listModels(apiKey: string): Promise<ModelInfo[]>;       // VERIFY endpoint per provider docs (WO-005)
  stream(req: ChatRequest, apiKey: string): AsyncIterable<StreamChunk>;
  /** Map an HTTP failure to ProviderError. Provider-specific credit messages live here. */
  classifyError(status: number, body: string, headers: Headers): ProviderError;
}

/* Model-list endpoints to verify in WO-005 (all expected to take the API key):
   anthropic  GET https://api.anthropic.com/v1/models         (x-api-key, anthropic-version headers)
   openai     GET https://api.openai.com/v1/models            (Bearer)
   openrouter GET https://openrouter.ai/api/v1/models         (Bearer; lists many models, filter by tool support)
   groq       GET https://api.groq.com/openai/v1/models       (Bearer, OpenAI-compatible)
   venice     GET https://api.venice.ai/api/v1/models         (Bearer, OpenAI-compatible)
   ollama     GET http://localhost:11434/api/tags             (no key)
*/
