import { ModelRoles } from '../components/ModelRoles'
import { useEffect, useMemo, useState } from 'react'
import {
  PROVIDER_IDS,
  PROVIDER_LABELS,
  STRATEGIES,
  STRATEGY_LABELS,
  type KeyInfo,
  type ModelInfo,
  type ProviderId,
  type Strategy
} from '@shared/providers'
import { PanelHead } from '../components/PanelHead'
import { useProviders } from '../store/providers'

const SHOW_MAX = 200

function fmtCtx(n?: number): string {
  if (!n) return ''
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)}M ctx`
  if (n >= 1000) return `${Math.round(n / 1000)}K ctx`
  return `${n} ctx`
}

function ago(ms: number): string {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return `${Math.round(s / 86400)} d ago`
}

const KEY_HINTS: Record<Exclude<ProviderId, 'ollama'>, string> = {
  anthropic: 'sk-ant-…',
  openai: 'sk-…',
  openrouter: 'sk-or-…',
  groq: 'gsk_…',
  venice: 'Venice API key'
}

function ModelRow({
  m,
  selected,
  onPick
}: {
  m: ModelInfo
  selected: boolean
  onPick: () => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      className={'prov-model' + (selected ? ' sel' : '')}
      onClick={onPick}
      title={m.id}
    >
      <span className="pm-main">
        <span className="pm-id">{m.id}</span>
        {m.name && m.name !== m.id && <span className="pm-name">{m.name}</span>}
      </span>
      <span className="pm-badges">
        {m.tools === true && <span className="badge ok">tools</span>}
        {m.tools === false && <span className="badge no">no tools</span>}
        {m.vision && <span className="badge">vision</span>}
        {m.contextWindow && <span className="badge dim">{fmtCtx(m.contextWindow)}</span>}
        {selected && <span className="badge acc">default</span>}
      </span>
    </button>
  )
}

function fmtTok(n: number): string {
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)}M`
  if (n >= 1000) return `${+(n / 1000).toFixed(1)}K`
  return String(n)
}

/** Strategy, priority order, budgets, usage and last error of this provider's keys (FR-KEY-1, 2, 7). */
function KeySettings({ keys }: { keys: KeyInfo[] }): React.JSX.Element {
  const { strategy, setStrategy, setBudget, moveKey } = useProviders()
  return (
    <details className="prov-keyset">
      <summary>Key settings: order, budgets, usage</summary>
      <label className="prov-check">
        Key choice
        <select
          className="prov-input narrow"
          value={strategy}
          onChange={(e) => void setStrategy(e.target.value as Strategy)}
        >
          {STRATEGIES.map((s) => (
            <option key={s} value={s}>
              {STRATEGY_LABELS[s]}
            </option>
          ))}
        </select>
      </label>
      {keys.map((k, i) => (
        <div className="ks-row" key={k.keyId}>
          <span className="pk-label">{k.label}</span>
          <span className={'badge ' + (k.state === 'healthy' ? 'ok' : 'st-' + k.state)}>
            {k.state}
          </span>
          <span className="hint">
            {fmtTok(k.usedTokens)} tokens{k.budget ? ` of ${fmtTok(k.budget)}` : ''}
          </span>
          <span className="sp" />
          <input
            className="prov-input ks-budget"
            type="number"
            min={0}
            placeholder="budget (tokens)"
            defaultValue={k.budget ?? ''}
            key={k.keyId + ':' + (k.budget ?? '')}
            aria-label={`Token budget for ${k.label}`}
            onBlur={(e) => {
              const v = e.target.value.trim()
              const n = v === '' ? null : Math.max(0, Math.floor(Number(v)))
              if (n !== (k.budget ?? null) && (n === null || Number.isFinite(n)))
                void setBudget(k.keyId, n)
            }}
          />
          <button
            type="button"
            className="btn ghost sm"
            disabled={i === 0}
            onClick={() => void moveKey(k.keyId, 'up')}
            aria-label="Move up"
          >
            ↑
          </button>
          <button
            type="button"
            className="btn ghost sm"
            disabled={i === keys.length - 1}
            onClick={() => void moveKey(k.keyId, 'down')}
            aria-label="Move down"
          >
            ↓
          </button>
          {k.lastError && <span className="ks-err">{k.lastError}</span>}
        </div>
      ))}
    </details>
  )
}

