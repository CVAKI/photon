import { useCallback, useEffect, useState } from 'react'
import {
  MEMORY_KINDS,
  type MemoryKind,
  type MemorySettings,
  type MemoryState
} from '@shared/memory'
import { PanelHead } from '../components/PanelHead'
import { Icon } from '../components/icons'

export function Memory(): React.JSX.Element {
  const [state, setState] = useState<MemoryState | null>(null)
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<MemoryKind>('preference')
  const [text, setText] = useState('')
  const [edit, setEdit] = useState<{ id: number; content: string } | null>(null)
  const [message, setMessage] = useState('')

  const refresh = useCallback(async () => {
    const memory = window.photon?.memory
    if (memory) setState(await memory.state(query))
  }, [query])

  useEffect(() => {
    const first = setTimeout(() => void refresh(), 0)
    const timer = setInterval(() => void refresh(), 3000)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [refresh])

  const set = async (change: Partial<MemorySettings>): Promise<void> => {
    if (!state) return
    await window.photon!.memory.setSettings({ ...state.settings, ...change })
    await refresh()
  }

  const add = async (): Promise<void> => {
    const added = await window.photon!.memory.add(kind, text)
    setMessage(added ? '' : 'Not saved: memory is off, the text is empty, or it is already there.')
    if (added) setText('')
    await refresh()
  }

  const save = async (): Promise<void> => {
    if (!edit) return
    await window.photon!.memory.update(edit.id, edit.content)
    setEdit(null)
    await refresh()
  }

  const remove = async (id: number): Promise<void> => {
    if (!window.confirm('Delete this memory?')) return
    await window.photon!.memory.remove(id)
    await refresh()
  }

  const removeSession = async (id: string): Promise<void> => {
    if (!window.confirm('Forget this chat summary? The chat itself is not shown anywhere else.'))
      return
    await window.photon!.memory.removeSession(id)
    await refresh()
  }

  return (
    <section className="toolpanel">
      <PanelHead title="Memory">
        <button
          type="button"
          className="tb-btn sm"
          title="Export as Markdown"
          aria-label="Export as Markdown"
          onClick={() => void window.photon?.memory.export('md')}
        >
          <Icon name="download" />
          <span className="tb-tag">MD</span>
        </button>
        <button
          type="button"
          className="tb-btn sm"
          title="Export as JSON"
          aria-label="Export as JSON"
          onClick={() => void window.photon?.memory.export('json')}
        >
          <Icon name="download" />
          <span className="tb-tag">JSON</span>
        </button>
      </PanelHead>
      <div className="ws-settings skills memory">
        <label className="ws-row">
          <input
            type="checkbox"
            checked={state?.settings.enabled ?? false}
            onChange={(e) => void set({ enabled: e.target.checked })}
          />
          Memory on
        </label>
        <label className="ws-row">
          <input
            type="checkbox"
            checked={state?.settings.autoExtract ?? false}
            disabled={!state?.settings.enabled}
            onChange={(e) => void set({ autoExtract: e.target.checked })}
          />
          Learn automatically (one extra model request per turn)
        </label>
        <p className="hint">
          {state?.semantic
            ? 'Search matches words and meaning.'
            : 'Search matches words only. To match meaning too, run Ollama with the nomic-embed-text model.'}
        </p>
        <div className="ws-row">
          <select
            aria-label="Kind"
            value={kind}
            onChange={(e) => setKind(e.target.value as MemoryKind)}
          >
            {MEMORY_KINDS.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <input
            className="mem-input"
            aria-label="New memory"
            placeholder="Add something to remember"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void add()}
          />
          <button type="button" className="btn" onClick={() => void add()}>
            Add
          </button>
        </div>
        <input
          className="mem-input"
          aria-label="Search memory"
          placeholder="Search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {message && <p className="skill-error">{message}</p>}
        {state?.items.map((m) => (
          <div className="skill" key={m.id}>
            <div className="ws-row">
              <span className="hint">
                [mem:{m.id}] {m.kind}
              </span>
              {edit?.id === m.id ? (
                <input
                  className="mem-input"
                  aria-label="Edit memory"
                  value={edit.content}
                  onChange={(e) => setEdit({ id: m.id, content: e.target.value })}
                />
              ) : (
                <span className="mem-text">{m.content}</span>
              )}
              <button
                type="button"
                className="btn"
                onClick={() =>
                  edit?.id === m.id ? void save() : setEdit({ id: m.id, content: m.content })
                }
              >
                {edit?.id === m.id ? 'Save' : 'Edit'}
              </button>
              <button type="button" className="btn danger" onClick={() => void remove(m.id)}>
                Delete
              </button>
            </div>
          </div>
        ))}
        <h4 className="hint">Recent chats</h4>
        <p className="hint">
          A short summary of each chat is kept so a new chat in the same folder can continue where
          the last one stopped. It is updated after every turn while "Learn automatically" is on.
        </p>
        {!state?.sessions.length && <p className="hint">No chat summaries yet.</p>}
        {state?.sessions.map((c) => (
          <div className="skill" key={c.id}>
            <div className="ws-row">
              <span className="hint">{new Date(c.updatedAt).toLocaleString()}</span>
              <span className="mem-text">
                <strong>{c.title}</strong>
                <br />
                {c.summary}
              </span>
              <button type="button" className="btn danger" onClick={() => void removeSession(c.id)}>
                Delete
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
