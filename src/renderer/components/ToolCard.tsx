import { AGENT_LABELS } from '@shared/agents'
import type { ToolItem } from '../toolSummary'
import { preview, rowLabel } from '../toolSummary'
import { CopyButton } from './CopyButton'
import { LogoSpinner } from './LogoSpinner'
import { fmtElapsed, useElapsed } from '../useElapsed'

/** After this long a running command is probably waiting for something: say so. */
const SLOW_MS = 30_000

/** One tool call: a single line that opens on click to show the arguments and the output. */
export function ToolCard({ item }: { item: ToolItem }): React.JSX.Element {
  const running = item.status === 'running'
  const ms = useElapsed(item.startedAt, running, item.endedAt)
  const slow = running && ms !== null && ms >= SLOW_MS
  const time = ms === null ? '' : fmtElapsed(ms)
  const who = item.agent ? `${AGENT_LABELS[item.agent]}: ` : ''
  const copy = (): string =>
    [`${who}${item.name} [${item.status}${time ? ' · ' + time : ''}]`, item.args, item.output ?? '']
      .filter(Boolean)
      .join('\n')
  const hint = preview(item.args)
  return (
    <details className={`tool-row ${item.status}${slow ? ' slow' : ''}`}>
      <summary>
        <span className="tool-ico">
          {running ? <LogoSpinner size={13} /> : <span className="dot" />}
        </span>
        {item.agent && <span className="agent-tag">{AGENT_LABELS[item.agent]}</span>}
        <span className="tool-name">{rowLabel(item.name)}</span>
        {(item.name === 'run_linux' || item.name === 'run_command') && (
          <span className={'shell-chip ' + (item.name === 'run_linux' ? 'linux' : 'ps')}>
            {item.name === 'run_linux' ? '🐧 Linux' : '>_ PowerShell'}
          </span>
        )}
        {hint && <code className="tool-hint">{hint}</code>}
        <span className="tool-time">{running ? `running ${time}` : time}</span>
        <span className="chev" aria-hidden="true" />
      </summary>
      {slow && (
        <p className="slow-hint">No result yet: use Stop, or ask the agent to press Ctrl-C.</p>
      )}
      <div className="tool-body">
        <pre>{item.args}</pre>
        {item.output && <pre className="out">{item.output}</pre>}
        <CopyButton
          icon
          label="Copy"
          className="inline"
          title="Copy this tool call and its output"
          getText={copy}
        />
      </div>
    </details>
  )
}
