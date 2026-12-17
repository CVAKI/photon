import { Fragment } from 'react'

// Minimal, safe inline markdown for chat text: **bold** and `code`. No HTML is ever injected.
const TOKEN = /(\*\*[^*\n]+\*\*|`[^`\n]+`)/g

export function InlineMd({ text }: { text: string }): React.JSX.Element {
  const parts = text.split(TOKEN)
  return (
    <>
      {parts.map((p, i) => {
        if (p.length > 4 && p.startsWith('**') && p.endsWith('**'))
          return <strong key={i}>{p.slice(2, -2)}</strong>
        if (p.length > 2 && p.startsWith('`') && p.endsWith('`'))
          return <code key={i}>{p.slice(1, -1)}</code>
        return <Fragment key={i}>{p}</Fragment>
      })}
    </>
  )
}
