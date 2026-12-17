import type { ModelInfo } from '@shared/providers'
import { OpenAICompatibleAdapter } from './openai-compatible'

// Verified against docs.venice.ai: GET /api/v1/models (Bearer) returns text models by default, each with
// model_spec.{availableContextTokens, maxCompletionTokens, capabilities.{supportsFunctionCalling,
// supportsVision}}. venice_parameters.include_venice_system_prompt=false stops Venice adding its own
// system prompt, which an agent must not have. 402 = insufficient balance.
interface VeniceModel {
  id: string
  type?: string
  context_length?: number
  model_spec?: {
    name?: string
    availableContextTokens?: number
    maxCompletionTokens?: number
    capabilities?: { supportsFunctionCalling?: boolean; supportsVision?: boolean }
  }
}

export class VeniceAdapter extends OpenAICompatibleAdapter {
  readonly id = 'venice' as const
  protected readonly defaultBaseUrl = 'https://api.venice.ai/api/v1'

  protected extraBody(): Record<string, unknown> {
    return { venice_parameters: { include_venice_system_prompt: false } }
  }

  protected parseModels(json: unknown): ModelInfo[] {
    const data = (json as { data?: VeniceModel[] }).data ?? []
    return data
      .filter((m) => !m.type || m.type === 'text')
      .map((m) => ({
        id: m.id,
        name: m.model_spec?.name,
        contextWindow: m.model_spec?.availableContextTokens ?? m.context_length,
        maxOutputTokens: m.model_spec?.maxCompletionTokens,
        tools: m.model_spec?.capabilities?.supportsFunctionCalling,
        vision: m.model_spec?.capabilities?.supportsVision
      }))
  }
}
