import { PanelHead } from '../components/PanelHead'

export function Placeholder({ title, wo }: { title: string; wo: string }): React.JSX.Element {
  return (
    <section className="toolpanel">
      <PanelHead title={title} />
      <div className="placeholder">
        <h2>{title}</h2>
        <p className="hint">Coming in {wo}.</p>
      </div>
    </section>
  )
}
