import { z } from 'zod'

export const AgentRunSchema = z.object({ text: z.string().trim().min(1).max(20_000) })

/** What the agent runtime tells the chat window, live, while a turn runs (main -> renderer). */
export type AgentEvent =
  | { type: 'turn_start' }
  /** Streamed assistant text. All deltas of one model call share a stepId. */
  | { type: 'text'; stepId: string; delta: string }
  | { type: 'tool_start'; id: string; name: string; args: string }
  | { type: 'tool_end'; id: string; ok: boolean; output: string }
  | { type: 'notice'; text: string }
  | { type: 'error'; message: string }
  | { type: 'turn_end'; reason: 'done' | 'stopped' | 'error' | 'step_limit' }
