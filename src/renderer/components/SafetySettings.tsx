import { useEffect, useState } from 'react'
import { APPROVAL_MODES, type ApprovalMode, type AuditDecision } from '@shared/safety'
import { useSafety } from '../store/safety'

const MODES: Record<ApprovalMode, { name: string; text: string }> = {
  'ask-all': {
    name: 'Ask always',
    text: 'Every command and every file change asks first. Reading and searching do not.'
  },
  'ask-risky': {
    name: 'Ask for risky',
    text: 'Safe work runs on its own. Installs, downloads, deletes, anything outside the allowed folders and system changes ask first. The default.'
  },
  auto: {
    name: 'Auto',
    text: 'Risky work inside the allowed folders runs without asking. Installs, downloaded or hidden code, system changes and files outside the allowed folders still ask.'
  }
}

const DECISIONS: AuditDecision[] = [
  'approved',
  'always',
  'rule',
  'auto',
  'denied',
  'blocked',
  'stopped',
  'safe'
]

const when = (at: number): string =>
  new Date(at).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  })

export function SafetySettings(): React.JSX.Element {
  const {
    mode,
    reviewEdits,
    setReview,
    entries,
    filter,
    text,
    load,
    setMode,
    setFilter,
    setText,
    refreshAudit,
    clearAudit
  } = useSafety()
  const [sure, setSure] = useState(false)
  useEffect(() => {
    void load()
    const t = setInterval(() => void refreshAudit(), 4000)
    return () => clearInterval(t)
  }, [load, refreshAudit])
  return (
    <div className="safety">
      <h3>Safety</h3>
      <p className="hint">
        Some commands never run (formatting a drive, wiping system folders, turning Defender off),
        in every mode. For the rest, choose who decides.
      </p>
      <div className="mode-list" role="radiogroup" aria-label="Approval mode">
        {APPROVAL_MODES.map((m) => (
          <label key={m} className={'mode-opt' + (mode === m ? ' on' : '')}>
            <input
              type="radio"
              name="approval-mode"
              checked={mode === m}
              onChange={() => void setMode(m)}
            />
            <span className="mode-name">{MODES[m].name}</span>
            <span className="mode-text">{MODES[m].text}</span>
          </label>
        ))}
      </div>
      <label className="review-switch">
        <input
          type="checkbox"
          checked={reviewEdits}
          onChange={(e) => void setReview(e.target.checked)}
        />
        <span>Ask before every file edit and command, and let me pick which changes to keep</span>
      </label>
      <h3>Audit log</h3>
      <p className="hint">
        Every tool call, the risk it was given and what was decided. The newest 5000 are kept.
      </p>
      <div className="audit-tools">
        <input
          type="search"
          placeholder="Search the log"
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="Search the audit log"
        />
        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value as AuditDecision | '')}
          aria-label="Filter by decision"
        >
          <option value="">All decisions</option>
          {DECISIONS.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        <button type="button" className="btn sm" onClick={() => void refreshAudit()}>
          Refresh
        </button>
        {sure ? (
          <button
            type="button"
            className="btn sm danger"
            onClick={() => {
              setSure(false)
              void clearAudit()
            }}
          >
            Really clear
          </button>
        ) : (
          <button
            type="button"
            className="btn sm"
            onClick={() => setSure(true)}
            onBlur={() => setSure(false)}
          >
            Clear
          </button>
        )}
      </div>
      {entries.length === 0 ? (
        <p className="hint">Nothing logged yet.</p>
      ) : (
        <ul className="audit-list">
          {entries.map((e) => (
            <li key={e.id} className={'audit-row ' + e.decision}>
              <span className="audit-when">{when(e.at)}</span>
              <span className={'audit-dec ' + e.decision}>{e.decision}</span>
              <span className="audit-tool">{e.tool}</span>
              <code className="audit-action" title={e.action}>
                {e.action}
              </code>
              <span className="audit-detail">
                {e.tier !== 'safe' ? `${e.tier} · ${e.category}` : e.category}
                {e.ok === false ? ' · failed' : ''}
                {e.detail && e.decision !== 'safe' ? ` · ${e.detail}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
