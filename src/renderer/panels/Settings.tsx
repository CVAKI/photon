import { useEffect } from 'react'
import { STEPS } from '@shared/safety'
import { useSafety } from '../store/safety'
import { useUi } from '../store/ui'
import { PanelHead } from '../components/PanelHead'
import { useWorkspace } from '../store/workspace'
import { WorkspaceBar } from '../components/WorkspaceBar'
import { McpSettings } from '../components/McpSettings'
import { SafetySettings } from '../components/SafetySettings'

export function Settings(): React.JSX.Element {
  const { info, error, load, allow, remove } = useWorkspace()
  const { maxSteps, setSteps } = useSafety()
  const { rightClickPaste, setRightClickPaste } = useUi()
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
        <h3>Agent steps</h3>
        <p className="hint">
          How many steps the agent may take for one message, from {STEPS.min} to {STEPS.max}. When it
          stops there, you can press Continue.
        </p>
        <input
          key={maxSteps}
          type="number"
          min={STEPS.min}
          max={STEPS.max}
          defaultValue={maxSteps}
          aria-label="Step limit"
          className="step-input"
          onBlur={(e) => {
            const n = Number(e.target.value)
            if (n && n !== maxSteps) void setSteps(n)
            else e.target.value = String(maxSteps)
          }}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
        <h3>Mouse</h3>
        <label className="review-switch">
          <input
            type="checkbox"
            checked={rightClickPaste}
            onChange={(e) => setRightClickPaste(e.target.checked)}
          />
          <span>Right-click to copy the selected text, or paste when nothing is selected</span>
        </label>
        <SafetySettings />
        <McpSettings />
      </div>
    </section>
  )
}
