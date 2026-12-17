import { z } from 'zod'
import { KeyNameSchema, type ToolOutcome } from '@shared/agent-tools'
import type { ToolDef } from '../gateway/adapters'
import type { AgentTerminal } from './agent-terminal'
import type { FileTools } from '../workspace/file-tools'
import { JailError } from '../workspace/path-jail'
import type { SkillService } from '../skills/skill-service'

interface ToolSpec {
  name: string
  description: string
  schema: z.ZodObject
}

// The model-facing schemas. The terminal layer (AgentTerminal) validates again, so a bug here cannot run anything unchecked.
const SPECS: ToolSpec[] = [
  {
    name: 'run_command',
    description:
      'Run a command in the visible PowerShell terminal (the Agent tab) and wait for it. Returns the exit code and the output. ' +
      'For long-running programs (dev servers, watchers) set background: true: they get their own tab and return at once.',
    schema: z.object({
      command: z.string().min(1).max(8000).describe('The PowerShell command line to run.'),
      cwd: z.string().max(1024).optional().describe('Folder to run in. Defaults to the workspace.'),
      timeoutSec: z
        .number()
        .int()
        .min(1)
        .max(1800)
        .default(60)
        .describe(
          'Give up waiting after this many seconds (the command keeps running). Raise it for slow installs or builds.'
        ),
      background: z.boolean().default(false).describe('Run as a background job in its own tab.'),
      name: z.string().max(60).optional().describe('Short name for a background job.')
    })
  },
  {
    name: 'read_terminal',
    description:
      'Read the last lines shown in the Agent terminal (or in a background job). Use it to see progress or a prompt.',
    schema: z.object({
      lines: z.number().int().min(1).max(500).default(50),
      job: z
        .string()
        .min(1)
        .max(40)
        .optional()
        .describe('Job id, e.g. job-1. Omit for the Agent tab.')
    })
  },
  {
    name: 'send_keys',
    description:
      'Send key presses to a terminal: answer a prompt (y, n, enter), move in a menu (up, down), or interrupt a command (ctrl-c).',
    schema: z.object({
      keys: z.array(KeyNameSchema).min(1).max(20),
      job: z.string().min(1).max(40).optional().describe('Job id. Omit for the Agent tab.')
    })
  },
  {
    name: 'job_status',
    description: 'Status and recent output of a background job.',
    schema: z.object({
      job: z.string().min(1).max(40),
      lines: z.number().int().min(1).max(500).default(50)
    })
  },
  {
    name: 'stop_job',
    description: 'Stop a background job (Ctrl+C, then close its tab).',
    schema: z.object({ job: z.string().min(1).max(40) })
  },
  {
    name: 'list_jobs',
    description: 'List background jobs and whether they are still running.',
    schema: z.object({})
  }
]

const filePath = z
  .string()
  .min(1)
  .max(1024)
  .describe('File or folder path, relative to the workspace or absolute inside an allowed folder.')

const FILE_SPECS: ToolSpec[] = [
  {
    name: 'read_file',
    description: 'Read a UTF-8 text file, or a range of its lines.',
    schema: z.object({
      path: filePath,
      startLine: z.number().int().min(1).optional(),
      endLine: z.number().int().min(1).optional()
    })
  },
  {
    name: 'write_file',
    description:
      'Create a file or replace all of its content. Missing folders are created. Use this instead of shell commands.',
    schema: z.object({ path: filePath, content: z.string().max(400_000) })
  },
  {
    name: 'edit_file',
    description:
      'Replace one exact piece of text in a file. oldText must match exactly one place, spaces included.',
    schema: z.object({
      path: filePath,
      oldText: z.string().min(1).max(100_000),
      newText: z.string().max(100_000)
    })
  },
  {
    name: 'list_dir',
    description: 'List the files and folders in one folder.',
    schema: z.object({ path: filePath.default('.') })
  },
  {
    name: 'search_files',
    description: 'Find plain text (not a regular expression) in the files under a folder.',
    schema: z.object({
      query: z.string().min(1).max(500),
      path: filePath.default('.'),
      ignoreCase: z.boolean().default(true)
    })
  },
  {
    name: 'delete_file',
    description: 'Delete one file. The user is asked to approve it first.',
    schema: z.object({ path: filePath })
  }
]

const skillName = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,63}$/)
  .describe('Skill name: lower-case letters, digits and "-".')

const SKILL_SPECS: ToolSpec[] = [
  {
    name: 'load_skill',
    description: 'Load the full instructions of a skill listed under Skills.',
    schema: z.object({ name: skillName })
  },
  {
    name: 'create_skill',
    description:
      'Save a reusable skill, or replace one with the same name. The user is asked to approve it first.',
    schema: z.object({
      name: skillName,
      description: z
        .string()
        .min(1)
        .max(500)
        .describe('One line: what it does and when to use it.'),
      instructions: z.string().min(1).max(50_000).describe('Markdown steps to follow.')
    })
  }
]

