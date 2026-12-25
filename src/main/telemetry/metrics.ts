import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  BudgetConfigSchema,
  DEFAULT_BUDGET,
  DEFAULT_OTEL,
  OtelConfigSchema,
  RANGE_MS,
  type BudgetConfig,
  type KeyEventRow,
  type OtelConfig,
  type PriceTable,
  type RangeId,
  type TelemetrySettings,
  type TimelinePoint,
  type UsageRow,
  type UsageSummary
} from '@shared/telemetry'
import { redact } from '../memory/memory-service'
import { costOf, DEFAULT_PRICES, parsePriceTable } from './prices'

export interface UsageInput {
  keyId: string
  provider: string
  model: string
  inputTokens: number
  outputTokens: number
  role?: string
  cachedTokens?: number
  cacheWriteTokens?: number
  latencyMs: number
  ok: boolean
  errorKind?: string
  sessionId?: string
  at?: number
}

export interface BudgetVerdict {
  level: 'ok' | 'warn' | 'block'
  message?: string
}

export interface TelemetryOptions {
  now?: () => number
  /** Called after every write (the window refreshes the Dashboard). */
  onChange?: () => void
}

const KEEP_USAGE_MS = 180 * 86_400_000
const KEEP_EVENTS = 5000
const WARN_AT = 0.8

const usd = (n: number): string => (n >= 1 ? `$${n.toFixed(2)}` : `$${n.toFixed(4)}`)

/**
 * The usage log (table usage of memory.db, made in WO-010) and everything computed from it: totals, charts by
 * provider / model / key, error rate, the key timeline, budgets and the editable price table. Its own SQLite
 * handle on the same file, like the audit log. Cost is an estimate: tokens x the price table.
 */
export class Telemetry {
  private db: DatabaseSync
  private now: () => number
  private priceCache: PriceTable | null = null
  /** Budget notices already shown, so a warning appears once per scope and period. */
  private told = new Set<string>()
  private writes = 0

  constructor(
    file: string,
    private opts: TelemetryOptions = {}
  ) {
    this.now = opts.now ?? Date.now
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
    this.db = new DatabaseSync(file)
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000;')
    this.db.exec(
      `CREATE TABLE IF NOT EXISTS usage (id INTEGER PRIMARY KEY AUTOINCREMENT, key_id TEXT, provider TEXT, model TEXT, input_tokens INTEGER, output_tokens INTEGER, cost_usd REAL, latency_ms INTEGER, ok INTEGER, at INTEGER);
       CREATE TABLE IF NOT EXISTS key_events (id INTEGER PRIMARY KEY AUTOINCREMENT, key_id TEXT, kind TEXT, message TEXT, at INTEGER);
       CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);`
    )
    const have = new Set(
      this.db
        .prepare('PRAGMA table_info(usage)')
        .all()
        .map((c) => String(c['name']))
    )
    for (const [col, type] of [
      ['session_id', 'TEXT'],
      ['error_kind', 'TEXT'],
      ['role', 'TEXT'],
      ['cached_tokens', 'INTEGER'],
      ['saved_usd', 'REAL']
    ] as const)
      if (!have.has(col)) this.db.exec(`ALTER TABLE usage ADD COLUMN ${col} ${type}`)
    this.db.exec(
      `CREATE INDEX IF NOT EXISTS idx_usage_at ON usage(at);
       CREATE INDEX IF NOT EXISTS idx_usage_key_at ON usage(key_id, at);
       CREATE INDEX IF NOT EXISTS idx_usage_session ON usage(session_id);
       CREATE INDEX IF NOT EXISTS idx_key_events_at ON key_events(at);`
    )
  }

  close(): void {
    this.db.close()
  }

  // ------------------------------------------------------------------ writing

