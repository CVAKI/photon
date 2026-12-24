import { PlanCard } from '../components/PlanCard'
import { Notice } from '../components/Notice'
import { MarkdownView } from '../components/MarkdownView'
import { useEffect, useRef, useState } from 'react'
import { useChat } from '../store/chat'
import { useSafety } from '../store/safety'
import { useUi } from '../store/ui'
import { ToolGroup } from '../components/ToolGroup'
import { Welcome } from '../components/Welcome'
import { AGENT_NAME } from '../branding'
import { groupTools } from '../toolSummary'
import { ApprovalCard } from '../components/ApprovalCard'
import { registerFocus } from '../focus'
import { PanelHead } from '../components/PanelHead'
import { Checkpoints } from '../components/Checkpoints'
import { VerifyCard } from '../components/VerifyCard'
import { useWorkspace } from '../store/workspace'
import { CopyButton } from '../components/CopyButton'
import { Icon } from '../components/icons'
import { ErrorCard } from '../components/ErrorCard'
import { chatToText } from '../transcript'
import { LogoSpinner } from '../components/LogoSpinner'

export function ChatPane(): React.JSX.Element {
  const { items, busy, status, send, stop, clear } = useChat()
  const { info, load } = useWorkspace()
  const root = info?.root
  const mode = useSafety((s) => s.mode)
  const reviewOn = useSafety((s) => s.reviewEdits)
  const loadSafety = useSafety((s) => s.load)
  useEffect(() => {
    void loadSafety()
  }, [loadSafety])
  useEffect(() => {
    void load()
  }, [load])
  const [text, setText] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  const bottom = useRef<HTMLDivElement>(null)

  useEffect(() => registerFocus('chat', () => input.current?.focus()), [])
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' })
  }, [items])

  // the welcome screen stays for a moment after the first message, so the logo can turn and shrink
  const [leaving, setLeaving] = useState(false)
  const empty = items.length === 0
  const blocks = groupTools(items)
  const last = items[items.length - 1]
  const thinking =
    busy &&
    !(last?.kind === 'assistant' && last.streaming) &&
    !(last?.kind === 'tool' && last.status === 'running')

  const submit = (): void => {
    if (!text.trim() || busy) return
    if (empty) {
      setLeaving(true)
      setTimeout(() => setLeaving(false), 900)
    }
    send(text.trim())
    setText('')
    if (input.current) input.current.style.height = 'auto'
  }

  const grow = (el: HTMLTextAreaElement): void => {
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`
  }

  return (
    <section className="toolpanel chat">
      <PanelHead title={AGENT_NAME}>
        {root && (
          <span className="head-path" title={root}>
            {root}
          </span>
        )}
        <div className="sp" />
        {mode === 'auto' && (
          <button
            type="button"
            className="auto-badge"
            title="Auto mode: risky actions inside the workspace run without asking. Click to change."
            onClick={() => useUi.getState().setNav('settings')}
          >
            Auto mode
          </button>
        )}
        {reviewOn && (
          <button
            type="button"
            className="auto-badge"
            title="Every file edit and command waits for you. Click to change."
            onClick={() => useUi.getState().setNav('settings')}
          >
            Review on
          </button>
        )}
        <Checkpoints busy={busy} />
        {items.length > 0 && (
          <CopyButton
            icon
            label="Copy chat"
            title="Copy the whole conversation, including tool calls and their output"
            getText={() => chatToText(useChat.getState().items)}
          />
        )}
        {!busy && items.length > 0 && (
          <button
            type="button"
            className="tb-btn sm"
            title="New chat"
            aria-label="New chat"
            onClick={clear}
          >
            <Icon name="newchat" />
          </button>
        )}
      </PanelHead>
      <div className="chat-body">
        {(empty || leaving) && <Welcome leaving={!empty} />}
        <div className="messages">
          {blocks.map((b) => {
            if (Array.isArray(b)) return <ToolGroup key={b[0]!.id} items={b} />
            const i = b
            switch (i.kind) {
              case 'user':
                return (
                  <div key={i.id} className="msg user">
                    {i.text}
                  </div>
                )
              case 'assistant':
                return (
                  <div key={i.id} className="msg assistant">
                    <MarkdownView source={i.text} chat caret={i.streaming} />
                    {!i.streaming && (
                      <CopyButton
                        icon
                        label="Copy reply"
                        className="msg-copy"
                        title="Copy this reply"
                        getText={() => i.text}
                      />
                    )}
                  </div>
                )
              case 'notice':
                if (i.tone === 'error') return <ErrorCard key={i.id} text={i.text} />
                if (i.canContinue)
                  return (
                    <div key={i.id} className="step-card">
                      <span>{i.text}</span>
                      {/* only the newest stop can be continued */}
                      {!busy && i.id === [...items].reverse().find((x) => x.kind !== 'notice' || x.canContinue)?.id && (
                        <button type="button" className="btn sm" onClick={() => send('continue')}>
                          Continue
                        </button>
                      )}
                    </div>
                  )
                return <Notice key={i.id} text={i.text} />
              case 'plan':
                return <PlanCard key={i.id} item={i} />
              case 'verify':
                return <VerifyCard key={i.id} item={i} />
              case 'approval':
                return <ApprovalCard key={i.id} item={i} />
              default:
                return null
            }
          })}
          {thinking && (
            <div className="thinking">
              <LogoSpinner size={18} />
              <span className="shimmer">{status}…</span>
            </div>
          )}
          <div ref={bottom} />
        </div>
      </div>
      <div className="composer">
        <div className={'composer-box' + (busy ? ' busy' : '')}>
          <textarea
            ref={input}
            value={text}
            rows={1}
            placeholder={`Message ${AGENT_NAME}…`}
            onChange={(e) => {
              setText(e.target.value)
              grow(e.target)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                submit()
              }
            }}
          />
          <div className="composer-row">
            <span className="composer-hint">
              Enter to send · Shift+Enter for a new line · /help
            </span>
            {busy ? (
              <button
                type="button"
                className="send stop"
                onClick={stop}
                title="Stop"
                aria-label="Stop"
              >
                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                  <rect x="1.5" y="1.5" width="9" height="9" rx="2" fill="currentColor" />
                </svg>
              </button>
            ) : (
              <button
                type="button"
                className="send"
                onClick={submit}
                disabled={!text.trim()}
                title="Send"
                aria-label="Send"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                  <path
                    d="M8 13V3M3.5 7.5 8 3l4.5 4.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
