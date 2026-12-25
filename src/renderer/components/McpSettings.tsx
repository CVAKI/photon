import { useEffect, useState } from 'react'
import type { McpServerState } from '@shared/mcp'

/** One "NAME=value" per line. */
const pairs = (text: string): Record<string, string> =>
  Object.fromEntries(
    text
      .split('\n')
      .filter((l) => l.indexOf('=') > 0)
      .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()])
  )

export function McpSettings(): React.JSX.Element {
  const [list, setList] = useState<McpServerState[]>([])
  const [log, setLog] = useState<{ name: string; text: string }>()
  const [error, setError] = useState('')
  const [name, setName] = useState('')
  const [target, setTarget] = useState('')
  const [args, setArgs] = useState('')
  const [env, setEnv] = useState('')
  const http = /^https?:\/\//i.test(target.trim())

  const run = (p: Promise<McpServerState[]>, done?: () => void): void => {
    setError('')
    p.then((l) => {
      setList(l)
      done?.()
    }).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }
  useEffect(() => run(window.photon!.mcp.list()), [])

  const add = (): void =>
    run(
      window.photon!.mcp.add({
        name: name.trim(),
        transport: http ? 'http' : 'stdio',
        command: http ? '' : target.trim(),
        args: http
          ? []
          : args
              .split('\n')
              .map((a) => a.trim())
              .filter(Boolean),
        url: http ? target.trim() : '',
        secrets: pairs(env)
      }),
      () => {
        setName('')
        setTarget('')
        setArgs('')
        setEnv('')
      }
    )

  return (
    <>
      <h3>MCP servers</h3>
      <p className="hint">
        Extra tools from other programs. Add only servers you trust: a server runs on your PC with
        your rights and is not limited to the workspace. Each switch applies to this workspace.
      </p>
      {list.map((s) => (
        <div key={s.name}>
          <div className="ws-row">
            <label className="review-switch">
              <input
                type="checkbox"
                checked={s.enabled}
                onChange={(e) => run(window.photon!.mcp.enable(s.name, e.target.checked))}
              />
              <span>{s.name}</span>
            </label>
            <span className="ws-path" title={s.target}>
              {s.status}
              {s.status === 'ready' ? `: ${s.tools.join(', ')}` : s.error ? `: ${s.error}` : ''}
            </span>
            <button
              type="button"
              className="btn"
              onClick={() => run(window.photon!.mcp.restart(s.name))}
            >
              Restart
            </button>
            <button
              type="button"
              className="btn"
              onClick={() =>
                void window.photon!.mcp.log(s.name).then((text) => setLog({ name: s.name, text }))
              }
            >
              Log
            </button>
            <button
              type="button"
              className="btn danger"
              onClick={() => run(window.photon!.mcp.remove(s.name))}
            >
              Remove
            </button>
          </div>
          {log?.name === s.name && <pre className="mcp-log">{log.text || 'No output yet.'}</pre>}
        </div>
      ))}
      <div className="mcp-form">
        <input
          aria-label="Server name"
          placeholder="Name, e.g. files"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          aria-label="Command or URL"
          placeholder="Command (e.g. npx) or https:// address"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        />
        {!http && (
          <textarea
            aria-label="Arguments"
            placeholder="Arguments, one per line"
            rows={3}
            value={args}
            onChange={(e) => setArgs(e.target.value)}
          />
        )}
        <textarea
          aria-label="Secrets"
          placeholder={
            http
              ? 'Headers, one NAME=value per line'
              : 'Environment variables, one NAME=value per line'
          }
          rows={2}
          value={env}
          onChange={(e) => setEnv(e.target.value)}
        />
        <button
          type="button"
          className="btn"
          disabled={!name.trim() || !target.trim()}
          onClick={add}
        >
          Add server
        </button>
        {error && <p className="hint">{error}</p>}
      </div>
    </>
  )
}
