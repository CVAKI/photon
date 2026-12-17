import { z } from 'zod'

export const ShellSchema = z.enum(['powershell', 'cmd'])
export type Shell = z.infer<typeof ShellSchema>

const dim = z.number().int().min(1).max(1000)

export const TermCreateSchema = z.object({
  shell: ShellSchema.optional(),
  cwd: z.string().max(1024).optional(),
  agent: z.boolean().optional(),
  cols: dim.optional(),
  rows: dim.optional()
})
export const TermWriteSchema = z.object({ id: z.string().max(64), data: z.string().max(1_000_000) })
export const TermResizeSchema = z.object({ id: z.string().max(64), cols: dim, rows: dim })
export const TermIdSchema = z.object({ id: z.string().max(64) })

export type TermCreateOpts = z.infer<typeof TermCreateSchema>

export type TermCreateResult =
  { ok: true; id: string; shell: string; pid: number } | { ok: false; error: string }
