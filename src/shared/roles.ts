import { z } from 'zod'
import { PROVIDER_IDS } from './providers'

/** WO-020: which model does which job. A role that is not set uses the chat's default model. */
export const MODEL_ROLES = ['planner', 'coder', 'fast', 'strong'] as const
export type ModelRole = (typeof MODEL_ROLES)[number]

export const ROLE_HELP: Record<ModelRole, string> = {
  planner: 'Writes plans (plan mode)',
  coder: 'Does the work',
  fast: 'Side jobs: memory notes and condensing old messages',
  strong: 'Takes over after failed checks (see below)'
}

const Step = z.object({ provider: z.enum(PROVIDER_IDS), model: z.string().trim().min(1).max(200) })

export const RolesSchema = z.object({
  planner: Step.optional(),
  coder: Step.optional(),
  fast: Step.optional(),
  strong: Step.optional(),
  /** Use "strong" after this many failed check rounds. 0 = never. */
  escalateAfter: z.number().int().min(0).max(3).default(0)
})
export type Roles = z.infer<typeof RolesSchema>
