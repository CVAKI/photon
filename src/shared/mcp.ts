import { z } from 'zod'

/** WO-019: Model Context Protocol servers. */
export const McpServerInput = z
  .object({
    name: z.string().regex(/^[a-z0-9][a-z0-9-]{0,19}$/, 'Name: a-z, 0-9 and "-", up to 20.'),
    transport: z.enum(['stdio', 'http']),
    command: z.string().max(500).default(''),
    args: z.array(z.string().max(1000)).max(50).default([]),
    url: z.string().max(2000).default(''),
    /** Environment variables (stdio) or headers (HTTP). Stored encrypted. */
    secrets: z.record(z.string().min(1).max(200), z.string().max(8000)).default({})
  })
  .refine((s) => (s.transport === 'stdio' ? !!s.command.trim() : /^https?:\/\//i.test(s.url)), {
    message: 'Give a command (stdio) or an http(s) address (HTTP).'
  })
export type McpServerInput = z.input<typeof McpServerInput>

export type McpStatus = 'off' | 'starting' | 'ready' | 'failed'

export interface McpServerState {
  name: string
  transport: 'stdio' | 'http'
  target: string
  /** Names only. Values never leave the main process. */
  secretNames: string[]
  /** On for the current workspace. */
  enabled: boolean
  status: McpStatus
  error?: string
  tools: string[]
}
