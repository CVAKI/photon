import { z } from 'zod'

export const PROVIDER_IDS = [
  'anthropic',
  'openai',
  'openrouter',
  'groq',
  'venice',
  'ollama'
] as const
export type ProviderId = (typeof PROVIDER_IDS)[number]
export const ProviderIdSchema = z.enum(PROVIDER_IDS)

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  anthropic: 'Anthropic (Claude)',
  openai: 'OpenAI',
  openrouter: 'OpenRouter',
  groq: 'Groq',
  venice: 'Venice AI',
  ollama: 'Ollama (local)'
}

export interface ModelInfo {
  id: string
  name?: string
  contextWindow?: number
  maxOutputTokens?: number
  /** undefined = the provider's API does not say */
  tools?: boolean
  vision?: boolean
}

export const STRATEGIES = ['failover', 'round-robin', 'least-used'] as const
export type Strategy = (typeof STRATEGIES)[number]
export const STRATEGY_LABELS: Record<Strategy, string> = {
  failover: 'Failover (first key until it fails)',
  'round-robin': 'Round-robin (rotate)',
  'least-used': 'Least used (balance tokens)'
}

export interface KeyInfo {
  keyId: string
  provider: ProviderId
  label: string
  masked: string
  state: 'healthy' | 'cooling' | 'exhausted' | 'dead'
  lastError?: string
  usedTokens: number
  /** Optional token ceiling; the key counts as exhausted when reached. */
  budget?: number
}

export type ErrorKind = 'auth' | 'credit' | 'rate' | 'server' | 'client' | 'network'

/** IPC replies never throw (Electron would wrap the message); they carry ok/error instead. */
export type ProviderResult<T extends object = object> =
  ({ ok: true } & T) | { ok: false; error: string; kind?: ErrorKind }

export const SaveKeySchema = z.object({
  provider: ProviderIdSchema.exclude(['ollama']),
  label: z.string().trim().min(1).max(60),
  key: z.string().trim().min(8).max(600)
})
export type SaveKeyInput = z.input<typeof SaveKeySchema>

export const ModelsRequestSchema = z.object({
  provider: ProviderIdSchema,
  refresh: z.boolean().default(false)
})
export type ModelsRequest = z.input<typeof ModelsRequestSchema>

export const ProbeSchema = z.object({
  provider: ProviderIdSchema,
  model: z.string().min(1).max(200)
})

export interface ProbeReply {
  passed: boolean
  /** Plain-text lines describing what happened. */
  report: string
  ms: number
}

/** One step of the fallback chain: try this provider + model, and if it cannot answer, the next step. */
export interface ChainStep {
  provider: ProviderId
  model: string
}
export const SetChainSchema = z.object({
  chain: z
    .array(z.object({ provider: ProviderIdSchema, model: z.string().min(1).max(200) }))
    .max(12)
})
export const SetBudgetSchema = z.object({
  keyId: z.string().min(1).max(80),
  /** null / 0 = no budget */
  budget: z.number().int().min(0).max(1_000_000_000).nullable()
})
export const MoveKeySchema = z.object({
  keyId: z.string().min(1).max(80),
  dir: z.enum(['up', 'down'])
})
export const SetStrategySchema = z.object({ strategy: z.enum(STRATEGIES) })
export const ReviveKeySchema = z.object({ keyId: z.string().min(1).max(80) })

/** What the gateway tells the window (for the toast and for refreshing key badges). */
export type GatewayNotice =
  | { type: 'key_switched'; provider: ProviderId; from: string; to: string; reason: ErrorKind }
  | { type: 'provider_switched'; from: ProviderId; to: ProviderId; reason: ErrorKind | 'no_keys' }
  | { type: 'key_state'; provider: ProviderId }
  | { type: 'budget_warning'; provider: ProviderId; message: string }

export const DeleteKeySchema = z.object({ keyId: z.string().min(1).max(80) })
export const SetDefaultSchema = z.object({
  provider: ProviderIdSchema,
  model: z.string().min(1).max(200)
})

export interface ModelsReply {
  models: ModelInfo[]
  fetchedAt: number
  fromCache: boolean
}