export interface SkillTools {
  service: Pick<SkillService, 'load' | 'put'>
  /** Asks the user. Only an explicit yes saves. */
  approve(name: string, description: string, instructions: string): Promise<boolean>
}

/** JSON schema for a provider: no $schema key, and defaulted fields stay optional. */
export function jsonSchemaOf(schema: z.ZodObject): object {
  const j = z.toJSONSchema(schema, { io: 'input' }) as Record<string, unknown>
  delete j['$schema']
  return j
}

function describeIssues(err: z.ZodError): string {
  return err.issues
    .slice(0, 4)
    .map((i) => `${i.path.length ? i.path.join('.') : 'arguments'}: ${i.message}`)
    .join('; ')
}

/** The same shape AgentRuntime needs from its tools; tests plug in fakes. */
export interface ToolHost {
  defs(): ToolDef[]
  names(): string[]
  /** Never throws. Bad arguments come back as a corrective message for the model. */
  execute(name: string, rawArgs: unknown): Promise<ToolOutcome>
  /** Stop whatever the current tool is doing (the Stop button). */
  interrupt(): void
}

export class ToolRegistry implements ToolHost {
  private specs: ToolSpec[]
  private byName: Map<string, ToolSpec>
  private generation = 0

  constructor(
    private terminal: Pick<AgentTerminal, 'call' | 'interrupt'>,
    private files?: FileTools,
    private workspace?: () => string,
    private skills?: SkillTools
  ) {
    this.specs = [...SPECS, ...(files ? FILE_SPECS : []), ...(skills ? SKILL_SPECS : [])]
    this.byName = new Map(this.specs.map((s) => [s.name, s]))
  }

  names(): string[] {
    return this.specs.map((s) => s.name)
  }

  defs(): ToolDef[] {
    return this.specs.map((s) => ({
      name: s.name,
      description: s.description,
      parameters: jsonSchemaOf(s.schema)
    }))
  }

  async execute(name: string, rawArgs: unknown): Promise<ToolOutcome> {
    const spec = this.byName.get(name)
    if (!spec)
      return {
        ok: false,
        text: `ERROR: There is no tool named "${name}". Available tools: ${this.names().join(', ')}.`
      }
    const parsed = spec.schema.safeParse(rawArgs)
    if (!parsed.success) {
      const got =
        typeof rawArgs === 'string'
          ? ` The arguments were not valid JSON: ${rawArgs.slice(0, 120)}`
          : ''
      return {
        ok: false,
        text:
          `ERROR: Invalid arguments for ${name}: ${describeIssues(parsed.error)}.${got} ` +
          `Expected parameters: ${JSON.stringify(jsonSchemaOf(spec.schema))}. Fix the arguments and call the tool again.`
      }
    }
    try {
      const args = parsed.data as Record<string, unknown>
      if (this.files && FILE_SPECS.includes(spec)) return await this.runFile(this.files, name, args)
      if (this.skills && SKILL_SPECS.includes(spec))
        return await this.runSkill(this.skills, name, args)
      // the terminal is persistent, so say where to run or it stays wherever the last command left it
      if (name === 'run_command' && !args['cwd'] && this.workspace) args['cwd'] = this.workspace()
      return await this.terminal.call({ tool: name, ...args })
    } catch (e) {
      return {
        ok: false,
        text: `ERROR: ${name} failed: ${e instanceof Error ? e.message : String(e)}`,
        ...(e instanceof JailError ? { refused: true } : {})
      }
    }
  }

  private async runSkill(
    skills: SkillTools,
    tool: string,
    args: Record<string, unknown>
  ): Promise<ToolOutcome> {
    const a = args as { name: string; description: string; instructions: string }
    if (tool === 'load_skill') return { ok: true, text: skills.service.load(a.name) }
    const generation = this.generation
    const yes = await skills.approve(a.name, a.description, a.instructions)
    if (!yes || generation !== this.generation)
      return {
        ok: false,
        text: 'The user did not approve saving this skill. Do not try another way.'
      }
    skills.service.put(a.name, a.description, a.instructions)
    return { ok: true, text: `Saved the skill "${a.name}".` }
  }

  private runFile(files: FileTools, name: string, args: unknown): Promise<ToolOutcome> {
    const a = args as {
      path: string
      startLine?: number
      endLine?: number
      content: string
      oldText: string
      newText: string
      query: string
      ignoreCase: boolean
    }
    switch (name) {
      case 'read_file':
        return files.readFile(a.path, a.startLine, a.endLine)
      case 'write_file':
        return files.writeFile(a.path, a.content)
      case 'edit_file':
        return files.editFile(a.path, a.oldText, a.newText)
      case 'list_dir':
        return files.listDir(a.path)
      case 'search_files':
        return files.search(a.query, a.path, a.ignoreCase)
      default:
        return files.deleteFile(a.path)
    }
  }

  interrupt(): void {
    this.generation++
    this.files?.interrupt()
    this.terminal.interrupt()
  }
}
