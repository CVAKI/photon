import { z } from 'zod'
import type { AgentId } from './agents'
import type { ApprovalRequest, Decision } from './safety'

export const AgentRunSchema = z.object({
  text: z.string().trim().min(1).max(20_000),
  mode: z.enum(['normal', 'plan', 'review', 'loop']).optional()
})

/** What the agent runtime tells the chat window, live, while a turn runs (main -> renderer). */
export type AgentEvent =
  | { type: 'turn_start' }
  /** What the agent is doing now, shown beside the spinner. */
  | { type: 'status'; label: string }
  /** WO-018: the steps of a plan-mode answer, for the editable plan card. */
  | { type: 'plan'; steps: string[] }
  /** Streamed assistant text. All deltas of one model call share a stepId. */
  | { type: 'text'; stepId: string; delta: string }
  /** agent: set when a sub-agent made the call. */
  | { type: 'tool_start'; id: string; name: string; args: string; agent?: AgentId }
  | { type: 'tool_end'; id: string; ok: boolean; output: string }
  | { type: 'notice'; text: string; canContinue?: boolean }
  /** WO-017: one round of project checks after file edits. */
  | {
      type: 'verify'
      round: number
      results: { name: string; command: string; ok: boolean; summary: string }[]
    }
  /** A risky action waits for the user (WO-013). */
  | ({ type: 'approval_request' } & ApprovalRequest)
  /** An open card was closed without an answer (Stop or New chat). */
  | { type: 'approval_resolved'; id: string; decision: Decision | 'stopped' }
  | { type: 'error'; message: string }
  | { type: 'turn_end'; reason: 'done' | 'stopped' | 'error' | 'step_limit' }
