import type { ModelInfo } from '@shared/providers'
import { OpenAICompatibleAdapter } from './openai-compatible'

// Verified against developers.openai.com (Dec 2026): GET /v1/models returns only {id, created, owned_by},
// so context size and tool/vision support are not available from the API. max_tokens is deprecated and
// rejected by o-series models, so requests use max_completion_tokens.
const NOT_CHAT =
  /embedding|whisper|tts|dall-e|image|audio|realtime|moderation|transcribe|davinci|babbage|instruct|search|computer-use|sora|codex-mini-latest-ft/i

export class OpenAIAdapter extends OpenAICompatibleAdapter {
  readonly id = 'openai' as const
  protected readonly defaultBaseUrl = 'https://api.openai.com/v1'

  protected parseModels(json: unknown): ModelInfo[] {
    const data = (json as { data?: { id: string }[] }).data ?? []
    return data
      .filter((m) => /^(gpt-|o\d|chatgpt-)/i.test(m.id) && !NOT_CHAT.test(m.id))
      .map((m) => ({ id: m.id }))
  }
}
