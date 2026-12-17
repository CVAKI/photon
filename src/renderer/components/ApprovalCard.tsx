import { useChat, type ChatItem } from '../store/chat'

type Approval = Extract<ChatItem, { kind: 'approval' }>

export function ApprovalCard({ item }: { item: Approval }): React.JSX.Element {
  const decide = useChat((s) => s.decide)
  return (
    <div className="card approval">
      <div className="title">Approval needed</div>
      <code>{item.action}</code>
      <p className="muted">{item.reason}</p>
      {item.decision ? (
        <div className="muted">Decision: {item.decision}</div>
      ) : (
        <div className="row">
          <button className="btn primary" onClick={() => decide(item.id, 'approve')}>
            Approve
          </button>
          <button className="btn" onClick={() => decide(item.id, 'always')}>
            Always allow
          </button>
          <button className="btn danger" onClick={() => decide(item.id, 'deny')}>
            Deny
          </button>
        </div>
      )}
    </div>
  )
}
