import { describeNotice } from '../notice'
import { Icon } from './icons'

/** A quiet one-line status in the chat. Memory details open on click. */
export function Notice({ text }: { text: string }): React.JSX.Element {
  const v = describeNotice(text)
  if (v.kind === 'memory-used') {
    return (
      <details className="chip memory">
        <summary>
          <Icon name="memory" />
          <span>{v.label}</span>
          <Icon name="caret" className="chip-caret" />
        </summary>
        <ul>
          {v.items.map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ul>
      </details>
    )
  }
  const icon = v.kind === 'memory' ? 'memory' : v.kind === 'web' ? 'globe' : 'info'
  return (
    <div className={`chip ${v.kind}`}>
      <Icon name={icon} />
      <span>{v.text}</span>
    </div>
  )
}
