import { LinuxSetup } from '../components/LinuxSetup'
import { useCallback, useEffect, useState } from 'react'
import type { InstalledTool, ToolsState } from '@shared/tools'
import { PanelHead } from '../components/PanelHead'
import { Icon } from '../components/icons'

const SOURCE_LABEL: Record<InstalledTool['source'], string> = {
  npm: 'npm',
  pypi: 'pip',
  winget: 'winget',
  github: 'git'
}

export function Tools(): React.JSX.Element {
  const [state, setState] = useState<ToolsState | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [token, setToken] = useState('')

  const refresh = useCallback(async () => {
    const t = window.photon?.tools
    if (t) setState(await t.state())
  }, [])

  useEffect(() => {
    const first = setTimeout(() => void refresh(), 0)
    const timer = setInterval(() => void refresh(), 3000)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [refresh])

  const act = async (t: InstalledTool, what: 'update' | 'uninstall'): Promise<void> => {
    if (
      what === 'uninstall' &&
      !window.confirm(
        t.source === 'winget'
          ? `Uninstall ${t.name} with winget?`
          : `Delete ${t.name} and its folder?\n${t.dir}`
      )
    )
      return
    setBusy(t.id)
    setMessage('')
    const r = await window.photon!.tools[what](t.id)
    setBusy(null)
    setMessage(r.ok ? (r.note ?? '') : r.error)
    await refresh()
  }

  const saveToken = async (clear: boolean): Promise<void> => {
    const r = await window.photon!.tools.setGithubToken(clear ? null : token)
    setMessage(r.ok ? '' : r.error)
    if (r.ok) setToken('')
    await refresh()
  }

  return (
    <section className="toolpanel">
      <PanelHead title="Tools">
        <div className="sp" />
        <button
          type="button"
          className="tb-btn sm"
          title="Open the tools folder"
          aria-label="Open the tools folder"
          onClick={() => void window.photon?.tools.openFolder()}
        >
          <Icon name="folder" />
        </button>
        <button
          type="button"
          className="tb-btn sm"
          title="Refresh"
          aria-label="Refresh"
          onClick={() => void refresh()}
        >
          <Icon name="refresh" />
        </button>
      </PanelHead>
      <div className="panel-body tools-body">
        <p className="hint">
          When the agent needs a tool it does not have, it searches GitHub, npm, PyPI and winget,
          shows you the evidence and asks before it installs anything.
        </p>
        {message && <pre className="tool-msg">{message}</pre>}
        {state && state.tools.length === 0 && (
          <p className="hint">
            Nothing installed yet. Ask the agent for a tool, for example “I need a HEIC to JPG
            converter”.
          </p>
        )}
        <ul className="tool-list">
          {state?.tools.map((t) => (
            <li key={t.id} className="tool-row">
              <div className="tool-main">
                <div className="tool-title">
                  <span className="tool-name">{t.name}</span>
                  <span className="tool-ver">{t.version}</span>
                  <span className="tool-src">{SOURCE_LABEL[t.source]}</span>
                  <span className={'tool-badge ' + (t.verified ? 'ok' : 'bad')}>
                    {t.verified ? 'verified' : 'not verified'}
                  </span>
                  {t.systemWide && <span className="tool-badge bad">system-wide</span>}
                </div>
                <div className="tool-note" title={t.verifyNote}>
                  {t.verifyNote}
                </div>
                <div className="tool-path" title={t.run ?? t.dir}>
                  {t.run ?? t.dir ?? 'managed by winget'}
                </div>
              </div>
              <div className="tool-actions">
                <button
                  type="button"
                  className="tb-btn sm"
                  title="Update"
                  aria-label={`Update ${t.name}`}
                  disabled={busy !== null}
                  onClick={() => void act(t, 'update')}
                >
                  <Icon name="update" />
                </button>
                <button
                  type="button"
                  className="tb-btn sm"
                  title="Uninstall"
                  aria-label={`Uninstall ${t.name}`}
                  disabled={busy !== null}
                  onClick={() => void act(t, 'uninstall')}
                >
                  <Icon name="trash" />
                </button>
              </div>
            </li>
          ))}
        </ul>
        {busy && <p className="hint">Working… the command runs in the Agent terminal.</p>}
        <LinuxSetup />
        <div className="tool-token">
          <label htmlFor="gh-token">GitHub token (optional)</label>
          <p className="hint">
            Without a token GitHub allows about 60 searches an hour. A token with no permissions is
            enough. It is stored encrypted.
          </p>
          <div className="row">
            <input
              id="gh-token"
              type="password"
              value={token}
              placeholder={state?.githubToken ? 'A token is saved' : 'ghp_…'}
              onChange={(e) => setToken(e.target.value)}
            />
            <button
              type="button"
              className="btn"
              disabled={!token.trim()}
              onClick={() => void saveToken(false)}
            >
              Save
            </button>
            {state?.githubToken && (
              <button type="button" className="btn ghost" onClick={() => void saveToken(true)}>
                Remove
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
