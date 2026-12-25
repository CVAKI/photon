import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { ToolOutcome } from '@shared/agent-tools'
import type { AgentEvent } from '@shared/agent-events'
import {
  APPROVAL_MODES,
  STEPS,
  type ApprovalMode,
  type ApprovalRequest,
  type AuditDecision,
  type Decision,
  type Verdict
} from '@shared/safety'
import { AuditLog } from './audit-log'
import { classifyCommand, type ClassifyContext } from './classifier'

/** Tools that already ask the user themselves, with a dialog that shows more than a card could. */
const DIALOG_TOOLS = new Set(['delete_file', 'create_skill', 'install_tool', 'uninstall_tool'])
/** Tools that change things in the ask-always mode. */
const CHANGING_TOOLS = new Set(['run_command', 'run_linux', 'write_file', 'edit_file'])
const MCP_DESTRUCTIVE =
  /(delete|remove|drop|destroy|write|edit|move|rename|create|update|insert|push|merge|send|post|exec|run|kill|reset|truncate)/i
const DENIED_BY_USER = /did not approve|not approved|user declined|was stopped/i

export type GateResult =
  | { allow: true; auditId: number; dialog: boolean; accepted?: number[] }
  | { allow: false; outcome: ToolOutcome; auditId: number }

export interface SafetyDeps {
  audit: AuditLog
  /** Where the agent works and what it may touch, right now. */
  context: () => Omit<ClassifyContext, 'downloaded'>
  /** Sends an event to the chat window. */
  emit: (event: AgentEvent) => void
  /** Small JSON file with the chosen mode. */
  settingsFile: string
}

interface Pending {
  req: ApprovalRequest
  verdict: Verdict
  resolve: (d: Decision | 'stopped') => void
  accepted?: number[]
}

export const BLOCKED_TEXT = (reason: string): string =>
  `Blocked: ${reason} This is never allowed, in any mode, and the user cannot approve it. ` +
  'Do not try another way to do the same thing. Stop and tell the user what you wanted to do and why.'

/**
 * The gate every tool call goes through (WO-013, Part A): classify, then run, ask or refuse, and write the audit
 * row. The mode decides who asks:
 *   ask-all     every command and file change asks (reads do not)
 *   ask-risky   only actions in the approval tier ask (the default)
 *   auto        approval-tier actions run unasked, except those marked "asks in every mode" (installs,
 *               downloaded or hidden code, system changes, anything outside the allowed folders)
 * Blocked actions never run, in any mode. Delete, skill and install dialogs stay as they are.
 */
export class SafetyService {
  private modeNow: ApprovalMode = 'ask-risky'
  private review = false
  private steps = STEPS.default
  private rules = new Set<string>()
  private downloaded = new Set<string>()
  private pending = new Map<string, Pending>()

  constructor(private d: SafetyDeps) {
    try {
      const raw = JSON.parse(readFileSync(d.settingsFile, 'utf8')) as {
        mode?: string
        reviewEdits?: boolean
        maxSteps?: number
      }
      if (typeof raw.maxSteps === 'number') this.steps = clampSteps(raw.maxSteps)
      this.review = raw.reviewEdits === true
      if (APPROVAL_MODES.includes(raw.mode as ApprovalMode)) this.modeNow = raw.mode as ApprovalMode
    } catch {
      // first run: the default
    }
  }

  mode(): ApprovalMode {
    return this.modeNow
  }

  reviewEdits(): boolean {
    return this.review
  }

  maxSteps(): number {
    return this.steps
  }

  setMaxSteps(n: number): void {
    this.steps = clampSteps(n)
    this.save()
  }

  setReviewEdits(on: boolean): void {
    this.review = on
    this.rules.clear()
    this.save()
  }

  private save(): void {
    mkdirSync(dirname(this.d.settingsFile), { recursive: true })
    const tmp = `${this.d.settingsFile}.tmp`
    writeFileSync(
      tmp,
      JSON.stringify({ mode: this.modeNow, reviewEdits: this.review, maxSteps: this.steps }),
      'utf8'
    )
    renameSync(tmp, this.d.settingsFile)
  }

  setMode(mode: ApprovalMode): void {
    if (!APPROVAL_MODES.includes(mode)) throw new Error('unknown mode')
    this.modeNow = mode
    // "always for this session" was said under another mode: start clean
    this.rules.clear()
    this.save()
    this.d.audit.record({
      at: Date.now(),
      tool: 'settings',
      action: `Approval mode set to ${mode}`,
      tier: 'safe',
      category: 'mode',
      mode,
      decision: 'safe',
      detail: '',
      ok: true
    })
  }

  /** Web view calls ask in their own dialogs; this only writes them down. */
  web(tool: string, args: unknown, ok: boolean): void {
    this.d.audit.record({
      at: Date.now(),
      tool,
      action: `${tool} ${JSON.stringify(args)}`,
      tier: 'safe',
      category: 'web',
      mode: this.modeNow,
      decision: 'safe',
      detail: '',
      ok
    })
  }

