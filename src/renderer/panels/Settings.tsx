import { useEffect } from 'react'
import { PanelHead } from '../components/PanelHead'
import { useWorkspace } from '../store/workspace'

export function Settings(): React.JSX.Element {
  const { info, error, load, pick, allow, remove } = useWorkspace()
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
          <span className="ws-path">{info?.root}</span>
          <button type="button" className="btn" onClick={() => void pick()}>
            Change…
          </button>
        </div>
        {info?.locked && (
          <p className="hint">PHOTON_WORKSPACE is set, so it replaces this choice at each start.</p>
        )}
        <h3>Other allowed folders</h3>
        <p className="hint">
          The file tools can also use these. Terminal commands are not limited by this list.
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
      </div>
    </section>
  )
}
