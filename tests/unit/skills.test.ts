import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ToolRegistry } from '../../src/main/agent/tools'
import { SAMPLE_SKILLS } from '../../src/main/skills/samples'
import { parseSkill, SkillService } from '../../src/main/skills/skill-service'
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
  it('ships the default skills and lists only name and description in the prompt', () => {
    expect(skills.list().map((s) => s.name)).toEqual(Object.keys(SAMPLE_SKILLS).sort())
    expect(skills.list().some((s) => s.error)).toBe(false)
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
    expect(skills.list()).toHaveLength(Object.keys(SAMPLE_SKILLS).length)
  })
})

describe('default skills', () => {
  const PACK = [
    'code-debugging',
    'data-analysis',
    'docx-create',
    'file-reading',
    'frontend-design',
    'pdf-create',
    'pdf-reading-ocr',
    'pptx-create',
    'skill-creator',
    'web-research',
    'xlsx-create'
  ]
  let dir: string
  const make = (samples: Record<string, string>): SkillService =>
    new SkillService(join(dir, 'global'), () => join(dir, 'ws'), samples)
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'photon-def-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('includes the whole pack, each one valid, small and written for Windows', () => {
    for (const n of PACK) expect(Object.keys(SAMPLE_SKILLS)).toContain(n)
    for (const [name, text] of Object.entries(SAMPLE_SKILLS)) {
      expect(parseSkill(text).name).toBe(name)
      expect(text.length).toBeLessThan(100_000)
      expect(parseSkill(text).description.length).toBeLessThanOrEqual(500)
    }
    for (const n of PACK) {
      const t = SAMPLE_SKILLS[n]!
      const body = t.replace(/^> \*\*In Photon.*$/m, '') // the note itself names the Linux things to avoid
      expect(body).not.toMatch(/\/mnt\/user-data|python3|apt-get|2>\/dev\/null|<<'/)
      expect(t).toContain('In Photon')
    }
  })

  it('an existing install gets the new defaults but not the ones it deleted', () => {
    // an install from before the marker file: only the two original samples, and the user deleted one
    const old = {
      'code-review': SAMPLE_SKILLS['code-review']!,
      'git-tool-hunter': SAMPLE_SKILLS['git-tool-hunter']!
    }
    make(old).remove('global:git-tool-hunter')
    const after = make(SAMPLE_SKILLS)
    const names = after.list().map((s) => s.name)
    expect(names).not.toContain('git-tool-hunter')
    expect(names).toContain('code-review')
    for (const n of PACK) expect(names).toContain(n)
  })

  it('never overwrites an edited default and never brings back a deleted one', () => {
    const first = make(SAMPLE_SKILLS)
    first.save('global:pdf-create', md('pdf-create'))
    first.remove('global:web-research')
    const again = make(SAMPLE_SKILLS)
    expect(again.list().map((s) => s.name)).not.toContain('web-research')
    expect(again.read('global:pdf-create')).toBe(md('pdf-create'))
  })

  it('does not replace a skill the user already made with a default name', () => {
    mkdirSync(join(dir, 'global', 'docx-create'), { recursive: true })
    writeFileSync(join(dir, 'global', 'docx-create', 'SKILL.md'), md('docx-create'))
    const s = make(SAMPLE_SKILLS)
    expect(s.read('global:docx-create')).toBe(md('docx-create'))
  })
})
