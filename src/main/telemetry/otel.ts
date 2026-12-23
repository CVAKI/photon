import type { OtelConfig } from '@shared/telemetry'
import type { Telemetry } from './metrics'

type Row = ReturnType<Telemetry['since']>['rows'][number]

/** OTLP/HTTP JSON for "metrics": delta sums per provider and model. No prompts or file names are ever sent. */
export function buildOtlp(rows: Row[], fromMs: number, toMs: number, version: string): unknown {
  const ns = (ms: number): string => String(BigInt(Math.round(ms)) * 1_000_000n)
  const point = (r: Row, v: number, asDouble = false): unknown => ({
    attributes: [
      { key: 'provider', value: { stringValue: r.provider } },
      { key: 'model', value: { stringValue: r.model } }
    ],
    startTimeUnixNano: ns(fromMs),
    timeUnixNano: ns(toMs),
    ...(asDouble ? { asDouble: v } : { asInt: String(Math.round(v)) })
  })
  const sum = (
    name: string,
    unit: string,
    pick: (r: Row) => number,
    asDouble = false
  ): unknown => ({
    name,
    unit,
    sum: {
      aggregationTemporality: 1, // delta
      isMonotonic: true,
      dataPoints: rows.map((r) => point(r, pick(r), asDouble))
    }
  })
  return {
    resourceMetrics: [
      {
        resource: {
          attributes: [
            { key: 'service.name', value: { stringValue: 'photon' } },
            { key: 'service.version', value: { stringValue: version } }
          ]
        },
        scopeMetrics: [
          {
            scope: { name: 'photon.gateway' },
            metrics: [
              sum('photon.requests', '{request}', (r) => r.requests),
              sum('photon.errors', '{request}', (r) => r.errors),
              sum('photon.tokens.input', '{token}', (r) => r.inputTokens),
              sum('photon.tokens.output', '{token}', (r) => r.outputTokens),
              sum('photon.cost.estimate', 'USD', (r) => r.costUsd, true)
            ]
          }
        ]
      }
    ]
  }
}

export interface OtelDeps {
  telemetry: Telemetry
  fetcher: (
    url: string,
    init: { method: string; headers: Record<string, string>; body: string }
  ) => Promise<{ ok: boolean; status: number }>
  version: string
  now?: () => number
}

/** Off by default. When switched on it posts what happened since the last export, every few seconds or minutes. */
export class OtelExporter {
  private timer: ReturnType<typeof setInterval> | null = null
  private lastId = 0
  private lastAt = 0
  /** Why the last export failed, for the Dashboard. */
  lastError = ''
  private running = false

  constructor(private d: OtelDeps) {}

  apply(cfg: OtelConfig): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    if (!cfg.enabled) return
    // start from now: switching it on does not replay the whole history
    this.lastId = this.d.telemetry.maxId()
    this.lastAt = (this.d.now ?? Date.now)()
    this.timer = setInterval(() => void this.flush(cfg), cfg.intervalSec * 1000)
    this.timer.unref?.()
  }

  async flush(cfg: OtelConfig): Promise<void> {
    if (this.running) return
    this.running = true
    try {
      const now = (this.d.now ?? Date.now)()
      const { maxId, rows } = this.d.telemetry.since(this.lastId)
      if (!rows.length) {
        this.lastId = maxId
        this.lastAt = now
        return
      }
      const res = await this.d.fetcher(cfg.endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(buildOtlp(rows, this.lastAt, now, this.d.version))
      })
      if (!res.ok) throw new Error(`the collector answered ${res.status}`)
      this.lastId = maxId
      this.lastAt = now
      this.lastError = ''
    } catch (e) {
      // keep the rows for the next round
      this.lastError = e instanceof Error ? e.message : String(e)
    } finally {
      this.running = false
    }
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }
}
