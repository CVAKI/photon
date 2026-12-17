import { useEffect, useRef, useState } from 'react'
import { copyText } from '../transcript'
import { Icon } from './icons'

/** Copies whatever `getText` returns and says so for a moment ("Copied" / "Nothing to copy" / "Copy failed"). */
export function CopyButton({
  getText,
  label = 'Copy all',
  title,
  className = '',
  icon = false
}: {
  getText: () => string | undefined
  label?: string
  title?: string
  className?: string
  /** Small icon-only button; the label becomes the tooltip. */
  icon?: boolean
}): React.JSX.Element {
  const [msg, setMsg] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    []
  )

  const onClick = (e: React.MouseEvent): void => {
    e.preventDefault() // inside a <summary> this would toggle the card
    e.stopPropagation()
    const text = getText()
    const done = (m: string): void => {
      setMsg(m)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setMsg(null), 1800)
    }
    if (!text) return done('Nothing to copy')
    void copyText(text).then((ok) => done(ok ? 'Copied' : 'Copy failed'))
  }

  if (icon) {
    const tip = msg ?? title ?? label
    return (
      <button
        type="button"
        className={`tb-btn sm copy-icon ${msg === 'Copied' ? 'done' : ''} ${className}`}
        title={tip}
        aria-label={tip}
        onClick={onClick}
      >
        <Icon name={msg === 'Copied' ? 'check' : 'copy'} />
      </button>
    )
  }

  return (
    <button
      type="button"
      className={`btn ghost sm copy-btn ${className}`}
      title={title}
      onClick={onClick}
    >
      {msg ?? label}
    </button>
  )
}
