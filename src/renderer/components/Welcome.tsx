import { useMemo } from 'react'
import logo from '../assets/logo.png'
import { AGENT_NAME, greeting, SUGGESTIONS, WELCOME_LINE } from '../branding'
import { useTyping } from '../useTyping'

/** The empty chat: the logo, a greeting that types itself out, and a few things to try. */
export function Welcome({
  leaving,
  onPick
}: {
  /** The first message was just sent: the logo turns and shrinks away. */
  leaving: boolean
  onPick: (text: string) => void
}): React.JSX.Element {
  const hello = useMemo(() => greeting(), [])
  const [a = '', b = ''] = useTyping([hello, WELCOME_LINE])
  const typingFirst = a.length < hello.length
  const done = !typingFirst && b.length >= WELCOME_LINE.length
  return (
    <div className={'welcome' + (leaving ? ' leaving' : '')}>
      <img
        className="welcome-logo"
        src={logo}
        alt={AGENT_NAME}
        width={72}
        height={72}
        draggable={false}
      />
      <div className="welcome-text">
        <h1>
          {a}
          {typingFirst && <span className="type-caret" />}
        </h1>
        <p>
          {b}
          {!typingFirst && !done && <span className="type-caret" />}
        </p>
      </div>
      <div className={'welcome-chips' + (done ? ' show' : '')}>
        {SUGGESTIONS.map((s) => (
          <button key={s} type="button" className="chip" onClick={() => onPick(s)}>
            {s}
          </button>
        ))}
      </div>
    </div>
  )
}
