import { useMemo } from 'react'
import logo from '../assets/logo.png'
import { AGENT_NAME, greeting, WELCOME_LINE } from '../branding'
import { useTyping } from '../useTyping'

/** The empty chat: the logo and a greeting that types itself out. */
export function Welcome({
  leaving
}: {
  /** The first message was just sent: the logo turns and shrinks away. */
  leaving: boolean
}): React.JSX.Element {
  const hello = useMemo(() => greeting(), [])
  const [a = '', b = ''] = useTyping([hello, WELCOME_LINE])
  const typingFirst = a.length < hello.length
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
          {!typingFirst && b.length < WELCOME_LINE.length && <span className="type-caret" />}
        </p>
      </div>
    </div>
  )
}
