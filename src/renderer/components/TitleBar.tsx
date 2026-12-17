import { useEffect, useState } from 'react'
import { Icon } from './icons'
import logo from '../assets/logo.png'
import { useUi } from '../store/ui'
import { useChat } from '../store/chat'
import { useProviders } from '../store/providers'
import { LogoSpinner } from './LogoSpinner'

export function TitleBar(): React.JSX.Element {
  const { theme, toggleTheme } = useUi()
  const win = window.photon?.win
  const [maximized, setMaximized] = useState(false)
  const busy = useChat((s) => s.busy)
  const hasModel = useProviders((s) => Object.values(s.defaults).some(Boolean))
  const state: 'busy' | 'ready' | 'nomodel' = busy ? 'busy' : hasModel ? 'ready' : 'nomodel'
  const label = { busy: 'Agent: working', ready: 'Agent: ready', nomodel: 'Agent: no model' }[state]
  const hint = {
    busy: 'The agent is working on your message. Press Stop in the chat to halt it.',
    ready: 'The agent is idle and has a model to answer with.',
    nomodel: 'Pick a default model in Providers so the agent can answer.'
  }[state]

  useEffect(() => {
    if (!win) return
    void win.isMaximized().then(setMaximized)
    return win.onState(setMaximized)
  }, [win])

  useEffect(() => {
    document.documentElement.classList.toggle('maximized', maximized)
  }, [maximized])

  return (
    <header className="titlebar">
      <img className="brand-logo" src={logo} alt="" width={24} height={24} />
      <span className="wordmark">
        Phot<span className="gamma">(γ)</span>n
      </span>
      <span className="brand-ver">v{window.photon?.version ?? '0.1.0'}</span>
      <div className="sp" />
      <span className="tb-run" title={hint} role="status" aria-live="polite">
        {state === 'busy' ? (
          <LogoSpinner size={16} />
        ) : (
          <span className={`status-dot ${state === 'ready' ? '' : 'warn'}`} />
        )}
        {label}
      </span>
      <button
        type="button"
        className="tb-btn"
        title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        aria-label="Switch theme"
        onClick={toggleTheme}
      >
        <Icon name={theme === 'dark' ? 'moon' : 'sun'} />
      </button>
      <span className="win-sep" aria-hidden="true" />
      <button
        type="button"
        className="tb-btn win-btn"
        title="Minimize"
        aria-label="Minimize"
        onClick={() => win?.minimize()}
      >
        <Icon name="min" />
      </button>
      <button
        type="button"
        className="tb-btn win-btn"
        title={maximized ? 'Restore' : 'Maximize'}
        aria-label={maximized ? 'Restore' : 'Maximize'}
        onClick={() => void win?.toggleMaximize().then(setMaximized)}
      >
        <Icon name={maximized ? 'restore' : 'max'} />
      </button>
      <button
        type="button"
        className="tb-btn win-btn win-close"
        title="Close"
        aria-label="Close"
        onClick={() => win?.close()}
      >
        <Icon name="close" />
      </button>
    </header>
  )
}
