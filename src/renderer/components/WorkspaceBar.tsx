import { useEffect, useState } from 'react'
import type { DirEntry } from '@shared/workspace'
import { useWorkspace } from '../store/workspace'

function Folder({ path }: { path: string }): React.JSX.Element {
  const [entries, setEntries] = useState<DirEntry[] | null>(null)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  useEffect(() => {
    let live = true
    window.photon!.workspace.list(path).then(
      (l) => live && setEntries(l),
      () => live && setEntries([])
    )
    return () => {
      live = false
    }
  }, [path])
  if (!entries) return <div className="ws-empty">Loading…</div>
  if (!entries.length) return <div className="ws-empty">Empty</div>
  return (
    <ul className="ws-tree">
      {entries.slice(0, 300).map((e) => {
        const child = path ? `${path}/${e.name}` : e.name
        return (
          <li key={e.name}>
            {e.dir ? (
              <button
                type="button"
                className="ws-node"
                aria-expanded={!!open[e.name]}
                onClick={() => setOpen((o) => ({ ...o, [e.name]: !o[e.name] }))}
              >
                {open[e.name] ? '▾' : '▸'} {e.name}
              </button>
            ) : (
              <span className="ws-node file">{e.name}</span>
            )}
            {e.dir && open[e.name] && <Folder path={child} />}
          </li>
        )
      })}
    </ul>
  )
}

export function WorkspaceBar(): React.JSX.Element | null {
  const { info, load, pick } = useWorkspace()
  const [tree, setTree] = useState(false)
  const [version, setVersion] = useState(0)
  useEffect(() => {
    void load()
  }, [load])
  if (!info) return null
  return (
    <div className="ws">
      <div className="ws-bar">
        <span className="ws-path" title={info.root}>
          {info.root}
        </span>
        <button type="button" className="btn" onClick={() => void pick()}>
          Change…
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => setTree((t) => !t)}
          aria-pressed={tree}
        >
          Files
        </button>
        {tree && (
          <button type="button" className="btn" onClick={() => setVersion((v) => v + 1)}>
            Refresh
          </button>
        )}
        <button
          type="button"
          className="btn"
          onClick={() => void window.photon!.workspace.open('explorer')}
        >
          Explorer
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => void window.photon!.workspace.open('vscode')}
        >
          VS Code
        </button>
      </div>
      {tree && (
        <div className="ws-files">
          <Folder key={`${info.root}:${version}`} path="" />
        </div>
      )}
    </div>
  )
}
