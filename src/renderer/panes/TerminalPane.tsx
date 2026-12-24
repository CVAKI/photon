import { useEffect, useState } from 'react'
import { useLinuxScreen } from './useLinuxScreen'
import { LinuxText } from './LinuxText'
import { useTerminals } from '../store/terminals'
import { TerminalView } from './TerminalView'
import { CopyButton } from '../components/CopyButton'
import { Icon } from '../components/icons'
import { clearTerminal, getTerminalText } from '../transcript'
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
  const screen = useLinuxScreen()
  // The agent decides which shell shows. Your click holds only until its next command.
  const [picked, setPicked] = useState<boolean | null>(null)
  const commands = useChat(
    (c) =>
      c.items.filter(
        (i) => i.kind === 'tool' && (i.name === 'run_command' || i.name === 'run_linux')
      ).length
  )
  useEffect(() => setPicked(null), [commands, screen.running])
  const linux = { on: screen.running || (picked ?? screen.on), text: screen.text }
  // copy and clear act on the shell you are looking at
  const showingLinux = linux.on && !!tabs.find((t) => t.id === activeId)?.agent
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
            {t.job && <span className="badge">{t.job}</span>}
            {t.agent && !t.job && (
              <button
                type="button"
                className={'badge shell-switch' + (linux.on ? ' linux' : '')}
                title={linux.on ? 'Show PowerShell' : 'Show the Linux output'}
                onClick={() => setPicked(!linux.on)}
              >
                {linux.on ? 'linux' : 'powershell'}
              </button>
            )}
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
          label={showingLinux ? 'Copy Linux output' : 'Copy terminal'}
          title={
            showingLinux ? 'Copy the Linux output' : "Copy this terminal's whole scrollback as text"
          }
          getText={() => {
            if (showingLinux) return linux.text || undefined
            const { tabs: ts, activeId: id } = useTerminals.getState()
            const tab = ts.find((t) => t.id === id)
            const text = id ? getTerminalText(id) : undefined
            return text
              ? `# Terminal: ${tab?.title ?? id}${tab?.job ? ` (${tab.job})` : ''}\n\n${text}`
              : undefined
          }}
        />
        <button
          type="button"
          className="tb-btn sm copy-icon"
          aria-label="Clear"
          title={showingLinux ? 'Clear the Linux output' : 'Clear this terminal'}
          onClick={() => {
            if (showingLinux) void window.photon?.linux.clear()
            else if (activeId) clearTerminal(activeId)
          }}
        >
          <Icon name="trash" />
        </button>
      </div>
      <div className="term-body">
        {error && tabs.length === 0 && <pre className="term-error">{error}</pre>}
        {tabs.map((t) => (
          <TerminalView key={t.id} id={t.id} active={t.id === activeId} />
        ))}
        {linux.on && tabs.find((t) => t.id === activeId)?.agent && (
          <div className="linux-screen">
            <pre>{linux.text ? <LinuxText text={linux.text} /> : 'No Linux output yet.'}</pre>
          </div>
        )}
      </div>
    </section>
  )
}
