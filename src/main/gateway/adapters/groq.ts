import type { ModelInfo } from '@shared/providers'
import { OpenAICompatibleAdapter } from './openai-compatible'

// Verified against console.groq.com/docs: GET /openai/v1/models (Bearer) returns
// {id, owned_by, active, context_window, max_completion_tokens?}. No tool/vision flags in the API.
// The list also holds speech models, which cannot chat.
const NOT_CHAT = /whisper|tts|orpheus|playai|guard|embed|transcri/i

interface GroqModel {
  id: string
  active?: boolean
  context_window?: number
  max_completion_tokens?: number
}

export class GroqAdapter extends OpenAICompatibleAdapter {
  readonly id = 'groq' as const
  protected readonly defaultBaseUrl = 'https://api.groq.com/openai/v1'

  protected parseModels(json: unknown): ModelInfo[] {
    const data = (json as { data?: GroqModel[] }).data ?? []
    return data
      .filter((m) => m.active !== false && !NOT_CHAT.test(m.id))
      .map((m) => ({
        id: m.id,
        contextWindow: m.context_window,
        maxOutputTokens: m.max_completion_tokens
      }))
  }
}