  /** A New chat: session rules and the list of downloaded files start empty, open cards are closed. */
  resetSession(): void {
    this.rules.clear()
    this.downloaded.clear()
    this.stopPending()
  }

  /** The Stop button, or a new chat: cards still open count as denied. */
  stopPending(): void {
    for (const p of [...this.pending.values()]) p.resolve('stopped')
  }

  pendingCount(): number {
    return this.pending.size
  }

  /** The user pressed a button on a card. Unknown or already answered ids are ignored. */
  decide(id: string, decision: Decision, accepted?: number[]): boolean {
    const p = this.pending.get(id)
    if (!p) return false
    if (accepted) p.accepted = accepted
    p.resolve(decision)
    return true
  }

  /** Judges a tool call. Never throws. */
  async gate(
    tool: string,
    args: Record<string, unknown>,
    /** WO-018 review mode: always ask, and show this. */
    review?: string,
    hunks?: ApprovalRequest['hunks'],
    why?: string
  ): Promise<GateResult> {
    const { action, verdict } = this.assess(tool, args)
    const mode = this.modeNow
    const base = {
      at: Date.now(),
      tool,
      action,
      tier: verdict.tier,
      category: verdict.category,
      mode,
      ok: null
    }
    const record = (decision: AuditDecision, detail = verdict.reason): number =>
      this.d.audit.record({ ...base, decision, detail })

    if (verdict.tier === 'blocked') {
      const id = record('blocked')
      return {
        allow: false,
        auditId: id,
        outcome: {
          ok: false,
          text: BLOCKED_TEXT(verdict.reason),
          refused: true,
          notice: `a command was blocked and nothing was run. ${verdict.reason} It never runs, in any mode. Send a new message to continue.`
        }
      }
    }

    if (DIALOG_TOOLS.has(tool))
      return { allow: true, auditId: record('approved', 'Asks in its own dialog.'), dialog: true }

    const key = this.ruleKeyFor(tool, args, verdict)
    if (review === undefined && verdict.tier === 'approval' && verdict.auto && this.rules.has(key))
      return { allow: true, auditId: record('rule', 'Allowed for this session.'), dialog: false }

    const mustAsk =
      review !== undefined ||
      (mode === 'ask-all'
        ? CHANGING_TOOLS.has(tool) || tool.startsWith('mcp__')
        : mode === 'ask-risky'
          ? verdict.tier === 'approval'
          : verdict.tier === 'approval' && !verdict.auto)
    if (!mustAsk) {
      this.noteDownloads(verdict)
      return {
        allow: true,
        auditId: record(verdict.tier === 'approval' ? 'auto' : 'safe'),
        dialog: false
      }
    }

    const req: ApprovalRequest = {
      id: randomUUID(),
      tool,
      action,
      reason:
        review !== undefined
          ? (why ?? 'Review is on: nothing changes until you approve.')
          : verdict.tier === 'safe'
            ? 'Ask-always mode: every command and file change asks.'
            : verdict.reason,
      category: verdict.category,
      canAlways: review === undefined && verdict.auto,
      ...(review ? { diff: review } : {}),
      ...(hunks?.length ? { hunks } : {})
    }
    let accepted: number[] | undefined
    const decision = await this.ask(req, verdict, (a) => (accepted = a))
    if (decision === 'deny' || decision === 'stopped') {
      const id = record(
        decision === 'stopped' ? 'stopped' : 'denied',
        decision === 'stopped' ? 'Stopped before an answer.' : 'The user said no.'
      )
      return {
        allow: false,
        auditId: id,
        outcome: {
          ok: false,
          ...(decision === 'deny' ? { denied: true } : {}),
          text:
            decision === 'stopped'
              ? 'Cancelled: the user pressed Stop before answering the approval card.'
              : `The user denied this action: ${action}\nDo not run it again and do not look for another way to do the same thing. Replan: pick a safer approach, or ask the user what they want instead.`
        }
      }
    }
    if (decision === 'always' && verdict.auto) this.rules.add(key)
    this.noteDownloads(verdict)
    return {
      allow: true,
      auditId: record(decision === 'always' ? 'always' : 'approved', 'The user said yes.'),
      dialog: false,
      ...(accepted ? { accepted } : {})
    }
  }

  /** After the call: how it went. A dialog tool's decision comes from what it reported. */
  finish(g: Extract<GateResult, { allow: true }>, out: ToolOutcome): void {
    if (g.dialog) {
      const denied = !out.ok && DENIED_BY_USER.test(out.text)
      this.d.audit.finish(g.auditId, {
        ok: out.ok,
        decision: denied ? 'denied' : 'approved',
        detail: denied
          ? 'The user said no in the dialog.'
          : out.ok
            ? 'The user said yes in the dialog.'
            : out.text.slice(0, 300)
      })
      return
    }
    this.d.audit.finish(g.auditId, { ok: out.ok })
  }

  // ---- internals

