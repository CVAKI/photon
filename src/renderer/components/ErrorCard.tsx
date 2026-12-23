import { CopyButton } from './CopyButton'

/** First sentence = title, the rest = detail. Long links are shortened (the full text is still copyable). */
export function splitError(text: string): { title: string; detail: string } {
  const t = text.trim()
  const m = /^(.{3,90}?[.!?])\s+(\S[\s\S]*)$/.exec(t)
  if (m) return { title: m[1]!.replace(/[.]$/, ''), detail: m[2]! }
  return t.length <= 90
    ? { title: t.replace(/[.]$/, ''), detail: '' }
    : { title: 'Something went wrong', detail: t }
}

function shortUrl(u: string): string {
  try {
    const x = new URL(u)
    return x.host + (x.pathname === '/' ? '' : x.pathname)
  } catch {
    return u
  }
}

function Detail({ text }: { text: string }): React.JSX.Element {
  const parts = text.split(/(https?:\/\/\S+)/g)
  return (
    <>
      {parts.map((p, i) =>
        /^https?:\/\//.test(p) ? (
          <code key={i} className="err-url" title={p}>
            {shortUrl(p.replace(/[.,)]+$/, ''))}
          </code>
        ) : (
          <span key={i}>{p}</span>
        )
      )}
    </>
  )
}

export function ErrorCard({ text }: { text: string }): React.JSX.Element {
  const { title, detail } = splitError(text)
  return (
    <div className="err-card" role="alert">
      <span className="err-icon" aria-hidden="true">
        !
      </span>
      <div className="err-main">
        <div className="err-title">{title}</div>
        {detail && (
          <div className="err-detail">
            <Detail text={detail} />
          </div>
        )}
      </div>
      <CopyButton icon label="Copy error" title="Copy the full error" getText={() => text} />
    </div>
  )
}
