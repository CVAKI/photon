import { useEffect } from 'react'
import { PanelHead } from '../components/PanelHead'
import { useWorkspace } from '../store/workspace'
import { WorkspaceBar } from '../components/WorkspaceBar'
import { SafetySettings } from '../components/SafetySettings'

export function Settings(): React.JSX.Element {
  const { info, error, load, allow, remove } = useWorkspace()
  useEffect(() => {
    void load()
  }, [load])
  return (
    <section className="toolpanel">
      <PanelHead title="Settings" />
      <div className="ws-settings">
        <h3>Workspace</h3>
        <p className="hint">The agent starts its commands here.</p>
        <div className="ws-row">
          <span className="ws-path" title={info?.root}>
            {info?.root}
          </span>
        </div>
        <WorkspaceBar />
        {info?.locked && (
          <p className="hint">PHOTON_WORKSPACE is set, so it replaces this choice at each start.</p>
        )}
        <h3>Other allowed folders</h3>
        <p className="hint">
          The agent may read and change files here. A terminal command that reaches outside the workspace and these folders asks for approval first.
        </p>
        {info?.allowed.map((f) => (
          <div className="ws-row" key={f}>
            <span className="ws-path">{f}</span>
            <button type="button" className="btn danger" onClick={() => void remove(f)}>
              Remove
            </button>
          </div>
        ))}
        <button type="button" className="btn" onClick={() => void allow()}>
          Add folder…
        </button>
        {error && <p className="hint">{error}</p>}
        <SafetySettings />
      </div>
    </section>
  )
}
