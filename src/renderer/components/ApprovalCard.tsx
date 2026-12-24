import { useState } from 'react'
import { useChat, type ChatItem } from '../store/chat'
import { Icon } from './icons'

type Approval = Extract<ChatItem, { kind: 'approval' }>

const LABEL: Record<NonNullable<Approval['decision']>, string> = {
  approve: 'Approved once',
  always: 'Approved for this session',
  deny: 'Denied',
  stopped: 'Stopped before an answer'
}

const CATEGORY: Record<string, string> = {
  install: 'Install',
  download: 'Download',
  network: 'Internet',
  delete: 'Delete',
  'outside-workspace': 'Outside the workspace',
  sensitive: 'Private file',
  obfuscated: 'Hidden code',
  'dynamic-command': 'Computed command',
  'downloaded-code': 'Downloaded code',
  registry: 'Registry',
  service: 'Service',
  'unknown-program': 'Unknown program',
  'git-push': 'Git push',
  'git-destructive': 'Git',
  'file-write': 'File change'
}

/** A risky action waits here until the user answers. The agent is paused on the other side of this card. */
export function ApprovalCard({ item }: { item: Approval }): React.JSX.Element {
  const decide = useChat((s) => s.decide)
  const open = !item.decision
  const hunks = item.hunks
  const [off, setOff] = useState<number[]>([])
  const picked = hunks?.map((_, n) => n).filter((n) => !off.includes(n))
  return (
    <div
      className={'approval-card' + (open ? ' open' : ' done ' + item.decision)}
      role="group"
      aria-label="Approval needed"
    >
      <div className="approval-head">
        <Icon name="info" />
        <span className="approval-title">{open ? 'Approval needed' : LABEL[item.decision!]}</span>
        <span className="approval-tag">{CATEGORY[item.category] ?? item.category}</span>
      </div>
      <pre className="approval-action">{item.action}</pre>
      {hunks?.map((h, n) => (
        <div key={n} className="hunk">
          <label>
            <input
              type="checkbox"
              checked={!off.includes(n)}
              disabled={!open}
              onChange={() => setOff(off.includes(n) ? off.filter((x) => x !== n) : [...off, n])}
            />
            Change {n + 1} of {hunks.length}
            {h.above.trim() && <code> after: {h.above.trim()}</code>}
          </label>
          <div className="hunk-sides">
            <pre className="del">{h.old.join('\n') || '(nothing)'}</pre>
            <pre className="add">{h.new.join('\n') || '(removed)'}</pre>
          </div>
        </div>
      ))}
      {item.diff && !hunks && (
        <pre className="review-diff">
          {item.diff.split('\n').map((l, n) => (
            <div key={n} className={l.startsWith('+') ? 'add' : l.startsWith('-') ? 'del' : ''}>
              {l || ' '}
            </div>
          ))}
        </pre>
      )}
      <p className="approval-reason">{item.reason}</p>
      {open && (
        <div className="approval-buttons">
          <button
            type="button"
            className="btn primary"
            disabled={picked?.length === 0}
            onClick={() => decide(item.id, 'approve', picked)}
          >
            {picked ? `Apply ${picked.length} of ${hunks!.length}` : 'Approve once'}
          </button>
          {item.canAlways && (
            <button type="button" className="btn" onClick={() => decide(item.id, 'always')}>
              Always for this session
            </button>
          )}
          <button type="button" className="btn danger" onClick={() => decide(item.id, 'deny')}>
            Deny
          </button>
        </div>
      )}
    </div>
  )
}
