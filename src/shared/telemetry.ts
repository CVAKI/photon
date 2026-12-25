/** WO-014: usage, cost, budgets and the Dashboard. Shared by main, IPC and the window. */
import { z } from 'zod'

export const RANGES = ['1h', '24h', '7d', '30d'] as const
export type RangeId = (typeof RANGES)[number]
export const RANGE_LABELS: Record<RangeId, string> = {
  '1h': 'Last hour',
  '24h': 'Last 24 hours',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days'
}
export const RANGE_MS: Record<RangeId, number> = {
  '1h': 3_600_000,
  '24h': 86_400_000,
  '7d': 7 * 86_400_000,
  '30d': 30 * 86_400_000
}

export interface UsageRow {
  /** provider id, model id or key id, depending on the table */
  id: string
  provider: string
  requests: number
  errors: number
  inputTokens: number
  outputTokens: number
  costUsd: number
  avgLatencyMs: number
}

export interface TimelinePoint {
  t: number
  requests: number
  errors: number
  tokens: number
  costUsd: number
}

export interface KeyEventRow {
  id: number
  keyId: string
  kind: string
  message: string
  at: number
}

export interface UsageSummary {
  range: RangeId
  from: number
  to: number
  bucketMs: number
  totals: {
    requests: number
    errors: number
    inputTokens: number
    outputTokens: number
    costUsd: number
    avgLatencyMs: number
    p95LatencyMs: number
    /** successful requests whose model has no price in the table (their cost counts as 0) */
    unpriced: number
    cachedTokens: number
    /** what caching saved (writes cost extra, so it can be negative) */
    savedUsd: number
  }
  byRole: UsageRow[]
  byProvider: UsageRow[]
  byModel: UsageRow[]
  byKey: UsageRow[]
  timeline: TimelinePoint[]
  keyEvents: KeyEventRow[]
  /** What the budgets are measured against, right now. */
  spend: { dayUsd: number; sessionUsd: number; keysDayUsd: Record<string, number> }
}

/** Spending limits in USD. Day = the local calendar day. Per-key caps are per day too. */
export const BudgetConfigSchema = z.object({
  enabled: z.boolean(),
  /** false: only warn (80% and 100%). true: refuse requests at 100%. */
  block: z.boolean(),
  dayUsd: z.number().min(0).max(1_000_000).nullable(),
  sessionUsd: z.number().min(0).max(1_000_000).nullable(),
  keyUsd: z.record(z.string().min(1).max(80), z.number().min(0).max(1_000_000))
})
export type BudgetConfig = z.infer<typeof BudgetConfigSchema>
export const DEFAULT_BUDGET: BudgetConfig = {
  enabled: false,
  block: false,
  dayUsd: null,
  sessionUsd: null,
  keyUsd: {}
}

export const PriceEntrySchema = z.object({
  /** Part of the model id (case does not matter). The longest match wins. */
  match: z.string().trim().min(1).max(120),
  /** USD per 1 million tokens */
  input: z.number().min(0).max(100_000),
  output: z.number().min(0).max(100_000),
  /** USD per 1M tokens read from the provider's cache */
  cachedInput: z.number().min(0).max(100_000).optional(),
  /** Optional: only for this provider */
  provider: z.string().trim().min(1).max(40).optional()
})
export const PriceTableSchema = z.object({
  note: z.string().max(500).optional(),
  models: z.array(PriceEntrySchema).max(500)
})
export type PriceEntry = z.infer<typeof PriceEntrySchema>
export type PriceTable = z.infer<typeof PriceTableSchema>

export const OtelConfigSchema = z.object({
  enabled: z.boolean(),
  endpoint: z
    .string()
    .trim()
    .max(300)
    .refine((u) => /^https?:\/\/[^\s]+$/i.test(u), 'The endpoint must be an http(s) URL'),
  intervalSec: z.number().int().min(10).max(3600)
})
export type OtelConfig = z.infer<typeof OtelConfigSchema>
export const DEFAULT_OTEL: OtelConfig = {
  enabled: false,
  endpoint: 'http://localhost:4318/v1/metrics',
  intervalSec: 60
}

export interface TelemetrySettings {
  budget: BudgetConfig
  /** the table in use, as JSON text */
  pricesJson: string
  pricesCustom: boolean
  otel: OtelConfig
  /** the chat the budget "per session" measures */
  sessionId: string
  /** why the last OpenTelemetry export failed ('' = fine or off) */
  otelError?: string
}

export const SummaryQuerySchema = z.object({
  range: z.enum(RANGES).default('24h'),
  sessionId: z.string().max(100).optional()
})
export type SummaryQuery = z.input<typeof SummaryQuerySchema>

export type TelemetryResult<T extends object = object> =
  ({ ok: true } & T) | { ok: false; error: string }
