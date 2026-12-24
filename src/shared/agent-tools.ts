import { z } from 'zod'

// Keys the agent may send to a terminal (interactive programs, prompts, interrupting a command).
export const KEY_MAP = {
  'ctrl-c': '\x03',
  'ctrl-d': '\x04',
  'ctrl-z': '\x1a',
  enter: '\r',
  esc: '\x1b',
  tab: '\t',
  up: '\x1b[A',
  down: '\x1b[B',
  right: '\x1b[C',
  left: '\x1b[D',
  space: ' ',
  y: 'y',
  n: 'n'
} as const
export type KeyName = keyof typeof KEY_MAP

export const KeyNameSchema = z.enum([
  'ctrl-c',
  'ctrl-d',
  'ctrl-z',
  'enter',
  'esc',
  'tab',
  'up',
  'down',
  'right',
  'left',
  'space',
  'y',
  'n'
])

const job = z.string().min(1).max(40)

// Mirrors the artifact's run_command schema (background and name added for WO-004).
export const RunCommandArgs = z.object({
  tool: z.literal('run_command'),
  command: z.string().min(1).max(8000),
  cwd: z.string().max(1024).optional(),
  timeoutSec: z.number().int().min(1).max(1800).default(60),
  background: z.boolean().default(false),
  name: z.string().max(60).optional()
})
export const ReadTerminalArgs = z.object({
  tool: z.literal('read_terminal'),
  lines: z.number().int().min(1).max(500).default(50),
  job: job.optional()
})
export const SendKeysArgs = z.object({
  tool: z.literal('send_keys'),
  keys: z.array(KeyNameSchema).min(1).max(20),
  job: job.optional()
})
export const JobStatusArgs = z.object({
  tool: z.literal('job_status'),
  job,
  lines: z.number().int().min(1).max(500).default(50)
})
export const StopJobArgs = z.object({ tool: z.literal('stop_job'), job })
export const ListJobsArgs = z.object({ tool: z.literal('list_jobs') })

export const AgentToolCallSchema = z.discriminatedUnion('tool', [
  RunCommandArgs,
  ReadTerminalArgs,
  SendKeysArgs,
  JobStatusArgs,
  StopJobArgs,
  ListJobsArgs
])
export type AgentToolCall = z.input<typeof AgentToolCallSchema>
export type ParsedAgentToolCall = z.infer<typeof AgentToolCallSchema>

export interface ToolOutcome {
  ok: boolean
  /** Set when the user accepted only part of an edit: the arguments really used. */
  applied?: Record<string, unknown>
  /** What the model would read as the tool_result. */
  text: string
  /** The path jail (or a blocked command) refused the call: the turn ends so the user hears about it. */
  refused?: boolean
  /** The user pressed Deny on the approval card. */
  denied?: boolean
  /** What the chat shows when the turn ends because of a refusal. */
  notice?: string
}

/** Sent main -> renderer when main opens a terminal (a background job) that needs a tab. */
export interface AdoptedTerminal {
  id: string
  title: string
  shell: string
  jobId: string
}
