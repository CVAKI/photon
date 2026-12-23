import { AGENT_LABELS } from '@shared/agents'
import { summarize, type ToolItem } from '../toolSummary'
import { LogoSpinner } from './LogoSpinner'
import { ToolCard } from './ToolCard'

/**
 * Consecutive tool calls under one line, like "Ran 2 commands, read 3 files". Closed until clicked;
 * each call inside is closed too. A single call is shown as just its own line.
 */
export function ToolGroup({ items }: { items: ToolItem[] }): React.JSX.Element {
  if (items.length === 1) return <ToolCard item={items[0]!} />
  const running = items.some((i) => i.status === 'running')
  const failed = items.filter((i) => i.status === 'error').length
  const agents = [...new Set(items.flatMap((i) => (i.agent ? [i.agent] : [])))]
  return (
    <details className={`tool-group${running ? ' running' : ''}${failed ? ' has-error' : ''}`}>
      <summary>
        <span className="tool-ico">
          {running ? (
            <LogoSpinner size={14} />
          ) : (
            <span className={failed ? 'dot bad' : 'dot good'} />
          )}
        </span>
        {agents.map((a) => (
          <span key={a} className="agent-tag">
            {AGENT_LABELS[a]}
          </span>
        ))}
        <span className="tool-name">{summarize(items)}</span>
        {failed > 0 && <span className="tool-fail">{failed} failed</span>}
        <span className="tool-count">{items.length}</span>
        <span className="chev" aria-hidden="true" />
      </summary>
      <div className="tool-list">
        {items.map((i) => (
          <ToolCard key={i.id} item={i} />
        ))}
      </div>
    </details>
  )
}
