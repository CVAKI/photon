import type { ProviderId } from '@shared/providers'
import { AnthropicAdapter } from './anthropic'
import { GroqAdapter } from './groq'
import { OllamaAdapter } from './ollama'
import { OpenAIAdapter } from './openai'
import { OpenRouterAdapter } from './openrouter'
import type { AdapterOptions, ProviderAdapter } from './types'
import { VeniceAdapter } from './venice'

export type { ChatMessage, ChatRequest, ProviderAdapter, StreamChunk, ToolDef } from './types'

export function createAdapter(id: ProviderId, opts: AdapterOptions = {}): ProviderAdapter {
  switch (id) {
    case 'anthropic':
      return new AnthropicAdapter(opts)
    case 'openai':
      return new OpenAIAdapter(opts)
    case 'openrouter':
      return new OpenRouterAdapter(opts)
    case 'groq':
      return new GroqAdapter(opts)
    case 'venice':
      return new VeniceAdapter(opts)
    case 'ollama':
      return new OllamaAdapter(opts)
  }
}