function FallbackChain(): React.JSX.Element {
  const { chain, setChain, defaults, keys } = useProviders()
  const usable = PROVIDER_IDS.filter(
    (id) => defaults[id] && (id === 'ollama' || keys.some((k) => k.provider === id))
  )
  const addable = usable.filter((id) => !chain.some((c) => c.provider === id))
  const move = (i: number, d: -1 | 1): void => {
    const next = [...chain]
    const j = i + d
    if (j < 0 || j >= next.length) return
    const a = next[i]
    const b = next[j]
    if (!a || !b) return
    next[i] = b
    next[j] = a
    void setChain(next)
  }
  return (
    <div className="prov-chain">
      <h3 className="prov-h">Fallback chain</h3>
      <p className="hint">
        If every key of a provider fails, the next one below answers. Uses each provider&apos;s
        default model.
      </p>
      {chain.length === 0 && <p className="hint">Empty: only the chosen provider is used.</p>}
      {chain.map((c, i) => (
        <div className="prov-key" key={c.provider}>
          <span className="pk-label">{i + 1}</span>
          <span>{PROVIDER_LABELS[c.provider]}</span>
          <span className="pk-mask">{c.model}</span>
          <span className="sp" />
          <button
            type="button"
            className="btn ghost sm"
            disabled={i === 0}
            onClick={() => move(i, -1)}
          >
            ↑
          </button>
          <button
            type="button"
            className="btn ghost sm"
            disabled={i === chain.length - 1}
            onClick={() => move(i, 1)}
          >
            ↓
          </button>
          <button
            type="button"
            className="btn ghost sm"
            onClick={() => void setChain(chain.filter((x) => x.provider !== c.provider))}
          >
            Remove
          </button>
        </div>
      ))}
      {addable.length > 0 && (
        <div className="prov-form">
          {addable.map((id) => (
            <button
              key={id}
              type="button"
              className="btn ghost sm"
              onClick={() => void setChain([...chain, { provider: id, model: defaults[id]! }])}
            >
              + {PROVIDER_LABELS[id]}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function Providers(): React.JSX.Element {
  const st = useProviders()
  const { selected, keys, models, defaults, loading, error } = st
  const [label, setLabel] = useState('')
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const [query, setQuery] = useState('')
  const [onlyTools, setOnlyTools] = useState(true)
  const [confirming, setConfirming] = useState<string | null>(null)
  const [probing, setProbing] = useState(false)
  const [probe, setProbe] = useState<{ passed: boolean; text: string } | null>(null)
  const hasApi = !!window.photon?.provider

  useEffect(() => {
    void st.init()
  }, [])

  // switching provider resets the form and the search
  useEffect(() => {
    setSecret('')
    setNote(null)
    setQuery('')
    setConfirming(null)
    setProbe(null)
  }, [selected])

  const myKeys = keys.filter((k) => k.provider === selected)
  const reply = models[selected]
  const isLocal = selected === 'ollama'

  const filtered = useMemo(() => {
    const all = reply?.models ?? []
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
    return all.filter((m) => {
      if (onlyTools && m.tools === false) return false
      const hay = (m.id + ' ' + (m.name ?? '')).toLowerCase()
      return terms.every((t) => hay.includes(t))
    })
  }, [reply, query, onlyTools])

  const runProbe = async (): Promise<void> => {
    const model = defaults[selected]
    if (!model || !window.photon?.provider) return
    setProbing(true)
    setProbe(null)
    const r = await window.photon.provider.probe(selected, model)
    setProbing(false)
    setProbe(
      r.ok
        ? { passed: r.passed, text: `${r.report}\n(${(r.ms / 1000).toFixed(1)}s)` }
        : { passed: false, text: r.error }
    )
  }

  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (isLocal || busy) return
    setBusy(true)
    setNote(null)
    const r = await st.saveKey(
      selected as Exclude<ProviderId, 'ollama'>,
      label.trim() || `Key ${myKeys.length + 1}`,
      secret.trim()
    )
    setBusy(false)
    if (r.ok) {
      setSecret('')
      setLabel('')
      setNote({
        ok: true,
        text: `Key verified and saved. ${r.count} model${r.count === 1 ? '' : 's'} found.`
      })
    } else {
      setNote({ ok: false, text: r.error })
    }
  }

  return (
    <section className="toolpanel">
      <PanelHead title="Providers" />
      <div className="prov-body">
        {!hasApi && <p className="prov-warn">Providers only work in the Phot(γ)n desktop app.</p>}

        <div className="prov-chips" role="tablist" aria-label="Provider">
          {PROVIDER_IDS.map((id) => {
            const has = keys.some((k) => k.provider === id)
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={id === selected}
                className={'prov-chip' + (id === selected ? ' sel' : '')}
                onClick={() => st.select(id)}
              >
                <span
                  className={'dot' + (has || (id === 'ollama' && models.ollama) ? ' on' : '')}
                />
                {PROVIDER_LABELS[id]}
              </button>
            )
          })}
        </div>

        <div className="prov-scroll">
          <h3 className="prov-h">{isLocal ? 'Local server' : 'API keys'}</h3>
          {isLocal ? (
            <p className="hint">
              No key needed. Start Ollama (<code>ollama serve</code>) and press Detect to list the
              models you have pulled.
            </p>
          ) : (
            <>
              {myKeys.length === 0 && (
                <p className="hint">
                  No key saved yet. Paste one below; it is checked with {PROVIDER_LABELS[selected]}{' '}
                  first.
                </p>
              )}
              <div className={'prov-keys' + (myKeys.length > 2 ? ' many' : '')}>
                {myKeys.map((k) => (
                  <div
                    className={'prov-key' + (confirming === k.keyId ? ' confirm' : '')}
                    key={k.keyId}
                  >
                    <span className="pk-label">{k.label}</span>
                    <span className="pk-mask">{k.masked}</span>
                    {k.state !== 'healthy' && (
                      <span className={'badge st-' + k.state} title={k.lastError ?? k.state}>
                        {k.state}
                      </span>
                    )}
                    <span className="sp" />
                    {k.state !== 'healthy' && (
                      <button
                        type="button"
                        className="btn ghost sm"
                        title="Try this key again"
                        onClick={() => void st.reviveKey(k.keyId)}
                      >
                        Revive
                      </button>
                    )}
                    {confirming === k.keyId ? (
                      <>
                        <button
                          type="button"
                          className="btn danger sm"
                          onClick={() => void st.deleteKey(k.keyId).then(() => setConfirming(null))}
                        >
                          Remove key
                        </button>
                        <button
                          type="button"
                          className="btn ghost sm"
                          onClick={() => setConfirming(null)}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn ghost sm"
                        onClick={() => setConfirming(k.keyId)}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {myKeys.length > 0 && <KeySettings keys={myKeys} />}
              <form className="prov-form" onSubmit={(e) => void submit(e)}>
                <input
                  className="prov-input narrow"
                  placeholder={`Label (Key ${myKeys.length + 1})`}
                  value={label}
                  maxLength={60}
                  onChange={(e) => setLabel(e.target.value)}
                  aria-label="Key label"
                />
                <input
                  className="prov-input"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={KEY_HINTS[selected as Exclude<ProviderId, 'ollama'>]}
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  aria-label="API key"
                />
                <button
                  type="submit"
                  className="btn primary"
                  disabled={busy || secret.trim().length < 8 || !hasApi}
                >
                  {busy ? 'Checking…' : 'Verify & save'}
                </button>
              </form>
              {note && <p className={'prov-note ' + (note.ok ? 'ok' : 'err')}>{note.text}</p>}
            </>
          )}

          <div className="prov-mhead">
            <h3 className="prov-h">Models</h3>
            {reply && (
              <span className="hint">
                {reply.models.length} found · updated {ago(reply.fetchedAt)}
              </span>
            )}
            <span className="sp" />
            {(isLocal || myKeys.length > 0) && (
              <button
                type="button"
                className="btn ghost sm"
                disabled={!!loading[selected]}
                onClick={() => void st.loadModels(selected, true)}
              >
                {loading[selected] ? 'Loading…' : isLocal && !reply ? 'Detect' : 'Refresh'}
              </button>
            )}
          </div>

          {error[selected] && <p className="prov-note err">{error[selected]}</p>}

          {reply ? (
            <>
              <div className="prov-search">
                <input
                  className="prov-input"
                  placeholder="Search models…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label="Search models"
                />
                <label className="prov-check">
                  <input
                    type="checkbox"
                    checked={onlyTools}
                    onChange={(e) => setOnlyTools(e.target.checked)}
                  />
                  Hide models without tool support
                </label>
              </div>
              <div className="prov-models" role="listbox" aria-label="Models">
                {filtered.slice(0, SHOW_MAX).map((m) => (
                  <ModelRow
                    key={m.id}
                    m={m}
                    selected={defaults[selected] === m.id}
                    onPick={() => void st.setDefault(selected, m.id)}
                  />
                ))}
                {filtered.length === 0 && <p className="hint pad">No models match.</p>}
                {filtered.length > SHOW_MAX && (
                  <p className="hint pad">
                    Showing {SHOW_MAX} of {filtered.length}. Keep typing to narrow the list.
                  </p>
                )}
              </div>
              <div className="prov-default">
                <p className="hint">
                  Default for {PROVIDER_LABELS[selected]}:{' '}
                  {defaults[selected] ? (
                    <code>{defaults[selected]}</code>
                  ) : (
                    'not chosen yet (click a model)'
                  )}
                </p>
                <span className="sp" />
                <button
                  type="button"
                  className="btn ghost sm"
                  disabled={!defaults[selected] || probing}
                  onClick={() => void runProbe()}
                >
                  {probing ? 'Testing…' : 'Test tool calling'}
                </button>
              </div>
              <FallbackChain />
              <ModelRoles />
              {probe && (
                <pre className={'prov-note prov-probe ' + (probe.passed ? 'ok' : 'err')}>
                  {(probe.passed ? 'Tool calling works.\n' : 'Tool calling check failed.\n') +
                    probe.text}
                </pre>
              )}
            </>
          ) : (
            !error[selected] && (
              <p className="hint">
                {loading[selected]
                  ? 'Loading models…'
                  : isLocal
                    ? 'No models loaded yet.'
                    : 'Save a key to see its models.'}
              </p>
            )
          )}
        </div>
      </div>
    </section>
  )
}
