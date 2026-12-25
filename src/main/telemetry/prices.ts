import { PriceTableSchema, type PriceTable } from '@shared/telemetry'

/**
 * USD per 1M tokens. These are ESTIMATES: list prices read on 2026-12-21 (Anthropic's pricing page and the
 * price indexes that quote it), for standard uncached requests. Cache discounts, batch rates and long-context
 * tiers are not modelled. Models without a line here count as "no price" (cost 0) and the Dashboard says so.
 * The user can edit the whole table in the Dashboard.
 */
export const DEFAULT_PRICES: PriceTable = {
  note: 'USD per 1M tokens, list prices checked 2026-12-21. Estimates only. The longest matching "match" wins.',
  models: [
    { match: 'claude-fable-5-2', input: 8, output: 40, cachedInput: 0.2 },
    { match: 'claude-fable-5-1', input: 10, output: 50 },
    { match: 'claude-fable-5', input: 10, output: 50 },
    { match: 'claude-mythos-5-2', input: 8, output: 40 },
    { match: 'claude-mythos-5-1', input: 10, output: 50 },
    { match: 'claude-opus-5-6', input: 4, output: 20, cachedInput: 0.2 },
    { match: 'claude-sonnet-5-6', input: 2, output: 10 },
    { match: 'claude-opus-5-5', input: 4, output: 20 },
    { match: 'claude-opus-5', input: 5, output: 25 },
    { match: 'claude-opus-4-5', input: 5, output: 25 },
    { match: 'claude-opus-4-6', input: 5, output: 25 },
    { match: 'claude-sonnet-5', input: 2, output: 10 },
    { match: 'claude-sonnet-4', input: 3, output: 15 },
    { match: 'claude-haiku-5-5', input: 0.1, output: 0.5 },
    { match: 'claude-haiku-4-5', input: 1, output: 5 }
  ]
}

/** Parses the text the user edited. Returns the table or the reason it is not valid. */
export function parsePriceTable(
  text: string
): { ok: true; table: PriceTable } | { ok: false; error: string } {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (e) {
    return { ok: false, error: `Not valid JSON: ${e instanceof Error ? e.message : String(e)}` }
  }
  const r = PriceTableSchema.safeParse(raw)
  if (r.success) return { ok: true, table: r.data }
  const i = r.error.issues[0]
  return { ok: false, error: `${i?.path.join('.') || 'table'}: ${i?.message ?? 'invalid'}` }
}

/** The price line for a model, or null. Local models (Ollama) are free unless a line says otherwise. */
export function priceFor(
  table: PriceTable,
  provider: string,
  model: string
): { input: number; output: number; cachedInput?: number } | null {
  // OpenRouter writes "5.6" where the provider writes "5-6"
  const plain = (t: string): string => t.toLowerCase().replaceAll('.', '-')
  const id = plain(model)
  let best: { input: number; output: number; cachedInput?: number; len: number } | null = null
  for (const e of table.models) {
    if (e.provider && e.provider.toLowerCase() !== provider.toLowerCase()) continue
    const m = plain(e.match)
    if (id.includes(m) && (!best || m.length > best.len))
      best = { input: e.input, output: e.output, cachedInput: e.cachedInput, len: m.length }
  }
  if (best)
    return {
      input: best.input,
      output: best.output,
      ...(best.cachedInput !== undefined ? { cachedInput: best.cachedInput } : {})
    }
  // local models and OpenRouter ":free" models cost nothing (unless the user's table has a line for them)
  return provider === 'ollama' || id.endsWith(':free') ? { input: 0, output: 0 } : null
}

/** Cost in USD, or null when there is no price for the model. */
export function costOf(
  table: PriceTable,
  provider: string,
  model: string,
  inputTokens: number,
  outputTokens: number,
  cachedTokens = 0,
  cacheWriteTokens = 0
): number | null {
  const p = priceFor(table, provider, model)
  if (!p) return null
  // Claude: reads cost 0.1x input and writes 1.25x. Others: full price unless the table says otherwise.
  const claude = model.toLowerCase().includes('claude')
  const read = p.cachedInput ?? (claude ? p.input * 0.1 : p.input)
  const write = claude ? p.input * 1.25 : p.input
  const plain = Math.max(0, inputTokens - cachedTokens - cacheWriteTokens)
  return (
    (plain * p.input +
      cachedTokens * read +
      cacheWriteTokens * write +
      outputTokens * p.output) /
    1_000_000
  )
}
