import { resolve } from 'node:path'
import { textToolCall } from './text-call'
import {
  changeOf,
  failureKey,
  isSmall,
  reviewRequest,
  verdictOf,
  LOOP_NOTE,
  PROPOSE_NOTE,
  APPROVED_PREFIX,
  ASKS_FOR_PLAN,
  PROPOSE,
  PROPOSE_DEF,
  LOOP_ROUNDS,
  LOOP_TIME_BUDGET_MS,
  type Change
} from './loop'
import { PLAN_NOTE, PLAN_TOOLS, planSteps, type WorkMode } from '../../shared/work-mode'
import { randomUUID } from 'node:crypto'
import type { ToolOutcome } from '@shared/agent-tools'
import { AGENT_LABELS } from '@shared/agents'
import type { AgentEvent } from '@shared/agent-events'
import type { ChainStep } from '@shared/providers'
import type { ChatMessage, ChatRequest, StreamChunk } from '../gateway/adapters'
import { ProviderError } from '../gateway/errors'
import type { ModelRole } from '../../shared/roles'
import { buildSystemPrompt } from './prompt'
import { compact, SUMMARY_PROMPT } from '../memory/compactor'
import { soundsUnsure, WEB_NUDGE } from './unsure'
import { NUDGE, PLAN_NUDGE } from '../../shared/internal-messages'
import type { ToolHost } from './tools'
import { detectChecks, MAX_CHECKS, smokeCommands } from './verifier'
import {
  availableAgents,
  DELEGATE,
  delegateDef,
  MAX_DELEGATIONS,
  namedAgents,
  ownerOf,
  runDelegation,
  SUPERVISOR_NOTE,
  type DelegationResult
} from './orchestrator'

export interface RuntimeDeps {
  /** The gateway stream: key rotation and provider fallback happen behind it. */
  stream(chain: ChainStep[], req: Omit<ChatRequest, 'model'>): AsyncIterable<StreamChunk>
  /** Who answers: the fallback chain, or the chosen provider's default model. Empty = nothing chosen yet. */
  resolveChain(): Promise<ChainStep[]>
  tools: ToolHost
  workspace(): string
  /** Extra system prompt sections, read again for every model call (the skills index). */
  promptExtra?(): string[]
  /** WO-020: model roles. */
  router?: {
    chain(role: ModelRole, base: ChainStep[]): ChainStep[]
    escalate(failedRounds: number): boolean
  }
  emit(e: AgentEvent): void
  /** Session persistence hook (WO-010 stores these). Called for every message added to the history. */
  persist?(sessionId: string, message: ChatMessage): void
  /** Model calls allowed per user message. */
  maxSteps?: number | (() => number)
  /** Longest tool result (characters) handed back to the model. */
  maxResultChars?: number
  maxTokens?: number
  /** Long-term memory relevant to this message: a prompt section and a line for the user. */
  recall?(text: string, sessionId: string): Promise<{ prompt: string; sources: string } | null>
  /** Called after a turn that finished normally. */
  learn?(sessionId: string, user: string, answer: string): Promise<string | null> | void
  /** Older turns are summarized once the history is about this many tokens. */
  contextLimit?: number
  /** WO-017: run the project's tests/lint/typecheck after file edits, before a final answer. Off if omitted. */
  verify?: boolean
  /** WO-013 Part B: offer the delegate tool (specialist sub-agents). */
  delegation?: boolean
  /** Called after each delegation, for the audit log. */
  onDelegate?(info: { agent: string; task: string; ok: boolean }): void
}

const ABORT = Symbol('abort')

/** The same command with the same result this many times is going nowhere: tell the model. */
/** WO-017: at most this many verification rounds per user message, so a stuck project cannot loop forever. */
const MAX_VERIFY_ROUNDS = 2
/** WO-017: once a turn has run this long, no further verification is started. */
const VERIFY_TIME_BUDGET_MS = 4 * 60_000

