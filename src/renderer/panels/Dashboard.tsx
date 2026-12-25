import { useCallback, useEffect, useMemo, useState } from 'react'
import { PROVIDER_LABELS, type KeyInfo, type ProviderId } from '@shared/providers'
import {
  RANGES,
  RANGE_LABELS,
  type BudgetConfig,
  type OtelConfig,
  type RangeId,
  type TelemetrySettings,
  type UsageRow,
  type UsageSummary
} from '@shared/telemetry'
import { PanelHead } from '../components/PanelHead'
import { CopyButton } from '../components/CopyButton'

const fmtTok = (n: number): string =>
  n >= 1_000_000
    ? `${+(n / 1_000_000).toFixed(2)}M`
    : n >= 1000
      ? `${+(n / 1000).toFixed(1)}K`
      : String(n)
export const fmtUsd = (n: number): string =>
  n === 0
    ? '$0'
    : n < 0.01
      ? `$${n.toFixed(4)}`
      : n < 100
        ? `$${n.toFixed(2)}`
        : `$${Math.round(n)}`
const fmtMs = (n: number): string => (n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${n} ms`)
const pct = (a: number, b: number): string =>
  b ? `${((a / b) * 100).toFixed(a / b < 0.1 ? 1 : 0)}%` : '0%'
function ago(ms: number): string {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return `${Math.round(s / 86400)} d ago`
}
const providerName = (id: string): string => PROVIDER_LABELS[id as ProviderId] ?? id

export function Stat({
  label,
  value,
  sub
}: {
  label: string
  value: string
  sub?: string
}): React.JSX.Element {
  return (
    <div className="dash-stat">
      <div className="ds-label">{label}</div>
      <div className="ds-value">{value}</div>
      {sub && <div className="ds-sub">{sub}</div>}
    </div>
  )
}

/** Requests per time slice; the red part of a bar is the failed requests. */
export function Timeline({ s }: { s: UsageSummary }): React.JSX.Element {
  const max = Math.max(1, ...s.timeline.map((p) => p.requests))
  const W = 600
  const H = 90
  const bw = W / s.timeline.length
  const fmt = (t: number): string =>
    new Date(t).toLocaleString(
      [],
      s.range === '1h' || s.range === '24h'
        ? { hour: '2-digit', minute: '2-digit' }
        : { month: 'short', day: 'numeric', hour: '2-digit' }
    )
  return (
    <svg
      className="dash-chart"
      viewBox={`0 0 ${W} ${H + 14}`}
      preserveAspectRatio="none"
      role="img"
      aria-label="Requests over time"
    >
      {s.timeline.map((p, i) => {
        const h = (p.requests / max) * H
        const eh = (p.errors / max) * H
        return (
          <g key={p.t}>
            <title>{`${fmt(p.t)}: ${p.requests} requests, ${p.errors} failed, ${fmtTok(p.tokens)} tokens, ${fmtUsd(p.costUsd)}`}</title>
            <rect x={i * bw} y={0} width={bw} height={H} fill="transparent" />
            {p.requests > 0 && (
              <>
                <rect
                  x={i * bw + 0.5}
                  y={H - h}
                  width={Math.max(1, bw - 1)}
                  height={h - eh}
                  rx={1}
                  fill="var(--accent)"
                />
                {eh > 0 && (
                  <rect
                    x={i * bw + 0.5}
                    y={H - eh}
                    width={Math.max(1, bw - 1)}
                    height={eh}
                    rx={1}
                    fill="var(--red)"
                  />
                )}
              </>
            )}
          </g>
        )
      })}
      <line x1={0} x2={W} y1={H + 0.5} y2={H + 0.5} stroke="var(--border)" />
      <text x={0} y={H + 11} fontSize={9} fill="var(--text-3)">
        {fmt(s.timeline[0]?.t ?? s.from)}
      </text>
      <text x={W} y={H + 11} fontSize={9} fill="var(--text-3)" textAnchor="end">
        now
      </text>
    </svg>
  )
}

export function Breakdown({
  title,
  rows,
  name,
  empty
}: {
  title: string
  rows: UsageRow[]
  name: (r: UsageRow) => string
  empty: string
}): React.JSX.Element {
  const max = Math.max(1, ...rows.map((r) => r.inputTokens + r.outputTokens))
  return (
    <section className="dash-card">
      <h3>{title}</h3>
      {rows.length === 0 ? (
        <p className="hint">{empty}</p>
      ) : (
        <table className="dash-table">
          <thead>
            <tr>
              <th />
              <th>Requests</th>
              <th>Tokens in / out</th>
              <th>Est. cost</th>
              <th>Errors</th>
              <th>Avg time</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.provider}|${r.id}`}>
                <td className="dt-name" title={r.id}>
                  <span>{name(r)}</span>
                  <i style={{ width: `${((r.inputTokens + r.outputTokens) / max) * 100}%` }} />
                </td>
                <td>{r.requests}</td>
                <td>
                  {fmtTok(r.inputTokens)} / {fmtTok(r.outputTokens)}
                </td>
                <td>{fmtUsd(r.costUsd)}</td>
                <td className={r.errors ? 'bad' : ''}>
                  {r.errors ? `${r.errors} (${pct(r.errors, r.requests)})` : '0'}
                </td>
                <td>{r.avgLatencyMs ? fmtMs(r.avgLatencyMs) : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

export function Meter({
  label,
  used,
  cap
}: {
  label: string
  used: number
  cap: number | null
}): React.JSX.Element | null {
  if (!cap) return null
  const r = used / cap
  return (
    <div className="dash-meter">
      <div className="dm-top">
        <span>{label}</span>
        <span>
          {fmtUsd(used)} of {fmtUsd(cap)} ({Math.round(r * 100)}%)
        </span>
      </div>
      <div className="dm-bar">
        <i
          className={r >= 1 ? 'over' : r >= 0.8 ? 'warn' : ''}
          style={{ width: `${Math.min(100, r * 100)}%` }}
        />
      </div>
    </div>
  )
}

const KIND_TEXT: Record<string, string> = {
  auth: 'key rejected',
  credit: 'out of credit',
  rate: 'rate limited',
  server: 'server error',
  network: 'network error',
  revived: 'revived'
}

export function Dashboard(): React.JSX.Element {
  const [range, setRange] = useState<RangeId>('24h')
  const [sum, setSum] = useState<UsageSummary | null>(null)
  const [set, setSet] = useState<TelemetrySettings | null>(null)
  const [keys, setKeys] = useState<KeyInfo[]>([])
  const [budget, setBudget] = useState<{
    enabled: boolean
    block: boolean
    day: string
    session: string
    keys: Record<string, string>
  } | null>(null)
  const [prices, setPrices] = useState('')
  const [otel, setOtel] = useState<OtelConfig | null>(null)
  const [msg, setMsg] = useState<{ where: string; ok: boolean; text: string } | null>(null)

  const loadSettings = useCallback(async () => {
    const api = window.photon?.telemetry
    if (!api) return
    const s = await api.settings()
    setSet(s)
    setPrices(s.pricesJson)
    setOtel(s.otel)
    setBudget({
      enabled: s.budget.enabled,
      block: s.budget.block,
      day: s.budget.dayUsd ? String(s.budget.dayUsd) : '',
      session: s.budget.sessionUsd ? String(s.budget.sessionUsd) : '',
      keys: Object.fromEntries(Object.entries(s.budget.keyUsd).map(([k, v]) => [k, String(v)]))
    })
  }, [])

  const refresh = useCallback(async () => {
    const api = window.photon?.telemetry
    if (!api) return
    setSum(await api.summary(range))
    setKeys(await window.photon!.provider.listKeys())
  }, [range])

  useEffect(() => {
    void loadSettings()
  }, [loadSettings])

  // live: the main process says when a request was recorded; a slow timer also moves the time axis
  useEffect(() => {
    const first = setTimeout(() => void refresh(), 0)
    const timer = setInterval(() => void refresh(), 20_000)
    const off = window.photon?.telemetry.onChange(() => void refresh())
    return () => {
      clearTimeout(first)
      clearInterval(timer)
      off?.()
    }
  }, [refresh])

  const keyName = useMemo(() => {
    const m = new Map(keys.map((k) => [k.keyId, `${providerName(k.provider)} · ${k.label}`]))
    return (id: string, provider = ''): string =>
      m.get(id) ??
      (id === 'ollama:local' ? 'Ollama (local)' : `${providerName(provider)} · key removed`)
  }, [keys])

  const say = (where: string, ok: boolean, text: string): void => setMsg({ where, ok, text })

  const saveBudget = async (): Promise<void> => {
    if (!budget) return
    const num = (t: string): number | null => (t.trim() && Number(t) > 0 ? Number(t) : null)
    const keyUsd: Record<string, number> = {}
    for (const [k, v] of Object.entries(budget.keys)) if (num(v)) keyUsd[k] = Number(v)
    const body: BudgetConfig = {
      enabled: budget.enabled,
      block: budget.block,
      dayUsd: num(budget.day),
      sessionUsd: num(budget.session),
      keyUsd
    }
    const r = await window.photon!.telemetry.setBudget(body)
    say('budget', r.ok, r.ok ? 'Budgets saved.' : r.error)
    await loadSettings()
    await refresh()
  }

  const savePrices = async (reset: boolean): Promise<void> => {
    const r = await window.photon!.telemetry.setPrices(reset ? null : prices)
    say(
      'prices',
      r.ok,
      r.ok
        ? reset
          ? 'Back to the built-in prices.'
          : 'Prices saved. They apply to new requests.'
        : r.error
    )
    await loadSettings()
  }

  const saveOtel = async (): Promise<void> => {
    if (!otel) return
    const r = await window.photon!.telemetry.setOtel(otel)
    say('otel', r.ok, r.ok ? (otel.enabled ? 'Export is on.' : 'Export is off.') : r.error)
    await loadSettings()
  }

  const clear = async (): Promise<void> => {
    if (!window.confirm('Delete all recorded usage and key events? Budgets and prices stay.'))
      return
    await window.photon!.telemetry.clear()
    await refresh()
  }

  const t = sum?.totals

  const usageText = (): string | undefined => {
    if (!sum || !t) return undefined
    const row = (label: string, r: UsageRow): string =>
      `${label}\t${r.requests}\t${r.inputTokens}\t${r.outputTokens}\t${fmtUsd(r.costUsd)}\t${r.errors}\t${r.avgLatencyMs}`
    const lines = [
      `Photon usage — ${RANGE_LABELS[range]} (as of ${new Date().toLocaleString()})`,
      `Requests: ${t.requests} (${t.errors} failed, ${pct(t.errors, t.requests)})`,
      `Tokens: ${t.inputTokens} in / ${t.outputTokens} out`,
      `Est. cost: ${fmtUsd(t.costUsd)}`,
      `Cache: ${t.cachedTokens} of ${t.inputTokens} input tokens, saved ${fmtUsd(t.savedUsd)}`,
      `Avg time: ${t.avgLatencyMs ? fmtMs(t.avgLatencyMs) : '–'} (slowest 5%: ${t.p95LatencyMs ? fmtMs(t.p95LatencyMs) : '–'})`,
      '',
      'By provider\tRequests\tTokens in\tTokens out\tCost\tErrors\tAvg ms',
      ...sum.byProvider.map((r) => row(providerName(r.id), r)),
      '',
      'By model\tRequests\tTokens in\tTokens out\tCost\tErrors\tAvg ms',
      ...sum.byModel.map((r) => row(r.id, r)),
      '',
      'By role\tRequests\tTokens in\tTokens out\tCost\tErrors\tAvg ms',
      ...sum.byRole.map((r) => row(r.id, r)),
      '',
      'By key\tRequests\tTokens in\tTokens out\tCost\tErrors\tAvg ms',
      ...sum.byKey.map((r) => row(keyName(r.id, r.provider), r))
    ]
    return lines.join('\n')
  }
  const note = (where: string): React.JSX.Element | null =>
    msg?.where === where ? <p className={`prov-note ${msg.ok ? 'ok' : 'err'}`}>{msg.text}</p> : null
  const budgetKeys = keys.filter((k) => k.provider !== 'ollama')

  return (
    <section className="toolpanel">
      <PanelHead title="Dashboard">
        <span className="dash-live" title="Updates as requests are made">
          <i /> live
        </span>
        <CopyButton
          icon
          label="Copy usage data"
          title="Copy the totals and tables for this range as text"
          getText={usageText}
        />
        <div className="dash-range" role="group" aria-label="Time range">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              className={r === range ? 'on' : ''}
              onClick={() => setRange(r)}
              title={RANGE_LABELS[r]}
            >
              {r}
            </button>
          ))}
        </div>
      </PanelHead>
      <div className="dash-body">
        {!sum || !t ? (
          <p className="hint">Loading…</p>
        ) : (
          <>
            <div className="dash-stats">
              <Stat label="Requests" value={String(t.requests)} sub={`${t.errors} failed`} />
              <Stat
                label="Tokens"
                value={fmtTok(t.inputTokens + t.outputTokens)}
                sub={`${fmtTok(t.inputTokens)} in · ${fmtTok(t.outputTokens)} out`}
              />
              <Stat
                label="Est. cost"
                value={fmtUsd(t.costUsd)}
                sub={t.unpriced ? `${t.unpriced} requests have no price` : 'estimate'}
              />
              <Stat
                label="Avg time"
                value={t.avgLatencyMs ? fmtMs(t.avgLatencyMs) : '–'}
                sub={t.p95LatencyMs ? `slowest 5%: ${fmtMs(t.p95LatencyMs)}` : 'full answer'}
              />
              <Stat
                label="Cache hits"
                value={pct(t.cachedTokens, t.inputTokens)}
                sub={`${fmtTok(t.cachedTokens)} cached · saved ${fmtUsd(t.savedUsd)}`}
              />
              <Stat
                label="Error rate"
                value={pct(t.errors, t.requests)}
                sub={RANGE_LABELS[range]}
              />
            </div>
            {t.unpriced > 0 && (
              <p className="prov-note err">
                {t.unpriced} request{t.unpriced === 1 ? '' : 's'} used a model that is not in the
                price table, so their cost counts as $0. Add the model under Prices below.
              </p>
            )}

            <Breakdown title="By role" rows={sum.byRole} name={(r) => r.id} empty="No requests yet." />
            <section className="dash-card">
              <h3>Requests over time</h3>
              {t.requests === 0 ? (
                <p className="hint">
                  Nothing recorded in this range yet. Send a chat message and it shows up here.
                </p>
              ) : (
                <Timeline s={sum} />
              )}
            </section>

            <Breakdown
              title="By provider"
              rows={sum.byProvider}
              name={(r) => providerName(r.id)}
              empty="No requests yet."
            />
            <Breakdown
              title="By model"
              rows={sum.byModel}
              name={(r) => r.id}
              empty="No requests yet."
            />
            <Breakdown
              title="By key"
              rows={sum.byKey}
              name={(r) => keyName(r.id, r.provider)}
              empty="No requests yet."
            />

            <section className="dash-card">
              <h3>Key timeline</h3>
              {sum.keyEvents.length === 0 ? (
                <p className="hint">
                  No key problems in this range. Rejected keys, rate limits, empty credit and
                  revivals are listed here.
                </p>
              ) : (
                <ul className="dash-events">
                  {sum.keyEvents.map((e) => (
                    <li key={e.id}>
                      <i className={`ev ${e.kind}`} />
                      <span className="de-key">{keyName(e.keyId)}</span>
                      <span className="de-kind">{KIND_TEXT[e.kind] ?? e.kind}</span>
                      <span className="de-msg" title={e.message}>
                        {e.message}
                      </span>
                      <span className="de-at">{ago(e.at)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="dash-card">
              <h3>Budgets</h3>
              {budget && set && (
                <>
                  <p className="hint">
                    In US dollars, from the estimated cost. A warning shows at 80% and again at
                    100%. With blocking on, a request is refused at 100%; one that is already
                    running is not cut off, so a single call can go a little over. Day means today
                    (your local time); key limits are per day.
                  </p>
                  <label className="prov-check">
                    <input
                      type="checkbox"
                      checked={budget.enabled}
                      onChange={(e) => setBudget({ ...budget, enabled: e.target.checked })}
                    />{' '}
                    Budgets on
                  </label>
                  <label className="prov-check">
                    <input
                      type="checkbox"
                      checked={budget.block}
                      onChange={(e) => setBudget({ ...budget, block: e.target.checked })}
                    />{' '}
                    Block at 100% (otherwise only warn)
                  </label>
                  <div className="dash-fields">
                    <label>
                      Per day $
                      <input
                        className="prov-input narrow"
                        inputMode="decimal"
                        value={budget.day}
                        placeholder="no limit"
                        onChange={(e) => setBudget({ ...budget, day: e.target.value })}
                      />
                    </label>
                    <label>
                      Per chat $
                      <input
                        className="prov-input narrow"
                        inputMode="decimal"
                        value={budget.session}
                        placeholder="no limit"
                        onChange={(e) => setBudget({ ...budget, session: e.target.value })}
                      />
                    </label>
                  </div>
                  {budgetKeys.length > 0 && (
                    <div className="dash-fields">
                      {budgetKeys.map((k) => (
                        <label key={k.keyId}>
                          {providerName(k.provider)} · {k.label}, per day $
                          <input
                            className="prov-input narrow"
                            inputMode="decimal"
                            value={budget.keys[k.keyId] ?? ''}
                            placeholder="no limit"
                            onChange={(e) =>
                              setBudget({
                                ...budget,
                                keys: { ...budget.keys, [k.keyId]: e.target.value }
                              })
                            }
                          />
                        </label>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    className="btn primary sm"
                    onClick={() => void saveBudget()}
                  >
                    Save budgets
                  </button>
                  {note('budget')}
                  <Meter label="Today" used={sum.spend.dayUsd} cap={set.budget.dayUsd} />
                  <Meter
                    label="This chat"
                    used={sum.spend.sessionUsd}
                    cap={set.budget.sessionUsd}
                  />
                  {budgetKeys.map((k) => (
                    <Meter
                      key={k.keyId}
                      label={`${providerName(k.provider)} · ${k.label} today`}
                      used={sum.spend.keysDayUsd[k.keyId] ?? 0}
                      cap={set.budget.keyUsd[k.keyId] ?? null}
                    />
                  ))}
                </>
              )}
            </section>

            <section className="dash-card">
              <h3>Prices</h3>
              <p className="hint">
                US dollars per 1 million tokens. The longest matching name wins; Ollama (local) is
                free.{' '}
                {set?.pricesCustom
                  ? 'You are using your own table.'
                  : 'This is the built-in table.'}{' '}
                Cost is only an estimate: caching, batch and long-context rates are not included.
              </p>
              <textarea
                className="dash-json"
                spellCheck={false}
                value={prices}
                onChange={(e) => setPrices(e.target.value)}
                rows={12}
              />
              <div className="dash-row">
                <button
                  type="button"
                  className="btn primary sm"
                  onClick={() => void savePrices(false)}
                >
                  Save prices
                </button>
                <button
                  type="button"
                  className="btn sm ghost"
                  onClick={() => void savePrices(true)}
                >
                  Reset to built-in
                </button>
              </div>
              {note('prices')}
            </section>

            <section className="dash-card">
              <h3>OpenTelemetry export</h3>
              <p className="hint">
                Off by default. When on, request counts, tokens and estimated cost per provider and
                model are sent to your collector (OTLP over HTTP, JSON). No prompts, answers or file
                names are sent.
              </p>
              {otel && (
                <>
                  <label className="prov-check">
                    <input
                      type="checkbox"
                      checked={otel.enabled}
                      onChange={(e) => setOtel({ ...otel, enabled: e.target.checked })}
                    />{' '}
                    Send metrics
                  </label>
                  <div className="dash-fields">
                    <label>
                      Endpoint
                      <input
                        className="prov-input"
                        value={otel.endpoint}
                        onChange={(e) => setOtel({ ...otel, endpoint: e.target.value })}
                      />
                    </label>
                    <label>
                      Every (seconds)
                      <input
                        className="prov-input narrow"
                        inputMode="numeric"
                        value={String(otel.intervalSec)}
                        onChange={(e) =>
                          setOtel({
                            ...otel,
                            intervalSec: Number(e.target.value.replace(/\D/g, '')) || 60
                          })
                        }
                      />
                    </label>
                  </div>
                  <button type="button" className="btn primary sm" onClick={() => void saveOtel()}>
                    Save
                  </button>
                  {note('otel')}
                  {set?.otelError && (
                    <p className="prov-note err">Last export failed: {set.otelError}</p>
                  )}
                </>
              )}
            </section>

            <div className="dash-row">
              <button type="button" className="btn danger sm" onClick={() => void clear()}>
                Clear usage history
              </button>
              <span className="hint">Kept for 180 days otherwise.</span>
            </div>
          </>
        )}
      </div>
    </section>
  )
}
