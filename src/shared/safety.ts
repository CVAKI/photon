import type { Hunk } from './hunks'

/** WO-013 Part A: command risk tiers, approval modes and the audit log. Shared by main, IPC and the chat window. */

export type Tier = 'safe' | 'approval' | 'blocked'

/** Ask always: every change asks. Ask for risky (default): only risky actions ask. Auto: risky actions run unasked, except the ones marked so. */
export const APPROVAL_MODES = ['ask-all', 'ask-risky', 'auto'] as const
export type ApprovalMode = (typeof APPROVAL_MODES)[number]

export interface Verdict {
  tier: Tier
  /** Short machine name: install, delete, download, outside-workspace, obfuscated, ... */
  category: string
  /** One plain sentence for the approval card and the audit log. */
  reason: string
  /**
   * For tier approval: Auto mode may run it without asking. False for installs, downloaded or hidden code,
   * system changes and anything that touches files outside the allowed folders: those ask in every mode.
   */
  auto: boolean
  /** Identifies "the same kind of action" for Always for this session. */
  ruleKey: string
  /** Files this command downloads: running one of them later needs approval. */
  downloads?: string[]
}

export type Decision = 'approve' | 'always' | 'deny'

/** What the chat shows (and the user answers) before a risky action runs. */
export interface ApprovalRequest {
  /** WO-018 review mode: what would change. */
  diff?: string
  /** A file edit split into changes the user can pick from. */
  hunks?: Hunk[]
  id: string
  tool: string
  /** The exact command or action. */
  action: string
  reason: string
  category: string
  /** False when the action is marked "asks in every mode": no Always button. */
  canAlways: boolean
}

export type AuditDecision =
  'safe' | 'auto' | 'rule' | 'approved' | 'always' | 'denied' | 'blocked' | 'stopped'

export interface AuditEntry {
  id: number
  at: number
  tool: string
  action: string
  tier: Tier
  category: string
  mode: ApprovalMode
  decision: AuditDecision
  /** The reason, or what happened. */
  detail: string
  ok: boolean | null
}

export interface SafetyState {
  mode: ApprovalMode
  /** WO-018: every file edit and command waits for the user. */
  reviewEdits: boolean
  /** How many steps the agent may take for one message before it stops. */
  maxSteps: number
}

export const STEPS = { min: 5, max: 200, default: 25 }