  /** One model request, successful or not. Never throws: telemetry must not break a chat. */
  record(u: UsageInput): void {
    try {
      const cost = u.ok
        ? costOf(
            this.prices(),
            u.provider,
            u.model,
            u.inputTokens,
            u.outputTokens,
            u.cachedTokens,
            u.cacheWriteTokens
          )
        : 0
      const uncached = u.ok
        ? costOf(this.prices(), u.provider, u.model, u.inputTokens, u.outputTokens)
        : 0
      this.db
        .prepare(
          `INSERT INTO usage (key_id, provider, model, input_tokens, output_tokens, cost_usd, latency_ms, ok, at, session_id, error_kind, role, cached_tokens, saved_usd)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          u.keyId,
          u.provider,
          u.model,
          Math.max(0, Math.round(u.inputTokens)),
          Math.max(0, Math.round(u.outputTokens)),
          cost,
          Math.max(0, Math.round(u.latencyMs)),
          u.ok ? 1 : 0,
          u.at ?? this.now(),
          u.sessionId ?? null,
          u.errorKind ?? null,
          u.role ?? null,
          u.cachedTokens ?? 0,
          cost === null || uncached === null ? 0 : uncached - cost
        )
      if (++this.writes % 500 === 0) this.prune()
      this.opts.onChange?.()
    } catch {
      /* a full disk or a locked file must not stop the agent */
    }
  }

  /** GatewayTelemetry */
  usage(u: UsageInput): void {
    this.record(u)
  }

  keyEvent(e: { keyId: string; kind: string; message: string }): void {
    this.recordKeyEvent(e)
  }

  recordKeyEvent(e: { keyId: string; kind: string; message: string; at?: number }): void {
    try {
      this.db
        .prepare('INSERT INTO key_events (key_id, kind, message, at) VALUES (?, ?, ?, ?)')
        .run(e.keyId, e.kind, redact(e.message).slice(0, 300), e.at ?? this.now())
      this.opts.onChange?.()
    } catch {
      /* see record() */
    }
  }

  private prune(): void {
    this.db.prepare('DELETE FROM usage WHERE at < ?').run(this.now() - KEEP_USAGE_MS)
    this.db
      .prepare(
        'DELETE FROM key_events WHERE id <= (SELECT id FROM key_events ORDER BY id DESC LIMIT 1 OFFSET ?)'
      )
      .run(KEEP_EVENTS)
  }

  /** Deletes all usage rows and key events (Dashboard "Clear"). */
  clear(): void {
    this.db.exec('DELETE FROM usage; DELETE FROM key_events;')
    this.told.clear()
    this.opts.onChange?.()
  }

  // ------------------------------------------------------------------ settings

  private getSetting(key: string): string | null {
    const r = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key)
    return r ? String(r['value']) : null
  }

  private putSetting(key: string, value: string | null): void {
    if (value === null) this.db.prepare('DELETE FROM settings WHERE key = ?').run(key)
    else
      this.db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, value)
  }

  prices(): PriceTable {
    if (this.priceCache) return this.priceCache
    const saved = this.getSetting('telemetry.prices')
    const parsed = saved ? parsePriceTable(saved) : null
    this.priceCache = parsed?.ok ? parsed.table : DEFAULT_PRICES
    return this.priceCache
  }

  pricesCustom(): boolean {
    return this.getSetting('telemetry.prices') !== null
  }

  /** Saves the user's table (text, so the file they see is the one that is used). null = back to the defaults. */
  setPrices(text: string | null): { ok: true } | { ok: false; error: string } {
    if (text === null) {
      this.putSetting('telemetry.prices', null)
    } else {
      const p = parsePriceTable(text)
      if (!p.ok) return p
      this.putSetting('telemetry.prices', JSON.stringify(p.table))
    }
    this.priceCache = null
    this.opts.onChange?.()
    return { ok: true }
  }

  budget(): BudgetConfig {
    const saved = this.getSetting('telemetry.budget')
    if (!saved) return DEFAULT_BUDGET
    try {
      const r = BudgetConfigSchema.safeParse(JSON.parse(saved))
      return r.success ? r.data : DEFAULT_BUDGET
    } catch {
      return DEFAULT_BUDGET
    }
  }

  setBudget(b: BudgetConfig): void {
    this.putSetting('telemetry.budget', JSON.stringify(BudgetConfigSchema.parse(b)))
    this.told.clear()
    this.opts.onChange?.()
  }

  otel(): OtelConfig {
    const saved = this.getSetting('telemetry.otel')
    if (!saved) return DEFAULT_OTEL
    try {
      const r = OtelConfigSchema.safeParse(JSON.parse(saved))
      return r.success ? r.data : DEFAULT_OTEL
    } catch {
      return DEFAULT_OTEL
    }
  }

  setOtel(c: OtelConfig): void {
    this.putSetting('telemetry.otel', JSON.stringify(OtelConfigSchema.parse(c)))
  }

  settings(sessionId: string): TelemetrySettings {
    return {
      budget: this.budget(),
      pricesJson: JSON.stringify(this.prices(), null, 2),
      pricesCustom: this.pricesCustom(),
      otel: this.otel(),
      sessionId
    }
  }

  // ------------------------------------------------------------------ budgets

  private dayStart(): number {
    const d = new Date(this.now())
    d.setHours(0, 0, 0, 0)
    return d.getTime()
  }

  private sum(sql: string, ...args: (string | number)[]): number {
    const r = this.db.prepare(sql).get(...args)
    return Number(r?.['s'] ?? 0)
  }

  daySpend(): number {
    return this.sum(
      'SELECT COALESCE(SUM(cost_usd), 0) AS s FROM usage WHERE at >= ?',
      this.dayStart()
    )
  }

  sessionSpend(sessionId: string): number {
    return this.sum(
      'SELECT COALESCE(SUM(cost_usd), 0) AS s FROM usage WHERE session_id = ?',
      sessionId
    )
  }

  keyDaySpend(keyId: string): number {
    return this.sum(
      'SELECT COALESCE(SUM(cost_usd), 0) AS s FROM usage WHERE key_id = ? AND at >= ?',
      keyId,
      this.dayStart()
    )
  }

  /**
   * One scope against its cap. At 80% there is one warning, at 100% one more (or a block when blocking is on).
   * A request that is already running is never cut off, so a single call can overshoot the cap.
   */
  private judge(
    scope: string,
    label: string,
    used: number,
    cap: number | null,
    block: boolean
  ): BudgetVerdict {
    if (!cap || cap <= 0) return { level: 'ok' }
    // 0.08 / 0.1 is 0.7999999999999999 in floating point: compare with a little slack
    const ratio = used / cap + 1e-9
    const period = scope.startsWith('session') ? '' : `:${new Date(this.dayStart()).toDateString()}`
    if (ratio >= 1) {
      const message = `${label}: ${usd(used)} of ${usd(cap)} used.`
      if (block)
        return {
          level: 'block',
          message: `${message} Requests are blocked until the budget is raised or the period ends.`
        }
      const k = `${scope}${period}:100`
      if (this.told.has(k)) return { level: 'ok' }
      this.told.add(k)
      return { level: 'warn', message: `${message} Over the limit (blocking is off).` }
    }
    if (ratio >= WARN_AT) {
      const k = `${scope}${period}:80`
      if (this.told.has(k)) return { level: 'ok' }
      this.told.add(k)
      return {
        level: 'warn',
        message: `${label}: ${usd(used)} of ${usd(cap)} used (${Math.floor(ratio * 100)}%).`
      }
    }
    return { level: 'ok' }
  }

  /** Before a request: the day and the chat budgets. */
  guardRequest(sessionId?: string): BudgetVerdict {
    const b = this.budget()
    if (!b.enabled) return { level: 'ok' }
    const checks: BudgetVerdict[] = [
      this.judge('day', 'Daily budget', b.dayUsd ? this.daySpend() : 0, b.dayUsd, b.block)
    ]
    if (sessionId && b.sessionUsd)
      checks.push(
        this.judge(
          `session:${sessionId}`,
          'Chat budget',
          this.sessionSpend(sessionId),
          b.sessionUsd,
          b.block
        )
      )
    return (
      checks.find((c) => c.level === 'block') ??
      checks.find((c) => c.level === 'warn') ?? { level: 'ok' }
    )
  }

  /** Before a key is used: its own daily cap. A blocked key is skipped, not marked dead. */
  guardKey(keyId: string, label = keyId): BudgetVerdict {
    const b = this.budget()
    const cap = b.enabled ? b.keyUsd[keyId] : undefined
    if (!cap) return { level: 'ok' }
    return this.judge(
      `key:${keyId}`,
      `Key "${label}" (per day)`,
      this.keyDaySpend(keyId),
      cap,
      b.block
    )
  }

  // ------------------------------------------------------------------ reading

  private rows(sql: string, from: number): UsageRow[] {
    return this.db
      .prepare(sql)
      .all(from)
      .map((r) => ({
        id: String(r['id']),
        provider: String(r['provider'] ?? ''),
        requests: Number(r['n']),
        errors: Number(r['errors'] ?? 0),
        inputTokens: Number(r['tin'] ?? 0),
        outputTokens: Number(r['tout'] ?? 0),
        costUsd: Number(r['cost'] ?? 0),
        avgLatencyMs: Math.round(Number(r['lat'] ?? 0))
      }))
  }

  summary(range: RangeId, sessionId = ''): UsageSummary {
    const to = this.now()
    const from = to - RANGE_MS[range]
    const agg =
      `COUNT(*) AS n, SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END) AS errors, SUM(input_tokens) AS tin, ` +
      `SUM(output_tokens) AS tout, SUM(cost_usd) AS cost, AVG(CASE WHEN ok = 1 THEN latency_ms END) AS lat`
    const byProvider = this.rows(
      `SELECT provider AS id, provider, ${agg} FROM usage WHERE at >= ? GROUP BY provider ORDER BY cost DESC, n DESC`,
      from
    )
    const byModel = this.rows(
      `SELECT model AS id, provider, ${agg} FROM usage WHERE at >= ? GROUP BY provider, model ORDER BY cost DESC, n DESC LIMIT 30`,
      from
    )
    const byKey = this.rows(
      `SELECT key_id AS id, provider, ${agg} FROM usage WHERE at >= ? GROUP BY key_id, provider ORDER BY cost DESC, n DESC LIMIT 30`,
      from
    )

    const byRole = this.rows(
      `SELECT COALESCE(role, 'other') || ': ' || model AS id, provider, ${agg} FROM usage WHERE at >= ? GROUP BY role, provider, model ORDER BY n DESC LIMIT 30`,
      from
    )

    const t = this.db
      .prepare(
        `SELECT ${agg}, SUM(CASE WHEN ok = 1 AND cost_usd IS NULL THEN 1 ELSE 0 END) AS unpriced,
                SUM(CASE WHEN ok = 1 THEN 1 ELSE 0 END) AS good,
                SUM(cached_tokens) AS cached, SUM(saved_usd) AS saved
         FROM usage WHERE at >= ?`
      )
      .get(from)
    const good = Number(t?.['good'] ?? 0)
    let p95 = 0
    if (good > 0)
      p95 = Number(
        this.db
          .prepare(
            'SELECT latency_ms AS l FROM usage WHERE at >= ? AND ok = 1 ORDER BY latency_ms LIMIT 1 OFFSET ?'
          )
          .get(from, Math.floor(0.95 * (good - 1)))?.['l'] ?? 0
      )

    // about 60 bars, whole minutes
    const bucketMs = Math.max(60_000, Math.ceil(RANGE_MS[range] / 60 / 60_000) * 60_000)
    const found = new Map<number, TimelinePoint>()
    for (const r of this.db
      .prepare(
        // bucketMs is written into the SQL: a bound JS number reaches SQLite as a float, which turns `/` into a float division
        `SELECT (at / ${bucketMs}) * ${bucketMs} AS b, COUNT(*) AS n, SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END) AS e,
                SUM(input_tokens + output_tokens) AS tok, SUM(cost_usd) AS cost
         FROM usage WHERE at >= ? GROUP BY b`
      )
      .all(from)) {
      const bt = Number(r['b'])
      found.set(bt, {
        t: bt,
        requests: Number(r['n']),
        errors: Number(r['e'] ?? 0),
        tokens: Number(r['tok'] ?? 0),
        costUsd: Number(r['cost'] ?? 0)
      })
    }
    const timeline: TimelinePoint[] = []
    for (let b = Math.floor(from / bucketMs) * bucketMs; b <= to; b += bucketMs)
      timeline.push(found.get(b) ?? { t: b, requests: 0, errors: 0, tokens: 0, costUsd: 0 })

    const keyEvents: KeyEventRow[] = this.db
      .prepare(
        'SELECT id, key_id, kind, message, at FROM key_events WHERE at >= ? ORDER BY at DESC, id DESC LIMIT 60'
      )
      .all(from)
      .map((r) => ({
        id: Number(r['id']),
        keyId: String(r['key_id'] ?? ''),
        kind: String(r['kind'] ?? ''),
        message: String(r['message'] ?? ''),
        at: Number(r['at'])
      }))

    const keysDayUsd: Record<string, number> = {}
    for (const r of this.db
      .prepare('SELECT key_id AS k, SUM(cost_usd) AS s FROM usage WHERE at >= ? GROUP BY key_id')
      .all(this.dayStart()))
      keysDayUsd[String(r['k'])] = Number(r['s'] ?? 0)

    return {
      range,
      from,
      to,
      bucketMs,
      totals: {
        requests: Number(t?.['n'] ?? 0),
        errors: Number(t?.['errors'] ?? 0),
        inputTokens: Number(t?.['tin'] ?? 0),
        outputTokens: Number(t?.['tout'] ?? 0),
        costUsd: Number(t?.['cost'] ?? 0),
        avgLatencyMs: Math.round(Number(t?.['lat'] ?? 0)),
        p95LatencyMs: p95,
        unpriced: Number(t?.['unpriced'] ?? 0),
        cachedTokens: Number(t?.['cached'] ?? 0),
        savedUsd: Number(t?.['saved'] ?? 0)
      },
      byRole,
      byProvider,
      byModel,
      byKey,
      timeline,
      keyEvents,
      spend: {
        dayUsd: this.daySpend(),
        sessionUsd: sessionId ? this.sessionSpend(sessionId) : 0,
        keysDayUsd
      }
    }
  }

  /** For the optional OpenTelemetry export: usage since a row id, summed by provider and model. */
  since(afterId: number): {
    maxId: number
    rows: {
      provider: string
      model: string
      requests: number
      errors: number
      inputTokens: number
      outputTokens: number
      costUsd: number
    }[]
  } {
    const maxId = Number(
      this.db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM usage').get()?.['m'] ?? 0
    )
    const rows = this.db
      .prepare(
        `SELECT provider, model, COUNT(*) AS n, SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END) AS e,
                SUM(input_tokens) AS tin, SUM(output_tokens) AS tout, SUM(cost_usd) AS cost
         FROM usage WHERE id > ? AND id <= ? GROUP BY provider, model`
      )
      .all(afterId, maxId)
      .map((r) => ({
        provider: String(r['provider'] ?? ''),
        model: String(r['model'] ?? ''),
        requests: Number(r['n']),
        errors: Number(r['e'] ?? 0),
        inputTokens: Number(r['tin'] ?? 0),
        outputTokens: Number(r['tout'] ?? 0),
        costUsd: Number(r['cost'] ?? 0)
      }))
    return { maxId, rows }
  }

  maxId(): number {
    return Number(this.db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM usage').get()?.['m'] ?? 0)
  }
}