  private ask(
    req: ApprovalRequest,
    verdict: Verdict,
    picked: (accepted?: number[]) => void
  ): Promise<Decision | 'stopped'> {
    return new Promise((resolve) => {
      const done = (d: Decision | 'stopped'): void => {
        if (!this.pending.delete(req.id)) return
        if (d === 'stopped')
          this.d.emit({ type: 'approval_resolved', id: req.id, decision: 'stopped' })
        picked(entry.accepted)
        resolve(d)
      }
      const entry: Pending = { req, verdict, resolve: done }
      this.pending.set(req.id, entry)
      this.d.emit({ type: 'approval_request', ...req })
    })
  }

  private noteDownloads(v: Verdict): void {
    for (const f of v.downloads ?? []) this.downloaded.add(f.toLowerCase())
  }

  private assess(
    tool: string,
    args: Record<string, unknown>
  ): { action: string; verdict: Verdict } {
    const safe = (category: string, reason: string): Verdict => ({
      tier: 'safe',
      category,
      reason,
      auto: true,
      ruleKey: `safe:${tool}`
    })
    const ctx = this.d.context()
    switch (tool) {
      case 'run_command': {
        const command = String(args['command'] ?? '')
        const cwd =
          typeof args['cwd'] === 'string' && args['cwd'] ? String(args['cwd']) : ctx.workspace
        const v = classifyCommand(command, { ...ctx, workspace: cwd, downloaded: this.downloaded })
        return { action: command, verdict: v }
      }
      case 'run_linux':
        // reaching Windows from Linux is never allowed (catches the plain ways, not a sandbox)
        if (/\bdrvfs\b|wsl\.conf|\bmount\b.*\b[a-z]:/i.test(String(args['command'] ?? '')))
          return {
            action: `[Linux] ${String(args['command'])}`,
            verdict: {
              tier: 'blocked',
              category: 'linux',
              reason: 'This would give Linux access to Windows drives.',
              auto: false,
              ruleKey: 'run_linux'
            }
          }
        // auto: false = asks in every mode, with no "Always for this session"
        return {
          action: `[Linux] ${String(args['command'] ?? '')}`,
          verdict: {
            tier: 'approval',
            category: 'linux',
            reason: 'Runs as root in the Linux shell. It can reach your network.',
            auto: false,
            ruleKey: 'run_linux'
          }
        }
      case 'write_file':
        return {
          action: `write_file ${String(args['path'] ?? '')} (${String(args['content'] ?? '').length} characters)`,
          verdict: safe('file-write', 'Writes a file inside the allowed folders.')
        }
      case 'edit_file':
        return {
          action: `edit_file ${String(args['path'] ?? '')}`,
          verdict: safe('file-write', 'Edits a file inside the allowed folders.')
        }
      case 'delete_file':
        return {
          action: `delete_file ${String(args['path'] ?? '')}`,
          verdict: {
            tier: 'approval',
            category: 'delete',
            reason: 'Deletes a file (asks in its own dialog).',
            auto: false,
            ruleKey: 'delete_file'
          }
        }
      case 'create_skill':
        return {
          action: `create_skill ${String(args['name'] ?? '')}`,
          verdict: {
            tier: 'approval',
            category: 'skill',
            reason: 'Saves a skill (asks in its own dialog).',
            auto: false,
            ruleKey: 'create_skill'
          }
        }
      case 'install_tool':
      case 'uninstall_tool':
        return {
          action: `${tool} ${String(args['source'] ?? '')} ${String(args['name'] ?? '')}`.trim(),
          verdict: {
            tier: 'approval',
            category: 'install',
            reason: 'Installs or removes software (asks in its own dialog).',
            auto: false,
            ruleKey: tool
          }
        }
      default:
        // WO-019: we cannot know what a server's tool does, so it needs approval.
        // Destructive-looking names ask in every mode and cannot be allowed for the session.
        if (tool.startsWith('mcp__')) {
          const destructive = MCP_DESTRUCTIVE.test(tool.split('__').slice(2).join('__'))
          return {
            action: `${tool} ${compactArgs(args)}`.trim(),
            verdict: {
              tier: 'approval',
              category: 'mcp',
              reason: destructive
                ? 'This MCP tool looks like it changes or removes things.'
                : 'Calls a tool on an MCP server.',
              auto: !destructive,
              ruleKey: tool
            }
          }
        }
        return {
          action: `${tool} ${compactArgs(args)}`.trim(),
          verdict: safe('read', 'Reads or looks things up.')
        }
    }
  }

  private ruleKeyFor(tool: string, args: Record<string, unknown>, v: Verdict): string {
    if (tool === 'run_command' && v.tier === 'safe') {
      const first =
        String(args['command'] ?? '')
          .trim()
          .split(/\s+/)[0] ?? ''
      return `safe:run_command:${first.toLowerCase()}`
    }
    return v.ruleKey
  }
}

const clampSteps = (n: number): number =>
  Number.isFinite(n) ? Math.min(STEPS.max, Math.max(STEPS.min, Math.round(n))) : STEPS.default

function compactArgs(args: Record<string, unknown>): string {
  const s = JSON.stringify(args)
  return s === '{}' ? '' : s.length > 300 ? s.slice(0, 300) + '…' : s
}
