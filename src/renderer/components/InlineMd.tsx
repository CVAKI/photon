import { Fragment } from 'react'
import { parseInline, type Inline } from '../markdown'

// Safe inline markdown: bold, italic, `code` and web links. No HTML is ever injected; links open in
// the system browser (the main process routes every new window there and blocks in-app navigation).
function render(nodes: Inline[]): React.ReactNode[] {
  return nodes.map((n, i) => {
    switch (n.t) {
      case 'text':
        return <Fragment key={i}>{n.v}</Fragment>
      case 'code':
        return <code key={i}>{n.v}</code>
      case 'bold':
        return <strong key={i}>{render(n.c)}</strong>
      case 'em':
        return <em key={i}>{render(n.c)}</em>
      case 'del':
        return <del key={i}>{render(n.c)}</del>
      case 'link':
        return (
          <a key={i} href={n.href} target="_blank" rel="noreferrer noopener" title={n.href}>
            {render(n.c)}
          </a>
        )
    }
  })
}

export function InlineMd({ text }: { text: string }): React.JSX.Element {
  return <>{render(parseInline(text))}</>
}