const REPEAT_HINT_AT = 3
/** After this many such calls in one turn, stop before more requests are wasted. */
const REPEAT_STOP_AT = 6

const REPEAT_NOTE = `[repeat: this exact command has given this same result ${REPEAT_HINT_AT} or more times. Do not run it again. Try something different, or tell the user what is blocking you.]`

/** Keeps the start and the end of a long result (the end usually holds the error or the summary). */
export function limitResult(text: string, max: number): string {
  if (text.length <= max) return text
  const head = Math.floor(max * 0.4)
  const tail = max - head
  const cut = text.length - head - tail
  return `${text.slice(0, head)}\n[… ${cut} characters cut …]\n${text.slice(text.length - tail)}`
}

function errText(e: unknown): string {
  if (e instanceof ProviderError) return e.message
  return e instanceof Error ? e.message : String(e)
}

/**
 * The agent loop: model call -> tool calls -> results -> repeat, until the model answers without
 * tools, the step budget runs out, the user presses Stop, or something fails.
 */

export class AgentRuntime {
  /** Recalled notes, kept with the message they arrived with so the prompt prefix stays the same. */
  private notes = new WeakMap<ChatMessage, string>()
  private lastNote = ''
  private failedRounds = 0

  private route(role: ModelRole, base: ChainStep[]): ChainStep[] {
    return this.d.router?.chain(role, base) ?? base
  }

  private history: ChatMessage[] = []
  private mode: WorkMode = 'normal'
  private sessionId: string = randomUUID()
  private active: AbortController | null = null
  /** How often each command gave each result. Kept while a task is unfinished, so "continue" does not reset it. */
  private seen = new Map<string, number>()
  private seq = 0
  private recalled = ''
  private canPropose = false
  /** A plan was asked for and not written yet: "continue" must stay read only. */
  private planOpen = false
  /** Plan mode has read enough: no more tools, write the plan. */
  private wrapUp = false
  private maxResultChars: number
  private maxTokens: number

  constructor(private d: RuntimeDeps) {
    this.maxResultChars = d.maxResultChars ?? 12_000
    this.maxTokens = d.maxTokens ?? 4096
  }

  get running(): boolean {
    return this.active !== null
  }

  /** The id of the current chat (budgets per chat are measured against it). */
  get session(): string {
    return this.sessionId
  }

  get messages(): readonly ChatMessage[] {
    return this.history
  }

  get id(): string {
    return this.sessionId
  }

  /** New conversation. Stops a running turn first. */
  reset(): void {
    this.stop()
    this.history = []
    this.recalled = ''
    this.seen.clear()
    this.d.tools.newSession?.()
    this.sessionId = randomUUID()
  }

  /** Continues an earlier chat after a restart. Only its readable messages come back, not its tool calls. */
  resume(id: string, messages: ChatMessage[]): void {
    if (this.active || this.history.length > 0) return
    this.sessionId = id
    this.history = [...messages]
  }

  /** Halts the turn: the model stream is dropped and the running command gets Ctrl+C. */
  stop(): void {
    if (!this.active) return
    this.active.abort()
    this.d.tools.interrupt()
  }

  private add(m: ChatMessage): void {
    this.history.push(m)
    this.d.persist?.(this.sessionId, m)
  }

