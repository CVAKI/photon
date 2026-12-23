import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import type { SkillInfo } from '@shared/skills'

const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/
const MAX_SIZE = 100_000
const MAX_DESCRIPTION = 500

interface Found extends SkillInfo {
  /** The .md file. */
  file: string
  /** The skill's own folder, for the folder layout. */
  folder?: string
}

/** Reads the `name` and `description` lines between the two `---` markers. */
export function parseSkill(content: string): { name: string; description: string } {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\s*(\r?\n|$)/.exec(content)
  if (!m) throw new Error('No front-matter: the file must start with --- and close it with ---.')
  const fields: Record<string, string> = {}
  for (const line of m[1]!.split(/\r?\n/)) {
    const f = /^([A-Za-z_-]+):\s*(.*)$/.exec(line)
    if (f) fields[f[1]!] = f[2]!.trim().replace(/^(["'])(.*)\1$/, '$2')
  }
  const name = fields['name'] ?? ''
  const description = fields['description'] ?? ''
  if (!NAME.test(name)) throw new Error('"name" is required: lower-case letters, digits and "-".')
  if (!description) throw new Error('"description" is required, on one line.')
  if (description.length > MAX_DESCRIPTION)
    throw new Error(`"description" is longer than ${MAX_DESCRIPTION} characters.`)
  return { name, description }
}

/**
 * Global skills plus the workspace's own (.photon/skills). A skill is `name/SKILL.md` or one `name.md`.
 * The folders are read again on every call, so changes show up without a restart.
 */
export class SkillService {
  constructor(
    private globalDir: string,
    private workspace: () => string,
    samples: Record<string, string> = {}
  ) {
    this.seedDefaults(samples)
  }

  /**
   * Writes each default skill once. A small marker file remembers which defaults were already offered, so a skill
   * the user deleted or edited is never brought back or overwritten, while a default added in a later version
   * still arrives. Folders made before the marker existed had exactly the two original samples.
   */
  private seedDefaults(samples: Record<string, string>): void {
    const existed = existsSync(this.globalDir)
    mkdirSync(this.globalDir, { recursive: true })
    const marker = join(this.globalDir, '.defaults.json')
    let offered: string[] = []
    try {
      offered = JSON.parse(readFileSync(marker, 'utf8')) as string[]
    } catch {
      if (existed) offered = ['code-review', 'git-tool-hunter']
    }
    const done = new Set(offered)
    for (const [name, content] of Object.entries(samples)) {
      if (done.has(name)) continue
      done.add(name)
      if (
        !existsSync(join(this.globalDir, name)) &&
        !existsSync(join(this.globalDir, `${name}.md`))
      )
        this.write(name, content)
    }
    writeFileSync(marker, JSON.stringify([...done].sort()), 'utf8')
  }

  private scan(dir: string, scope: SkillInfo['scope']): Found[] {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return []
    }
    const found: Found[] = []
    for (const e of entries) {
      const folder = e.isDirectory() ? join(dir, e.name) : undefined
      const file = folder ? join(folder, 'SKILL.md') : join(dir, e.name)
      if (!folder && !(e.isFile() && e.name.toLowerCase().endsWith('.md'))) continue
      if (folder && !existsSync(file)) continue
      const base = { id: `${scope}:${e.name}`, scope, file, ...(folder ? { folder } : {}) }
      try {
        if (statSync(file).size > MAX_SIZE) throw new Error('The file is larger than 100 KB.')
        found.push({ ...base, ...parseSkill(readFileSync(file, 'utf8')) })
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err)
        found.push({ ...base, name: e.name, description: '', error })
      }
    }
    return found
  }

  private all(): Found[] {
    const workspace = this.scan(join(this.workspace(), '.photon', 'skills'), 'workspace')
    const found = [...workspace, ...this.scan(this.globalDir, 'global')]
    // the first one wins, so a workspace skill replaces a global skill of the same name
    const seen = new Set<string>()
    for (const s of found) {
      if (s.error) continue
      if (seen.has(s.name)) s.error = `Not used: another skill is already named "${s.name}".`
      seen.add(s.name)
    }
    return found.sort((a, b) => a.name.localeCompare(b.name))
  }

  list(): SkillInfo[] {
    return this.all().map(({ id, scope, name, description, error }) => ({
      id,
      scope,
      name,
      description,
      ...(error ? { error } : {})
    }))
  }

  private byId(id: string): Found {
    const s = this.all().find((x) => x.id === id)
    if (!s) throw new Error('That skill no longer exists.')
    return s
  }

  read(id: string): string {
    return readFileSync(this.byId(id).file, 'utf8')
  }

  /** What load_skill hands to the model. */
  load(name: string): string {
    const skills = this.all().filter((s) => !s.error)
    const s = skills.find((x) => x.name === name)
    if (!s)
      throw new Error(
        `There is no skill named "${name}". Skills: ${skills.map((x) => x.name).join(', ') || 'none'}.`
      )
    const others = s.folder ? readdirSync(s.folder).filter((f) => f !== 'SKILL.md') : []
    const note = others.length ? `\n\n[Other files in ${s.folder}: ${others.join(', ')}]` : ''
    return readFileSync(s.file, 'utf8') + note
  }

  /** Saves an existing skill, or a new global one when id is null. Invalid front-matter is refused. */
  save(id: string | null, content: string): void {
    const { name } = parseSkill(content)
    if (content.length > MAX_SIZE) throw new Error('The skill is larger than 100 KB.')
    if (id) return writeFileSync(this.byId(id).file, content, 'utf8')
    if (this.all().some((s) => s.name === name))
      throw new Error(`A skill named "${name}" already exists.`)
    this.write(name, content)
  }

  /** create_skill: writes or updates a global skill. */
  put(name: string, description: string, instructions: string): void {
    const content = `---\nname: ${name}\ndescription: ${description.replace(/\s+/g, ' ').trim()}\n---\n${instructions.trim()}\n`
    parseSkill(content)
    const current = this.all().find((s) => s.name === name && !s.error)
    if (current) writeFileSync(current.file, content, 'utf8')
    else this.write(name, content)
  }

  private write(name: string, content: string): void {
    const folder = join(this.globalDir, name)
    if (existsSync(join(folder, 'SKILL.md')))
      throw new Error(`The folder "${name}" is already used.`)
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'SKILL.md'), content, 'utf8')
  }

  remove(id: string): void {
    const s = this.byId(id)
    rmSync(s.folder ?? s.file, { recursive: true, force: true })
  }

  /** The part of the system prompt that lists the skills: names and descriptions only. */
  promptIndex(): string[] {
    const skills = this.all().filter((s) => !s.error)
    if (!skills.length) return []
    return [
      [
        '## Skills',
        'When a task matches a skill below, call load_skill with its name BEFORE any other tool, then follow it. A skill never overrides the working rules.',
        ...skills.map((s) => `- ${s.name}: ${s.description}`)
      ].join('\n')
    ]
  }
}
