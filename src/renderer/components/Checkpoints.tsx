import { useState } from 'react'
import type { Checkpoint, CheckpointList, RestorePlan } from '@shared/checkpoint'
import { Icon } from './icons'

const names = (title: string, files: string[]): React.JSX.Element | null =>
  files.length ? (
    <div>
      <b>
        {title} ({files.length})
      </b>
      {files.slice(0, 8).map((f) => (
        <div key={f}>{f}</div>
      ))}
      {files.length > 8 && <div>and {files.length - 8} more</div>}
    </div>
  ) : null

export function Checkpoints({ busy }: { busy: boolean }): React.JSX.Element {
  const [list, setList] = useState<CheckpointList | null>(null)
  const [pick, setPick] = useState<{ item: Checkpoint; plan: RestorePlan } | null>(null)
  const [note, setNote] = useState('')

  const close = (): void => {
    setList(null)
    setPick(null)
    setNote('')
  }
  const run = (job: Promise<unknown>): void => {
    job.catch((e: unknown) => setNote(e instanceof Error ? e.message : String(e)))
  }
  const open = (): void => run(window.photon!.checkpoints.list().then(setList))
  const count = pick ? Object.values(pick.plan).flat().length : 0

  return (
    <div className="cp">
      <button
        className="tb-btn sm"
        type="button"
        title="Undo the agent's file changes"
        aria-label="Undo"
        onClick={list ? close : open}
      >
        <Icon name="undo" />
      </button>
      {list && (
        <div className="cp-pop" role="dialog" aria-label="Checkpoints">
          {note && <p>{note}</p>}
          {pick ? (
            <>
              <p>
                Restore files to “{pick.item.label}”? {count === 0 && 'Nothing would change.'}
              </p>
              {pick.plan.removed.length > 0 && (
                <p className="cp-warn">
                  {pick.plan.removed.length === 1 ? 'This file' : 'These files'} did not exist at
                  that checkpoint and would be deleted, even if you made{' '}
                  {pick.plan.removed.length === 1 ? 'it' : 'them'} yourself afterwards.
                </p>
              )}
              {names('Changed back', pick.plan.changed)}
              {names('Brought back', pick.plan.returned)}
              {names('Removed (created since then)', pick.plan.removed)}
              <button
                className="btn"
                type="button"
                disabled={busy || count === 0}
                onClick={() =>
                  run(
                    window.photon!.checkpoints.restore(pick.item.id).then(() => {
                      setPick(null)
                      setNote('Files restored.')
                      open()
                    })
                  )
                }
              >
                Restore
              </button>
              <button className="btn" type="button" onClick={() => setPick(null)}>
                Cancel
              </button>
            </>
          ) : (
            <>
              {list.problem && <p>{list.problem}</p>}
              {!list.problem && !list.items.length && <p>No checkpoints yet.</p>}
              {list.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="cp-item"
                  disabled={busy}
                  onClick={() => {
                    setNote('')
                    run(
                      window.photon!.checkpoints
                        .plan(item.id)
                        .then((plan) => setPick({ item, plan }))
                    )
                  }}
                >
                  <span>{item.label}</span>
                  <small>{new Date(item.time).toLocaleString()}</small>
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  )
}
