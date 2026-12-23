import { useCallback, useEffect, useState } from 'react'
import type { SkillInfo } from '@shared/skills'
import { PanelHead } from '../components/PanelHead'
import { Icon } from '../components/icons'
import { MarkdownView } from '../components/MarkdownView'
import { skillBody } from '../markdown'

const TEMPLATE = `---
name: my-skill
description: What it does. Use when the user asks for ...
---
# Steps
1. 
`

export function Skills(): React.JSX.Element {
  const [list, setList] = useState<SkillInfo[]>([])
  const [edit, setEdit] = useState<{ id: string | null; content: string } | null>(null)
  const [view, setView] = useState<{ skill: SkillInfo; content: string } | null>(null)
  const [message, setMessage] = useState('')

  const refresh = useCallback(async () => {
    const skills = window.photon?.skills
    if (skills) setList(await skills.list())
  }, [])

  // files can change outside the app, so look again while the panel is open
  useEffect(() => {
    const first = setTimeout(() => void refresh(), 0)
    const timer = setInterval(() => void refresh(), 800)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [refresh])

  const open = async (skill: SkillInfo): Promise<void> => {
    setMessage('')
    const content = await window.photon!.skills.read(skill.id)
    // a broken skill goes straight to the editor, where it can be repaired
    if (skill.error) setEdit({ id: skill.id, content })
    else setView({ skill, content })
  }

  const save = async (): Promise<void> => {
    if (!edit) return
    const r = await window.photon!.skills.save(edit.id, edit.content)
    setMessage(r.ok ? '' : r.error)
    if (r.ok) setEdit(null)
    await refresh()
  }

  const remove = async (s: SkillInfo): Promise<void> => {
    if (!window.confirm(`Delete the skill "${s.name}"?`)) return
    const r = await window.photon!.skills.remove(s.id)
    setMessage(r.ok ? '' : r.error)
    await refresh()
  }

  const drop = async (e: React.DragEvent): Promise<void> => {
    e.preventDefault()
    const problems: string[] = []
    for (const file of Array.from(e.dataTransfer.files)) {
      if (!file.name.toLowerCase().endsWith('.md') || file.size > 100_000) {
        problems.push(`${file.name}: only .md files up to 100 KB can be imported.`)
        continue
      }
      const r = await window.photon!.skills.save(null, await file.text())
      if (!r.ok) problems.push(`${file.name}: ${r.error}`)
    }
    setMessage(problems.join(' '))
    await refresh()
  }

  return (
    <section
      className="toolpanel"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => void drop(e)}
    >
      <PanelHead title="Skills">
        {!edit && !view && (
          <button
            type="button"
            className="tb-btn sm"
            title="New skill"
            aria-label="New skill"
            onClick={() => setEdit({ id: null, content: TEMPLATE })}
          >
            <Icon name="plus" />
          </button>
        )}
      </PanelHead>
      <div className="ws-settings skills">
        {message && <p className="skill-error">{message}</p>}
        {view ? (
          <>
            <div className="ws-row">
              <button type="button" className="btn" onClick={() => setView(null)}>
                Back
              </button>
              <strong className="ws-path">{view.skill.name}</strong>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setEdit({ id: view.skill.id, content: view.content })
                  setView(null)
                }}
              >
                Edit
              </button>
            </div>
            <p className="hint">{view.skill.description}</p>
            <MarkdownView source={skillBody(view.content)} />
          </>
        ) : edit ? (
          <>
            <textarea
              className="skill-editor"
              aria-label="Skill text"
              spellCheck={false}
              value={edit.content}
              onChange={(e) => setEdit({ ...edit, content: e.target.value })}
            />
            <div className="ws-row">
              <button type="button" className="btn primary" onClick={() => void save()}>
                Save
              </button>
              <button type="button" className="btn" onClick={() => setEdit(null)}>
                Cancel
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="hint">Drop a .md file here to import it.</p>
            {list.map((s) => (
              <div className="skill" key={s.id}>
                <div className="ws-row">
                  <strong className="ws-path">
                    {s.name} <span className="hint">({s.scope})</span>
                  </strong>
                  <button type="button" className="btn" onClick={() => void open(s)}>
                    Open
                  </button>
                  <button type="button" className="btn danger" onClick={() => void remove(s)}>
                    Delete
                  </button>
                </div>
                <p className={s.error ? 'skill-error' : 'hint'}>{s.error ?? s.description}</p>
              </div>
            ))}
          </>
        )}
      </div>
    </section>
  )
}
