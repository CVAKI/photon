import { useEffect, useLayoutEffect, useState } from 'react'
import { Group, Panel, Separator, usePanelRef } from 'react-resizable-panels'
import { TitleBar } from './components/TitleBar'
import { NavRail } from './components/NavRail'
import { TerminalPane } from './panes/TerminalPane'
import { ChatPane } from './panes/ChatPane'
import { Providers } from './panels/Providers'
import { Settings } from './panels/Settings'
import { Skills } from './panels/Skills'
import { Tools } from './panels/Tools'
import { Memory } from './panels/Memory'
import { Dashboard } from './panels/Dashboard'
import { focusPane } from './focus'
import { onRightClick } from './rightClick'
import { useUi } from './store/ui'
import { useProviders } from './store/providers'
import { useChat } from './store/chat'
import { Onboarding } from './components/Onboarding'
import { UpdateCard } from './components/UpdateCard'

export function App(): React.JSX.Element {
  const { nav, theme, layout, setLayout, setNav } = useUi()
  const termPanel = usePanelRef()
  const [terminalOpen, setTerminalOpen] = useState(true)
  const toast = useProviders((s) => s.toast)
  const dismissToast = useProviders((s) => s.dismissToast)
  const initProviders = useProviders((s) => s.init)

  // listen for key / provider switches from the gateway from the start, not only when the panel is open
  const initChat = useChat((s) => s.init)
  useEffect(() => {
    void initProviders()
    initChat()
  }, [initProviders, initChat])

  // Apply the theme to <html> before children's effects run (the terminal reads the CSS variables).
  useLayoutEffect(() => {
    document.documentElement.dataset['theme'] = theme
  }, [theme])

  useEffect(() => {
    const onMenu = (e: MouseEvent): void => void onRightClick(e)
    window.addEventListener('contextmenu', onMenu)
    return () => window.removeEventListener('contextmenu', onMenu)
  }, [])

  const toggleTerminal = (): void => {
    const p = termPanel.current
    if (!p) return
    if (p.isCollapsed()) p.expand()
    else p.collapse()
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return
      if (e.key === '`') {
        e.preventDefault()
        if (termPanel.current?.isCollapsed()) termPanel.current.expand()
        setTimeout(() => focusPane('terminal'), 0)
      } else if (e.key.toLowerCase() === 'l') {
        e.preventDefault()
        setNav('chat')
        // wait a tick in case the chat pane was just mounted
        setTimeout(() => focusPane('chat'), 0)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setNav, termPanel])

  return (
    <div className="ide">
      <TitleBar />
      <div className="workspace">
        <NavRail terminalOpen={terminalOpen} onToggleTerminal={toggleTerminal} />
        <Group
          className="split"
          orientation="horizontal"
          defaultLayout={layout}
          onLayoutChanged={(l) => setLayout(l)}
        >
          <Panel
            id="terminal"
            panelRef={termPanel}
            defaultSize="45"
            minSize="22"
            collapsible
            collapsedSize="0"
            onResize={(s) => setTerminalOpen(s.asPercentage > 0)}
          >
            <TerminalPane />
          </Panel>
          <Separator className="gutter-v" />
          <Panel id="right" defaultSize="55" minSize="30">
            {nav === 'chat' ? (
              <ChatPane />
            ) : nav === 'providers' ? (
              <Providers />
            ) : nav === 'skills' ? (
              <Skills />
            ) : nav === 'memory' ? (
              <Memory />
            ) : nav === 'tools' ? (
              <Tools />
            ) : nav === 'dashboard' ? (
              <Dashboard />
            ) : (
              <Settings />
            )}
          </Panel>
        </Group>
      </div>
      <Onboarding />
      <UpdateCard />
      {toast && (
        <button type="button" className="toast" onClick={dismissToast} title="Dismiss">
          {toast}
        </button>
      )}
    </div>
  )
}
