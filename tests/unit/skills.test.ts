import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ToolRegistry } from '../../src/main/agent/tools'
import { SAMPLE_SKILLS } from '../../src/main/skills/samples'
import { SkillService } from '../../src/main/skills/skill-service'
import { FileTools } from '../../src/main/workspace/file-tools'
import { WorkspaceService } from '../../src/main/workspace/workspace-service'

let base: string
let skills: SkillService
let approve: () => Promise<boolean>
let tools: ToolRegistry
const md = (name: string) => `---\nname: ${name}\ndescription: Test skill\n---\nDo it.\n`

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'photon-sk-'))
  const ws = new WorkspaceService(join(base, 'ws.json'), join(base, 'ws'))
  skills = new SkillService(join(base, 'global'), () => ws.root(), SAMPLE_SKILLS)
  approve = () => Promise.resolve(false)
  const terminal = { call: () => Promise.resolve({ ok: true, text: '' }), interrupt: () => {} }
  const files = new FileTools(ws, () => Promise.resolve(true))
  tools = new ToolRegistry(terminal, files, () => ws.root(), {
    service: skills,
    approve: () => approve()
  })
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

describe('skills', () => {
  it('ships the two samples and lists only name and description in the prompt', () => {
    expect(skills.list().map((s) => s.name)).toEqual(['code-review', 'git-tool-hunter'])
    const index = skills.promptIndex().join()
    expect(index).toContain('- code-review: Review code')
    expect(index).not.toContain('# Code Review')
  })

  it('sees a new single file at once and reports a malformed one', () => {
    writeFileSync(join(base, 'global', 'one.md'), md('one'))
    writeFileSync(join(base, 'global', 'bad.md'), 'no front matter')
    const list = skills.list()
    expect(list.find((s) => s.name === 'one')?.error).toBeUndefined()
    expect(list.find((s) => s.name === 'bad.md')?.error).toContain('front-matter')
    expect(skills.promptIndex().join()).not.toContain('bad.md')
  })

  it('lets a workspace skill replace a global one', async () => {
    const dir = join(base, 'ws', '.photon', 'skills')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'code-review.md'), md('code-review'))
    expect((await tools.execute('load_skill', { name: 'code-review' })).text).toContain('Do it.')
  })

  it('saves an agent skill only with approval', async () => {
    const args = { name: 'mine', description: 'd', instructions: 'steps' }
    expect((await tools.execute('create_skill', args)).ok).toBe(false)
    expect(skills.list().some((s) => s.name === 'mine')).toBe(false)
    approve = () => Promise.resolve(true)
    expect((await tools.execute('create_skill', args)).ok).toBe(true)
    expect(skills.load('mine')).toContain('steps')
  })

  it('does not let file tools write skills without approval', async () => {
    const r = await tools.execute('write_file', { path: '.photon/skills/x.md', content: md('x') })
    expect(r.ok).toBe(false)
  })

  it('refuses invalid or duplicate saves from the panel', () => {
    expect(() => skills.save(null, 'x')).toThrow('front-matter')
    expect(() => skills.save(null, md('code-review'))).toThrow('already exists')
    skills.save(null, md('new-one'))
    skills.remove('global:new-one')
    expect(skills.list()).toHaveLength(2)
  })
})
