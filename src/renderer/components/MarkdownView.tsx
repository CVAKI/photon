import { parseBlocks, type Block } from '../markdown'
import { CopyButton } from './CopyButton'
import { InlineMd } from './InlineMd'

const Caret = (): React.JSX.Element => <span className="caret" />

function Blocks({
  blocks,
  caret
}: {
  blocks: Block[]
  /** Show the typing caret at the end of the last block that can hold it. */
  caret: boolean
}): React.JSX.Element {
  return (
    <>
      {blocks.map((b, i) => {
        const tail = caret && i === blocks.length - 1
        switch (b.type) {
          case 'code':
            return (
              <div key={i} className="md-code">
                <div className="md-code-head">
                  <span>{b.lang ?? 'text'}</span>
                  <CopyButton icon label="Copy code" getText={() => b.text} />
                </div>
                <pre>{b.text}</pre>
                {tail && <Caret />}
              </div>
            )
          case 'list': {
            const List = b.ordered ? 'ol' : 'ul'
            return (
              <List key={i} start={b.start}>
                {b.items.map((t, j) => (
                  <li
                    key={j}
                    style={b.depths?.[j] ? { marginLeft: `${b.depths[j]! * 1.25}em` } : undefined}
                  >
                    <InlineMd text={t} />
                    {tail && j === b.items.length - 1 && <Caret />}
                  </li>
                ))}
              </List>
            )
          }
          case 'heading': {
            const Heading = b.level === 1 ? 'h2' : b.level === 2 ? 'h3' : 'h4'
            return (
              <Heading key={i}>
                <InlineMd text={b.text} />
                {tail && <Caret />}
              </Heading>
            )
          }
          case 'table':
            return (
              <div key={i} className="md-table-wrap">
                <table>
                  <thead>
                    <tr>
                      {b.head.map((c, j) => (
                        <th key={j} style={{ textAlign: b.align[j] ?? undefined }}>
                          <InlineMd text={c} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, j) => (
                      <tr key={j}>
                        {b.head.map((_, k) => (
                          <td key={k} style={{ textAlign: b.align[k] ?? undefined }}>
                            <InlineMd text={r[k] ?? ''} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {tail && <Caret />}
              </div>
            )
          case 'quote':
            return (
              <blockquote key={i}>
                <Blocks blocks={b.blocks} caret={tail} />
              </blockquote>
            )
          case 'hr':
            return <hr key={i} />
          default:
            return (
              <p key={i}>
                <InlineMd text={b.text} />
                {tail && <Caret />}
              </p>
            )
        }
      })}
    </>
  )
}

// No HTML is ever injected: every block becomes a React element.
export function MarkdownView({
  source,
  chat = false,
  caret = false
}: {
  source: string
  /** Chat replies: keep line breaks, flow with the message instead of filling a panel. */
  chat?: boolean
  caret?: boolean
}): React.JSX.Element {
  const blocks = parseBlocks(source, { breaks: chat })
  return (
    <div className={chat ? 'md-view md-chat' : 'md-view'}>
      <Blocks blocks={blocks} caret={caret && blocks.length > 0} />
      {caret && blocks.length === 0 && <Caret />}
    </div>
  )
}