  async run(text: string, mode: WorkMode = 'normal'): Promise<void> {
    const { emit } = this.d
    if (this.active) {
      emit({ type: 'error', message: 'The agent is still working on the previous message.' })
      return
    }
    const ac = new AbortController()
    this.active = ac
    const approved = text.startsWith(APPROVED_PREFIX)
    if (mode === 'loop' && !approved && ASKS_FOR_PLAN.test(text)) mode = 'plan'
    if (mode === 'loop' && this.planOpen && /^\s*(continue|go on|keep going)\W*$/i.test(text))
      mode = 'plan'
    this.planOpen = mode === 'plan'
    this.wrapUp = false
    this.canPropose = mode === 'loop' && !approved
    this.mode = mode
    this.d.tools.setWorkMode?.(mode)
    emit({ type: 'turn_start' })
    let reason: Extract<AgentEvent, { type: 'turn_end' }>['reason'] = 'done'
    const aborted = new Promise<typeof ABORT>((res) =>
      ac.signal.addEventListener('abort', () => res(ABORT), { once: true })
    )
    try {
      const chain = await this.d.resolveChain()
      if (!chain.length) {
        emit({
          type: 'error',
          message:
            'No model is chosen yet. Open Providers, save a key and click a model to make it the default.'
        })
        reason = 'error'
        return
      }
      await this.shrink(chain, ac.signal, aborted)
      const memory = await this.d.recall?.(text, this.sessionId).catch(() => null)
      this.recalled = memory?.prompt ?? ''
      if (memory?.sources.trim()) emit({ type: 'notice', text: memory.sources })
      if (ac.signal.aborted) {
        reason = 'stopped'
        return
      }
      const userMessage: ChatMessage = { role: 'user', content: text }
      // volatile text goes at the end of the prompt, never into the cached system prompt
      if (this.recalled && this.recalled !== this.lastNote) {
        this.notes.set(userMessage, this.recalled)
        this.lastNote = this.recalled
      }
      this.failedRounds = 0
      this.add(userMessage)
      let steps = 0
      // read once per message, so changing the setting does not move the limit mid-task
      const set = this.d.maxSteps ?? 25
      const maxSteps = typeof set === 'function' ? set() : set
      // plan mode: the model tried to act or said nothing, so the next step gets no tools
      let planNow = false
      let planAsked = false
      // files the user said no to: no second way in during this message
      const deniedFiles = new Set<string>()
      let nudges = 0
      let repeats = 0
      let refusal = ''
      let refusalNotice = ''
      let toolCalls = 0
      let delegations = 0
      // WO-017
      let filesEdited = false
      const editedPaths = new Set<string>()
      // anything that may have changed something: too late to ask for plan approval
      let acted = false
      let proposed: string[] = []
      let rejectedSome = false
      // what the spinner says while the model works
      let phase = 'Thinking'
      const loop = mode === 'loop'
      const maxRounds = loop ? LOOP_ROUNDS : MAX_VERIFY_ROUNDS
      const changes: Change[] = []
      // loop mode: the last failure that is still open, and what it looked like
      let openFailure = ''
      let lastKey = ''
      let verifyRounds = 0
      let verifyChecks: Awaited<ReturnType<typeof detectChecks>> | null = null
      const turnStarted = Date.now()
      // which specialists really ran: shown by the app, so the answer cannot claim more
      const ran = new Set<string>()
      // specialists the user named: the main agent may not do their part before they have run
      let waiting = namedAgents(text, this.specialists())
      let searched = false
      const canSearch = this.d.tools.names().includes('web_search')
      for (;;) {
        if (ac.signal.aborted) {
          reason = 'stopped'
          break
        }
        if (steps >= maxSteps) {
          emit({
            type: 'notice',
            text: `Stopped after ${maxSteps} steps without finishing.`,
            canContinue: true
          })
          reason = 'step_limit'
          break
        }
        steps++
        this.wrapUp = this.mode === 'plan' && (planNow || steps > 6)
        emit({ type: 'status', label: phase })
        const step = await this.modelStep(chain, ac.signal, aborted)
        if (!step) {
          reason = 'stopped'
          break
        }
        if (!step.text.trim() && !step.calls.length) {
          // A reply with no words and no tool call is not an answer. Ending the turn here would look like the
          // agent froze in the middle of the work, so ask once, then say so.
          if (nudges < 1) {
            nudges++
            emit({ type: 'notice', text: 'The model sent an empty reply. Asking it to continue.' })
            if (mode === 'plan') planNow = true
            this.add({ role: 'user', content: mode === 'plan' ? PLAN_NUDGE : NUDGE })
            continue
          }
          emit({
            type: 'notice',
            text: 'The model sent an empty reply twice and stopped. Send a message to continue, or pick another model.'
          })
          reason = 'error'
          break
        }
        nudges = 0 // only empty replies in a row count
        this.add({
          role: 'assistant',
          content: step.text,
          ...(step.calls.length ? { toolCalls: step.calls } : {})
        })
        if (
          !step.calls.length &&
          canSearch &&
          !searched &&
          toolCalls === 0 &&
          soundsUnsure(step.text)
        ) {
          // A plain answer that admits it does not know: check the web once before giving up.
          searched = true
          emit({ type: 'notice', text: 'Not sure about that. Searching the web to check.' })
          this.add({ role: 'user', content: WEB_NUDGE })
          continue
        }
        // a plan-mode answer without numbered steps gives no plan card: ask once for the list
        if (!step.calls.length && mode === 'plan' && !planAsked && !planSteps(step.text).length) {
          planAsked = true
          planNow = true
          emit({ type: 'notice', text: 'No numbered plan yet. Asking for it.' })
          this.add({ role: 'user', content: PLAN_NUDGE })
          continue
        }
        if (!step.calls.length) {
          if (
            this.d.verify &&
            filesEdited &&
            verifyRounds < maxRounds &&
            Date.now() - turnStarted < (loop ? LOOP_TIME_BUDGET_MS : VERIFY_TIME_BUDGET_MS) &&
            !ac.signal.aborted
          ) {
            filesEdited = false
            let checkReport = ''
            let checksOk = true
            emit({ type: 'status', label: 'Checking' })
            phase = 'Thinking'
            if (verifyChecks === null) verifyChecks = await detectChecks(this.d.workspace())
            const page = verifyChecks.enabled ? await this.d.tools.webCheck?.() : null
            const commands = verifyChecks.commands.length
              ? verifyChecks.commands
              : smokeCommands(editedPaths)
            if (!verifyChecks.enabled) {
              // the project turned checks off for itself
            } else if (!commands.length && !page) {
              emit({
                type: 'notice',
                text: 'No automated checks (tests, lint, type-check) were found for this project, so the changes could not be verified automatically.'
              })
            } else {
              verifyRounds++
              const results: {
                name: string
                command: string
                ok: boolean
                summary: string
              }[] = []
              if (!verifyChecks.commands.length && commands.length)
                emit({
                  type: 'notice',
                  text: 'No tests were found for this project, so only a syntax check was run.'
                })
              for (const check of commands.slice(0, MAX_CHECKS)) {
                if (ac.signal.aborted) break
                const out = await Promise.race([
                  this.d.tools.execute('run_command', {
                    command: check.command,
                    timeoutSec: 600 // a test run often takes longer than the 60 s default
                  }),
                  aborted.then((): ToolOutcome => ({
                    ok: false,
                    text: 'Cancelled: the user pressed Stop.'
                  }))
                ])
                const summary = limitResult(out.text, 1200)
                results.push({ name: check.name, command: check.command, ok: out.ok, summary })
              }
              if (page) {
                const text = page.ok
                  ? page.text
                  : `${page.text}\nIf the user asked for this error, leave the code as it is and say so.`
                const summary = limitResult(text, 1200)
                results.push({ name: 'web console', command: 'reload page', ok: page.ok, summary })
              }
              if (results.length) {
                emit({ type: 'verify', round: verifyRounds, results })
                const report = results
                  .map((r) => `${r.ok ? 'PASS' : 'FAIL'} — ${r.name}: ${r.command}\n${r.summary}`)
                  .join('\n\n')
                const allOk = results.every((r) => r.ok)
                checkReport = report
                checksOk = allOk
                const key = failureKey(results)
                const repeated = loop && !allOk && key === lastKey
                if (!allOk) lastKey = key // a pass must not forget the review's last finding
                if (loop) openFailure = allOk ? '' : 'a check still fails'
                const more = verifyRounds < maxRounds && !repeated
                this.add({
                  role: 'user',
                  content:
                    `[Verification, round ${verifyRounds} of ${maxRounds}]\n${report}\n\n` +
                    (allOk
                      ? 'All checks passed. You may give your final answer now, and should say that checks passed.'
                      : more
                        ? (loop
                            ? 'Some checks failed. First say in one line what caused it, then plan again only for that part and fix it. '
                            : 'Some checks failed. Fix the problem, then finish, or explain in your final answer why you could not fix it. ') +
                          'Do not claim this is done without saying a check failed.'
                        : 'Some checks still fail and no verification attempts are left this turn. Your final answer must say which checks failed; do not claim the task is done.')
                })
                if (repeated)
                  emit({
                    type: 'notice',
                    text: 'Loop stopped: the same check failed the same way twice.'
                  })
                // after a repeat no further round starts, but the model still reports
                if (repeated) verifyRounds = maxRounds
                if (!allOk) this.failedRounds++
                if (!allOk && more) phase = 'Fixing'
                if (!allOk && (more || repeated)) continue
              }
            }
            if (loop && checksOk && changes.length) {
              // without checks, the review is what makes this a round
              if (!checkReport) verifyRounds++
              if (!isSmall(changes)) {
                emit({ type: 'status', label: 'Reviewing' })
                const verdict = await this.review(
                  chain,
                  reviewRequest(
                    rejectedSome
                      ? `${text}\n(The user rejected some changes on purpose. Their absence is not a problem.)`
                      : text,
                    changes,
                    checkReport
                  ),
                  ac.signal,
                  aborted
                )
                if (ac.signal.aborted) {
                  reason = 'stopped'
                  break
                }
                if (!verdict) {
                  emit({
                    type: 'notice',
                    text: 'The reviewer gave no verdict, so the change was not reviewed.'
                  })
                } else if (verdict.ok) {
                  openFailure = ''
                  emit({ type: 'notice', text: 'Review passed.' })
                } else {
                  openFailure = 'the review found problems'
                  this.failedRounds++
                  emit({ type: 'notice', text: `Review failed.\n${verdict.problems}` })
                  const key = 'review:' + verdict.problems.toLowerCase().replace(/\W+/g, ' ')
                  const repeated = key === lastKey
                  lastKey = key
                  if (verifyRounds < maxRounds && !repeated) {
                    this.add({
                      role: 'user',
                      content: `[Loop review, round ${verifyRounds} of ${maxRounds}]\n${verdict.problems}\n\nFirst say in one line what caused this, then plan again only for that part and fix it. If the reviewer is wrong, say why and do not change anything.`
                    })
                    phase = 'Fixing'
                    continue
                  }
                }
              }
            }
          }
          if (openFailure)
            emit({
              type: 'notice',
              text: `Loop finished without success: ${openFailure}. Undo can restore the files.`
            })
          if (mode === 'plan') {
            const planned = planSteps(step.text)
            if (planned.length) emit({ type: 'plan', steps: planned })
          }
          if (ran.size)
            emit({ type: 'notice', text: `Sub-agents that ran: ${[...ran].join(', ')}.` })
          // runs after the turn ends; its result is one line for the chat
          void Promise.resolve(this.d.learn?.(this.sessionId, text, step.text))
            .then((line) => {
              if (line) emit({ type: 'notice', text: line })
            })
            .catch(() => undefined)
          break
        }
        toolCalls += step.calls.length
        for (const call of step.calls) {
          if (proposed.length) {
            this.add({
              role: 'tool',
              toolCallId: call.id,
              content: 'Not run: waiting for the user to approve the plan.'
            })
            continue
          }
          if (call.name === PROPOSE && this.canPropose) {
            const raw = (call.args as { steps?: unknown } | null)?.steps
            const list = Array.isArray(raw)
              ? raw
                  .map((x) =>
                    String(x)
                      .replace(/^\s*(?:\d+[.)]|[-*])\s+/, '')
                      .trim()
                  )
                  .filter(Boolean)
              : []
            if (!acted && list.length) proposed = list
            this.add({
              role: 'tool',
              toolCallId: call.id,
              content: proposed.length
                ? 'The plan is shown to the user. Stop here.'
                : acted
                  ? 'ERROR: You already started making changes. Finish the task.'
                  : 'ERROR: steps must be a non-empty list of strings.'
            })
            continue
          }
          if (refusal) {
            this.add({
              role: 'tool',
              toolCallId: call.id,
              content: 'Not run: an earlier path was refused, so the turn ended.'
            })
            continue
          }
          if (ac.signal.aborted) {
            // every tool call needs an answer in the history, or the next request is rejected
            this.add({
              role: 'tool',
              toolCallId: call.id,
              content: 'Cancelled: the user pressed Stop before this ran.'
            })
            continue
          }
          const file = ['write_file', 'edit_file', 'delete_file'].includes(call.name)
            ? resolve(
                this.d.workspace(),
                String((call.args as { path?: unknown } | null)?.path ?? '')
              ).toLowerCase()
            : ''
          const delegating = call.name === DELEGATE && this.specialists().length > 0
          emit({
            type: 'tool_start',
            id: call.id,
            name: call.name,
            args: typeof call.args === 'string' ? call.args : JSON.stringify(call.args)
          })
          const owner = delegating ? undefined : ownerOf(call.name, waiting)
          // a delegation watches the abort signal itself, so its report survives Stop
          const out = deniedFiles.has(file)
            ? {
                ok: false,
                text: 'ERROR: Not run. The user denied a change to this file. Do not try again. Say what you wanted to change and ask what they want.'
              }
            : owner
              ? {
                  ok: false,
                  text: `ERROR: Not run. The user gave this part to ${AGENT_LABELS[owner]}. Call delegate with agent "${owner}" and put everything it needs in task. Do not do it yourself.`
                }
              : delegating
                ? await this.delegate(call.args, chain, ac.signal, ++delegations)
                : await Promise.race([
                    this.d.tools.execute(call.name, call.args),
                    aborted.then((): ToolOutcome => ({
                      ok: false,
                      text: 'Cancelled: the user pressed Stop.'
                    }))
                  ])
          const agent = delegating ? (out as DelegationResult).agent : undefined
          if (agent) {
            ran.add(AGENT_LABELS[agent])
            waiting = waiting.filter((id) => id !== agent)
          }
          let text = limitResult(out.text, this.maxResultChars)
          if (call.name === 'run_command') {
            // the run time and PowerShell's line wrapping and padding differ between identical runs
            const result = text.replace(/ · [\d.]+s\]/, ']').replace(/\s+/g, '')
            const key = JSON.stringify([call.args, result])
            const times = (this.seen.get(key) ?? 0) + 1
            this.seen.set(key, times)
            if (times >= REPEAT_HINT_AT) {
              repeats++
              text = `${REPEAT_NOTE}\n${text}`
            }
          }
          emit({ type: 'tool_end', id: call.id, ok: out.ok, output: text })
          if (!PLAN_TOOLS.includes(call.name)) {
            acted = true
            if (mode === 'plan') planNow = true
          }
          if (out.applied) rejectedSome = true
          if (file && (out as ToolOutcome).denied) deniedFiles.add(file)
          if (out.ok && ['write_file', 'edit_file', 'delete_file'].includes(call.name)) {
            filesEdited = true
            const path = (call.args as { path?: unknown }).path
            if (typeof path === 'string' && call.name !== 'delete_file') editedPaths.add(path)
            changes.push(changeOf(call.name, out.applied ?? call.args))
            phase = 'Working'
          } else if (
            !filesEdited &&
            ['read_file', 'list_dir', 'search_files'].includes(call.name)
          ) {
            if (phase === 'Thinking') phase = 'Planning'
          }
          this.add({ role: 'tool', toolCallId: call.id, content: text })
          if (out.refused) {
            refusal = out.text
            refusalNotice = out.notice ?? ''
          }
        }
        if (ac.signal.aborted) {
          reason = 'stopped'
          break
        }
        if (proposed.length) {
          // kept as text too, so the plan is still readable after a restart
          this.add({
            role: 'assistant',
            content: `Plan, waiting for you to press Run:\n${proposed.map((s, n) => `${n + 1}. ${s}`).join('\n')}`
          })
          emit({ type: 'plan', steps: proposed })
          break
        }
        // a model may quietly write somewhere else after a refusal, so the app ends the turn itself
        if (refusal) {
          emit({
            type: 'notice',
            text: refusalNotice
              ? `Stopped: ${refusalNotice}`
              : `Stopped: a path was refused and nothing was done there. ${refusal.replace(/^ERROR: /, '').split(' Do not use')[0]} Add the folder under Settings, or send a new message.`
          })
          this.add({
            role: 'assistant',
            content: 'That was refused, so nothing was run. I will not try it again.'
          })
          reason = 'error'
          break
        }
        if (repeats >= REPEAT_STOP_AT) {
          emit({
            type: 'notice',
            text: 'Stopped: the agent kept repeating commands with the same results. Change the request or pick a stronger model before continuing.'
          })
          reason = 'step_limit'
          break
        }
      }
    } catch (e) {
      if (ac.signal.aborted) reason = 'stopped'
      else {
        emit({ type: 'error', message: errText(e) })
        reason = 'error'
      }
    } finally {
      this.active = null
      if (reason === 'done') this.seen.clear()
      this.mode = 'normal'
      this.d.tools.setWorkMode?.('normal')
      emit({ type: 'turn_end', reason })
    }
  }

  private specialists(): ReturnType<typeof availableAgents> {
    return this.d.delegation && this.mode !== 'plan' ? availableAgents(this.d.tools.names()) : []
  }

  private async delegate(
    args: unknown,
    chain: ChainStep[],
    signal: AbortSignal,
    count: number
  ): Promise<ToolOutcome> {
    if (count > MAX_DELEGATIONS)
      return {
        ok: false,
        text: `ERROR: ${MAX_DELEGATIONS} delegations is the limit for one message. Finish the work yourself or report where it stands.`
      }
    const out: DelegationResult = await runDelegation(args, {
      stream: (req) => this.d.stream(this.route('coder', chain), { ...req, role: 'coder' }),
      tools: this.d.tools,
      workspace: this.d.workspace(),
      signal,
      maxTokens: this.maxTokens,
      limit: (t) => limitResult(t, this.maxResultChars),
      emit: this.d.emit,
      extra: this.d.promptExtra?.() ?? [],
      id: `d${++this.seq}`
    })
    if (out.agent) this.d.onDelegate?.({ agent: out.agent, task: out.task ?? '', ok: out.ok })
    return out
  }

  /** Compaction. If it fails, the history stays as it is. */
  private async shrink(
    chain: ChainStep[],
    signal: AbortSignal,
    aborted: Promise<typeof ABORT>
  ): Promise<void> {
    try {
      const next = await compact(
        this.history,
        this.d.contextLimit ?? 24_000,
        async (transcript) => {
          const work = (async () => {
            let out = ''
            for await (const c of this.d.stream(this.route('fast', chain), {
              role: 'fast',
              messages: [
                { role: 'system', content: SUMMARY_PROMPT },
                { role: 'user', content: transcript }
              ],
              maxTokens: 800,
              signal
            }))
              if (c.type === 'text') out += c.text
            return out
          })()
          work.catch(() => undefined)
          const r = await Promise.race([work, aborted])
          return r === ABORT ? '' : r
        }
      )
      if (!next) return
      this.history = next
      this.d.emit({ type: 'notice', text: 'Older messages were condensed to save context.' })
    } catch {
      // the request itself will report a provider problem
    }
  }

  /** One model call. Returns null when Stop was pressed. */
  private async modelStep(
    chain: ChainStep[],
    signal: AbortSignal,
    aborted: Promise<typeof ABORT>
  ): Promise<{
    text: string
    calls: { id: string; name: string; args: unknown }[]
  } | null> {
    const stepId = `s${++this.seq}`
    const agents = this.specialists()
    const defs = this.wrapUp
      ? []
      : [
          ...this.d.tools.defs(),
          ...(agents.length ? [delegateDef(agents)] : []),
          ...(this.canPropose ? [PROPOSE_DEF] : [])
        ]
    const messages: ChatMessage[] = [
      {
        role: 'system',
        content: buildSystemPrompt({
          workspace: this.d.workspace(),
          tools: defs,
          extra: [
            ...(agents.length ? [SUPERVISOR_NOTE] : []),
            ...(this.d.promptExtra?.() ?? []),
            ...(this.mode === 'plan' ? [PLAN_NOTE] : []),
            ...(this.wrapUp ? ['Stop reading now. Reply with the numbered plan only.'] : []),
            ...(this.canPropose ? [PROPOSE_NOTE] : []),
            ...(this.mode === 'loop' ? [LOOP_NOTE] : [])
          ]
        })
      },
      ...this.history.map((h) => {
        const note = this.notes.get(h)
        return note
          ? { ...h, content: `${h.content}\n\n[Added by Photon, not typed by the user]\n${note}` }
          : h
      })
    ]
    const role: ModelRole =
      this.mode === 'plan' || this.wrapUp
        ? 'planner'
        : this.d.router?.escalate(this.failedRounds)
          ? 'strong'
          : 'coder'
    const source = this.d.stream(this.route(role, chain), {
      role,
      messages,
      tools: defs,
      maxTokens: this.maxTokens,
      signal
    })
    const it = source[Symbol.asyncIterator]()
    let text = ''
    const calls: { id: string; name: string; args: unknown }[] = []
    for (;;) {
      const next = it.next()
      next.catch(() => undefined) // if Stop wins the race, a late failure is not reported
      const r = await Promise.race([next, aborted])
      if (r === ABORT) {
        void it.return?.()
        return null
      }
      if (r.done) break
      const c = r.value
      if (c.type === 'text') {
        text += c.text
        this.d.emit({ type: 'text', stepId, delta: c.text })
      } else if (c.type === 'tool_call') {
        calls.push({ id: c.id || `call_${stepId}_${calls.length}`, name: c.name, args: c.args })
      }
    }
    const printed = calls.length
      ? null
      : textToolCall(
          text,
          defs.map((d) => d.name)
        )
    if (printed) calls.push({ id: `call_${stepId}_0`, ...printed })
    return { text, calls }
  }

  /** A fresh request with no tools and none of the chat: only what the reviewer is given. */
  private async review(
    chain: ChainStep[],
    request: { system: string; user: string },
    signal: AbortSignal,
    aborted: Promise<typeof ABORT>
  ): Promise<ReturnType<typeof verdictOf>> {
    let out = ''
    try {
      const source = this.d.stream(this.route('coder', chain), {
        role: 'coder',
        messages: [
          { role: 'system', content: request.system },
          { role: 'user', content: request.user }
        ],
        tools: [],
        maxTokens: this.maxTokens,
        signal
      })
      const it = source[Symbol.asyncIterator]()
      for (;;) {
        const next = it.next()
        next.catch(() => undefined)
        const r = await Promise.race([next, aborted])
        if (r === ABORT) {
          void it.return?.()
          return null
        }
        if (r.done) break
        if (r.value.type === 'text') out += r.value.text
      }
    } catch {
      return null
    }
    return verdictOf(out)
  }
}
