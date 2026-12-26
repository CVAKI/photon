import { useEffect, useRef, useState } from 'react'

const TABS = ['console', 'elements', 'network', 'storage'] as const
type Tab = (typeof TABS)[number]
interface Node {
  depth: number
  label: string
  path: string
}

/** WO-030: what the agent can inspect, shown to the user under the page. */
export function InspectorPanel(): React.JSX.Element {
  const [tab, setTab] = useState<Tab>('console')
  const [out, setOut] = useState('')
  const [line, setLine] = useState('')
  const history = useRef<string[]>([])
  const at = useRef(0)
  const ask = (kind: string, arg = ''): Promise<string> =>
    window.photon?.web.inspect(kind, arg) ?? Promise.resolve('')

  useEffect(() => {
    setOut('')
    let live = true
    const load = (): void =>
      void ask(tab).then((t) => {
        if (live) setOut(t)
      })
    load()
    const timer = setInterval(load, 1000)
    return () => {
      live = false
      clearInterval(timer)
      void ask('highlight')
    }
  }, [tab])

  const key = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.ctrlKey && e.key.toLowerCase() === 'l') {
      e.preventDefault()
      void ask('clear')
    } else if (e.key === 'Enter' && line.trim()) {
      history.current.push(line)
      at.current = history.current.length
      void ask('eval', line)
      setLine('')
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      const next = at.current + (e.key === 'ArrowUp' ? -1 : 1)
      at.current = Math.max(0, Math.min(history.current.length, next))
      setLine(history.current[at.current] ?? '')
    }
  }

  const nodes: Node[] = tab === 'elements' && out.startsWith('[{') ? JSON.parse(out) : []
  return (
    <div className="inspector">
      <div className="inspector-tabs">
        {TABS.map((t) => (
          <button key={t} type="button" className={t === tab ? 'on' : ''} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      <div className="inspector-body">
        {tab === 'elements' ? (
          nodes.map((n) => (
            <div
              key={n.path}
              className="inspector-node"
              style={{ paddingLeft: n.depth * 12 }}
              onMouseEnter={() => void ask('highlight', n.path)}
              onMouseLeave={() => void ask('highlight')}
            >
              {n.label}
            </div>
          ))
        ) : (
          <pre>{out}</pre>
        )}
      </div>
      {tab === 'console' && (
        <input
          className="inspector-input"
          aria-label="Run JavaScript in the page"
          placeholder="> JavaScript, Enter to run, Ctrl+L clears"
          value={line}
          onChange={(e) => setLine(e.target.value)}
          onKeyDown={key}
        />
      )}
    </div>
  )
}
