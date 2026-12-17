import { parseBlocks } from '../markdown'
import { InlineMd } from './InlineMd'

// No HTML is ever injected: every block becomes a React element.
export function MarkdownView({ source }: { source: string }): React.JSX.Element {
  return (
    <div className="md-view">
      {parseBlocks(source).map((b, i) => {
        if (b.type === 'code') return <pre key={i}>{b.text}</pre>
        if (b.type === 'list') {
          const List = b.ordered ? 'ol' : 'ul'
          return (
            <List key={i}>
              {b.items.map((t, j) => (
                <li key={j}>
                  <InlineMd text={t} />
                </li>
              ))}
            </List>
          )
        }
        if (b.type === 'heading') {
          const Heading = b.level === 1 ? 'h2' : b.level === 2 ? 'h3' : 'h4'
          return (
            <Heading key={i}>
              <InlineMd text={b.text} />
            </Heading>
          )
        }
        return (
          <p key={i}>
            <InlineMd text={b.text} />
          </p>
        )
      })}
    </div>
  )
}
