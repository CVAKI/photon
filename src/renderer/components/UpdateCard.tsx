import { useEffect, useState } from 'react'
import type { UpdateState } from '../../shared/update'
import logo from '../assets/logo.png'

const TEXT: Record<UpdateState['phase'], [string, string]> = {
  available: ['Update available', 'Download it now? You can keep working.'],
  downloading: ['Downloading update', 'You can keep working.'],
  ready: ['Ready to install', 'Photon will restart and running commands will stop.'],
  failed: ['Download failed', 'Check your connection and try again.']
}

/** A small card in the corner: it never covers the chat or takes the keyboard. */
export function UpdateCard(): React.JSX.Element | null {
  const [state, setState] = useState<UpdateState | null>(null)
  useEffect(() => {
    const api = window.photon?.update
    if (!api) return
    void api.get().then((s) => setState((now) => now ?? s))
    return api.onState(setState)
  }, [])

  if (!state) return null
  const [title, detail] = TEXT[state.phase]
  const act = window.photon!.update.act

  return (
    <aside className="update-card" role="status" aria-label="Update">
      <div className="update-head">
        <img src={logo} alt="" />
        <div>
          <strong>{title}</strong>
          <span className="update-ver">Version {state.version}</span>
        </div>
      </div>
      <p>{detail}</p>
      {state.phase === 'downloading' && (
        <div className="update-progress">
          <progress max={100} value={state.percent} aria-label="Download progress" />
          <span>{state.percent}%</span>
        </div>
      )}
      <div className="update-actions">
        <button type="button" className="btn" onClick={() => act('later')}>
          {state.phase === 'downloading' ? 'Hide' : 'Later'}
        </button>
        {state.phase !== 'downloading' && (
          <button
            type="button"
            className="btn primary"
            onClick={() => act(state.phase === 'ready' ? 'install' : 'download')}
          >
            {state.phase === 'ready'
              ? 'Restart and install'
              : state.phase === 'failed'
                ? 'Try again'
                : 'Download'}
          </button>
        )}
      </div>
    </aside>
  )
}
