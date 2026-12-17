import { useEffect } from 'react'
import { useTerminals } from '../store/terminals'
import { TerminalView } from './TerminalView'
import { CopyButton } from '../components/CopyButton'
import { Icon } from '../components/icons'
import { getTerminalText } from '../transcript'
import { useChat } from '../store/chat'
import { LogoSpinner } from '../components/LogoSpinner'
import { STATE_LABEL, agentTabState, tabState, type TabState } from '../termStatus'

function StateMark({ state }: { state: TabState }): React.JSX.Element | null {
  if (state === 'idle') return null
  return (
    <span
      className={`tab-state ${state}`}
      title={STATE_LABEL[state]}
      aria-label={STATE_LABEL[state]}
    >
      {state === 'running' ? <LogoSpinner size={13} /> : state === 'pass' ? '✓' : '✕'}
    </span>
  )
}

export function TerminalPane(): React.JSX.Element {
  const { tabs, activeId, error, boot, closeTab, setActive } = useTerminals()
  const agentState = agentTabState(useChat((s) => s.items))

  useEffect(() => {
    void boot()
  }, [boot])

  return (
    <section className="toolpanel">
      <div className="tp-head term-tabs">
        {tabs.map((t) => (
          <div
            key={t.id}
            className={`term-tab${t.id === activeId ? ' on' : ''}${t.exited ? ' exited' : ''}`}
            onClick={() => setActive(t.id)}
          >
            <span>{t.title}</span>
            <StateMark state={tabState(t, agentState)} />
            {t.agent && <span className="badge">{t.job ? t.job : 'agent'}</span>}
            {(!t.agent || t.job) && (
              <button
                className="tab-x"
                title="Close terminal"
                aria-label={`Close ${t.title}`}
                onClick={(e) => {
                  e.stopPropagation()
                  closeTab(t.id)
                }}
              >
                <Icon name="close" />
              </button>
            )}
          </div>
        ))}
        <div className="sp" />
        <CopyButton
          icon
          label="Copy terminal"
          title="Copy this terminal's whole scrollback as text"
          getText={() => {
            const { tabs: ts, activeId: id } = useTerminals.getState()
            const tab = ts.find((t) => t.id === id)
            const text = id ? getTerminalText(id) : undefined
            return text
              ? `# Terminal: ${tab?.title ?? id}${tab?.job ? ` (${tab.job})` : ''}\n\n${text}`
              : undefined
          }}
        />
      </div>
      <div className="term-body">
        {error && tabs.length === 0 && <pre className="term-error">{error}</pre>}
        {tabs.map((t) => (
          <TerminalView key={t.id} id={t.id} active={t.id === activeId} />
        ))}
      </div>
    </section>
  )
}
