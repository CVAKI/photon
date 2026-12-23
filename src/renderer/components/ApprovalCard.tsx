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
      <p className="approval-reason">{item.reason}</p>
      {open && (
        <div className="approval-buttons">
          <button type="button" className="btn primary" onClick={() => decide(item.id, 'approve')}>
            Approve once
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
