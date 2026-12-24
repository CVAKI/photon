import type { ChatItem } from '../store/chat'

export function VerifyCard({
  item
}: {
  item: Extract<ChatItem, { kind: 'verify' }>
}): React.JSX.Element {
  const allOk = item.results.every((r) => r.ok)
  return (
    <div className={`verify-card ${allOk ? 'ok' : 'bad'}`}>
      <div className="verify-head">
        Checks (round {item.round}): {item.results.filter((r) => r.ok).length}/
        {item.results.length} passed
      </div>
      {item.results.map((r) => (
        <details key={r.name} open={!r.ok}>
          <summary>
            {r.ok ? '✓' : '✗'} {r.name} — <code>{r.command}</code>
          </summary>
          <pre>{r.summary}</pre>
        </details>
      ))}
    </div>
  )
}
