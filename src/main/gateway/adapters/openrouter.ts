import type { ChatRequest } from './types'
import type { ModelInfo } from '@shared/providers'
import { fetchJson } from './http'
import { OpenAICompatibleAdapter } from './openai-compatible'

// Verified against openrouter.ai/docs: GET /api/v1/models is public (it does not check the key), lists
// context_length, architecture.input_modalities and supported_parameters (contains "tools" for tool use).
// GET /api/v1/key checks a key (401 when invalid). 402 = out of credits.
interface ORModel {
  id: string
  name?: string
  context_length?: number
  top_provider?: { max_completion_tokens?: number | null }
  architecture?: { input_modalities?: string[]; output_modalities?: string[] }
  supported_parameters?: string[]
}

export class OpenRouterAdapter extends OpenAICompatibleAdapter {
  readonly id = 'openrouter' as const
  protected readonly defaultBaseUrl = 'https://openrouter.ai/api/v1'
  protected maxTokensParam = 'max_tokens' as const

  protected headers(apiKey: string): Record<string, string> {
    return { ...super.headers(apiKey), 'X-Title': 'Photon' }
  }

  protected reasoningBody(req: ChatRequest): Record<string, unknown> {
    return req.lowReasoning ? { reasoning: { effort: 'low' } } : {}
  }

  /** Claude models need a marker to cache; the others cache by themselves. */
  protected cacheBody(req: ChatRequest): Record<string, unknown> {
    return req.tools?.length && req.model.startsWith('anthropic/')
      ? { cache_control: { type: 'ephemeral' } }
      : {}
  }

  protected parseModels(json: unknown): ModelInfo[] {
    const data = (json as { data?: ORModel[] }).data ?? []
    return data
      .filter(
        (m) =>
          !m.architecture?.output_modalities || m.architecture.output_modalities.includes('text')
      )
      .map((m) => ({
        id: m.id,
        name: m.name,
        contextWindow: m.context_length || undefined,
        maxOutputTokens: m.top_provider?.max_completion_tokens || undefined,
        tools: m.supported_parameters ? m.supported_parameters.includes('tools') : undefined,
        vision: m.architecture?.input_modalities?.includes('image')
      }))
  }

  /** The model list is public, so a bad key would sail through listModels. Ask the key endpoint instead. */
  async verifyKey(apiKey: string, signal?: AbortSignal): Promise<void> {
    await fetchJson<unknown>(
      this.baseUrl + '/key',
      { headers: this.headers(apiKey) },
      {
        timeoutMs: this.opts.listTimeoutMs ?? 10_000,
        signal,
        classify: (s, b, h) => this.classifyError(s, b, h)
      }
    )
  }

  async listModels(apiKey: string, signal?: AbortSignal): Promise<ModelInfo[]> {
    await this.verifyKey(apiKey, signal)
    return super.listModels(apiKey, signal)
  }
}
