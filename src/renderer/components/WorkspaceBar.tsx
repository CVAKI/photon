import { useEffect, useState } from 'react'
import type { DirEntry } from '@shared/workspace'
import { useWorkspace } from '../store/workspace'
import { Icon, type IconName } from './icons'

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

function IconBtn({
  icon,
  label,
  onClick,
  pressed
}: {
  icon: IconName
  label: string
  onClick: () => void
  pressed?: boolean
}): React.JSX.Element {
  return (
    <button
      type="button"
      className={'tb-btn bordered' + (pressed ? ' on' : '')}
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
    >
      <Icon name={icon} />
    </button>
  )
}

/** Change folder, file tree, Explorer and VS Code as one row of same-size icon buttons (lives in Settings). */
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
      <div className="ws-tools">
        <IconBtn icon="folder" label="Change folder…" onClick={() => void pick()} />
        <IconBtn
          icon="files"
          label="Show files"
          pressed={tree}
          onClick={() => setTree((t) => !t)}
        />
        {tree && (
          <IconBtn icon="refresh" label="Refresh files" onClick={() => setVersion((v) => v + 1)} />
        )}
        <IconBtn
          icon="explorer"
          label="Open in File Explorer"
          onClick={() => void window.photon!.workspace.open('explorer')}
        />
        <IconBtn
          icon="vscode"
          label="Open in VS Code"
          onClick={() => void window.photon!.workspace.open('vscode')}
        />
      </div>
      {tree && (
        <div className="ws-files">
          <Folder key={`${info.root}:${version}`} path="" />
        </div>
      )}
    </div>
  )
}
