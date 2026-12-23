import { randomUUID } from 'node:crypto'
import type { ToolOutcome } from '@shared/agent-tools'
import { AGENT_LABELS } from '@shared/agents'
import type { AgentEvent } from '@shared/agent-events'
import type { ChainStep } from '@shared/providers'
import type { ChatMessage, ChatRequest, StreamChunk } from '../gateway/adapters'
import { ProviderError } from '../gateway/errors'
import { buildSystemPrompt } from './prompt'
import { compact, SUMMARY_PROMPT } from '../memory/compactor'
import { soundsUnsure, WEB_NUDGE } from './unsure'
import type { ToolHost } from './tools'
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
  emit(e: AgentEvent): void
  /** Session persistence hook (WO-010 stores these). Called for every message added to the history. */
  persist?(sessionId: string, message: ChatMessage): void
  /** Model calls allowed per user message. */
  maxSteps?: number
  /** Longest tool result (characters) handed back to the model. */
  maxResultChars?: number
  maxTokens?: number
  /** Long-term memory relevant to this message: a prompt section and a line for the user. */
  recall?(text: string, sessionId: string): Promise<{ prompt: string; sources: string } | null>
  /** Called after a turn that finished normally. */
  learn?(sessionId: string, user: string, answer: string): Promise<string | null> | void
  /** Older turns are summarized once the history is about this many tokens. */
  contextLimit?: number
  /** WO-013 Part B: offer the delegate tool (specialist sub-agents). */
  delegation?: boolean
  /** Called after each delegation, for the audit log. */
  onDelegate?(info: { agent: string; task: string; ok: boolean }): void
}

const ABORT = Symbol('abort')

/** The same command with the same result this many times is going nowhere: tell the model. */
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
const NUDGE =
  'You stopped without a reply or a tool call. If the task is not finished, continue now with the next tool call. If it is finished, give your final answer.'

export class AgentRuntime {
  private history: ChatMessage[] = []
  private sessionId = randomUUID()
  private active: AbortController | null = null
  /** How often each command gave each result. Kept while a task is unfinished, so "continue" does not reset it. */
  private seen = new Map<string, number>()
  private seq = 0
  private recalled = ''
  private maxSteps: number
  private maxResultChars: number
  private maxTokens: number

  constructor(private d: RuntimeDeps) {
    this.maxSteps = d.maxSteps ?? 25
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

  /** New conversation. Stops a running turn first. */
  reset(): void {
    this.stop()
    this.history = []
    this.recalled = ''
    this.seen.clear()
    this.d.tools.newSession?.()
    this.sessionId = randomUUID()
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

  async run(text: string): Promise<void> {
    const { emit } = this.d
    if (this.active) {
      emit({ type: 'error', message: 'The agent is still working on the previous message.' })
      return
    }
    const ac = new AbortController()
    this.active = ac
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
      this.add({ role: 'user', content: text })
      let steps = 0
      let nudges = 0
      let repeats = 0
      let refusal = ''
      let refusalNotice = ''
      let toolCalls = 0
      let delegations = 0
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
        if (steps >= this.maxSteps) {
          emit({
            type: 'notice',
            text: `Stopped after ${this.maxSteps} steps without finishing. Send a message to let me continue.`
          })
          reason = 'step_limit'
          break
        }
        steps++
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
            this.add({ role: 'user', content: NUDGE })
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
        if (!step.calls.length) {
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
          const delegating = call.name === DELEGATE && this.specialists().length > 0
          emit({
            type: 'tool_start',
            id: call.id,
            name: call.name,
            args: typeof call.args === 'string' ? call.args : JSON.stringify(call.args)
          })
          const owner = delegating ? undefined : ownerOf(call.name, waiting)
          // a delegation watches the abort signal itself, so its report survives Stop
          const out = owner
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
        // a model may quietly write somewhere else after a refusal, so the app ends the turn itself
        if (refusal) {
          emit({
            type: 'notice',
            text: refusalNotice
              ? `Stopped: ${refusalNotice}`
              : `Stopped: a path was refused and nothing was done there. ${refusal.replace(/^ERROR: /, '').split(' Do not use')[0]} Add the folder under Settings, or send a new message.`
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
      emit({ type: 'turn_end', reason })
    }
  }

  private specialists(): ReturnType<typeof availableAgents> {
    return this.d.delegation ? availableAgents(this.d.tools.names()) : []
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
      stream: (req) => this.d.stream(chain, req),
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
            for await (const c of this.d.stream(chain, {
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
    const defs = [...this.d.tools.defs(), ...(agents.length ? [delegateDef(agents)] : [])]
    const messages: ChatMessage[] = [
      {
        role: 'system',
        content: buildSystemPrompt({
          workspace: this.d.workspace(),
          tools: defs,
          extra: [
            ...(agents.length ? [SUPERVISOR_NOTE] : []),
            ...(this.d.promptExtra?.() ?? []),
            ...(this.recalled ? [this.recalled] : [])
          ]
        })
      },
      ...this.history
    ]
    const source = this.d.stream(chain, {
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
    return { text, calls }
  }
}
