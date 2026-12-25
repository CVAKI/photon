import { planPrompt } from '@shared/work-mode'
import type { Hunk } from '@shared/hunks'
import { restoredItems } from '../restore'
import { create } from 'zustand'
import type { AgentToolCall, KeyName } from '@shared/agent-tools'
import type { AgentEvent } from '@shared/agent-events'
import type { AgentId } from '@shared/agents'

export type ChatItem =
  | { kind: 'user'; id: string; text: string }
  | { kind: 'assistant'; id: string; text: string; streaming: boolean }
  | {
      kind: 'tool'
      id: string
      name: string
      args: string
      /** The sub-agent that made this call, if any. */
      agent?: AgentId
      status: 'running' | 'ok' | 'error'
      output?: string
      /** Date.now() when the call started / ended (for the seconds counter). */
      startedAt?: number
      endedAt?: number
    }
  | { kind: 'plan'; id: string; steps: string[]; done?: boolean }
  | { kind: 'notice'; id: string; text: string; tone: 'info' | 'error'; canContinue?: boolean }
  | {
      kind: 'verify'
      id: string
      round: number
      results: { name: string; command: string; ok: boolean; summary: string }[]
    }
  | {
      kind: 'approval'
      id: string
      /** The id main waits on. */
      requestId: string
      tool: string
      action: string
      reason: string
      category: string
      diff?: string
      hunks?: Hunk[]
      canAlways: boolean
      decision?: 'approve' | 'deny' | 'always' | 'stopped'
    }

interface ChatState {
  items: ChatItem[]
  busy: boolean
  /** What the agent is doing now (Thinking, Planning, Checking…). */
  status: string
  send: (text: string) => void
  runPlan: (id: string, steps: string[]) => void
  stop: () => void
  /** Starts a new conversation. */
  clear: () => void
  /** Listens to the agent from the start (App calls this once), so nothing is missed while another panel is open. */
  init: () => void
  decide: (id: string, decision: 'approve' | 'deny' | 'always', accepted?: number[]) => void
}

let uid = 0
const nextId = (): string => `m${++uid}`
let subscribed = false

const HELP = [
  'Terminal tools (WO-004 test commands, they run for real in the Agent tab):',
  '/run <command>      run in the Agent tab, wait for exit code',
  '/bg <command>       start a background job in its own tab (e.g. /bg npm run dev)',
  '/jobs               list background jobs',
  '/poll <job> [n]     status + last n lines of a job (e.g. /poll job-1)',
  '/stop <job>         Ctrl+C, then close the job',
  '/read [n]           last n lines of the Agent tab',
  '/keys <k> [k...]    send keys: ctrl-c ctrl-d ctrl-z enter esc tab up down left right space y n'
].join('\n')

type Slash = { call: AgentToolCall } | { reply: string }

// Dev harness for the agent terminal tools. WO-007's agent loop will call the same tools itself.
function parseSlash(text: string): Slash {
  const words = text.slice(1).split(/\s+/)
  const cmd = words[0] ?? ''
  const rest = words.slice(1)
  const arg = text.slice(1 + cmd.length).trim()
  switch (cmd) {
    case 'run':
      return arg
        ? { call: { tool: 'run_command', command: arg } }
        : { reply: 'Usage: /run <command>' }
    case 'bg':
      return arg
        ? { call: { tool: 'run_command', command: arg, background: true } }
        : { reply: 'Usage: /bg <command>' }
    case 'read':
      return { call: { tool: 'read_terminal', lines: Number.parseInt(rest[0] ?? '', 10) || 50 } }
    case 'keys':
      return rest.length
        ? { call: { tool: 'send_keys', keys: rest as KeyName[] } }
        : { reply: 'Usage: /keys ctrl-c enter y n …' }
    case 'jobs':
      return { call: { tool: 'list_jobs' } }
    case 'poll':
      return rest[0]
        ? {
            call: {
              tool: 'job_status',
              job: rest[0],
              lines: Number.parseInt(rest[1] ?? '', 10) || 50
            }
          }
        : { reply: 'Usage: /poll <job> [lines]' }
    case 'stop':
      return rest[0]
        ? { call: { tool: 'stop_job', job: rest[0] } }
        : { reply: 'Usage: /stop <job>' }
    case 'help':
      return { reply: HELP }
    default:
      return { reply: `Unknown command /${cmd}. Try /help.` }
  }
}

// The chat is a view of the agent's events (main process: AgentRuntime). Slash commands are the WO-004 dev harness.
export const useChat = create<ChatState>((set, get) => {
  const patch = (id: string, p: Partial<ChatItem>): void =>
    set((s) => ({ items: s.items.map((i) => (i.id === id ? ({ ...i, ...p } as ChatItem) : i)) }))

  const runTool = (call: AgentToolCall): void => {
    const id = nextId()
    const { tool, ...args } = call
    set((s) => ({
      items: [
        ...s.items,
        {
          kind: 'tool',
          id,
          name: tool,
          args: JSON.stringify(args),
          status: 'running',
          startedAt: Date.now()
        }
      ]
    }))
    const api = window.photon?.agent
    if (!api) {
      patch(id, {
        status: 'error',
        output: 'Agent tools only work inside the Phot(γ)n desktop app.'
      })
      return
    }
    api.tool(call).then(
      (r) => patch(id, { status: r.ok ? 'ok' : 'error', output: r.text, endedAt: Date.now() }),
      (e: unknown) => patch(id, { status: 'error', output: String(e) })
    )
  }

  const add = (item: ChatItem): void => set((s) => ({ items: [...s.items, item] }))
  const notice = (text: string, tone: 'info' | 'error' = 'info'): void =>
    add({ kind: 'notice', id: nextId(), text, tone })

  const onEvent = (e: AgentEvent): void => {
    switch (e.type) {
      case 'turn_start':
        set({ busy: true, status: 'Thinking' })
        break
      case 'status':
        set({ status: e.label })
        break
      case 'text': {
        const id = 'a-' + e.stepId
        set((s) => {
          const has = s.items.some((i) => i.id === id)
          return {
            items: has
              ? s.items.map((i) =>
                  i.id === id && i.kind === 'assistant' ? { ...i, text: i.text + e.delta } : i
                )
              : [...s.items, { kind: 'assistant', id, text: e.delta, streaming: true }]
          }
        })
        break
      }
      case 'tool_start':
        set((s) => ({
          items: [
            ...s.items.map((i) => (i.kind === 'assistant' ? { ...i, streaming: false } : i)),
            {
              kind: 'tool',
              id: 't-' + e.id,
              name: e.name,
              args: e.args,
              ...(e.agent ? { agent: e.agent } : {}),
              status: 'running',
              startedAt: Date.now()
            }
          ]
        }))
        break
      case 'tool_end':
        patch('t-' + e.id, {
          status: e.ok ? 'ok' : 'error',
          output: e.output,
          endedAt: Date.now()
        })
        break
      case 'notice':
        // saved every turn, so it says nothing: only show memory lines that have news
        if (e.text === 'Memory chat summary updated') break
        if (e.canContinue)
          add({ kind: 'notice', id: nextId(), text: e.text, tone: 'info', canContinue: true })
        else notice(e.text)
        break
      case 'plan':
        add({ kind: 'plan', id: nextId(), steps: e.steps })
        break
      case 'verify':
        set((s) => ({
          items: [
            ...s.items.map((i) => (i.kind === 'assistant' ? { ...i, streaming: false } : i)),
            {
              kind: 'verify',
              id: 'v-' + e.round + '-' + s.items.length,
              round: e.round,
              results: e.results
            }
          ]
        }))
        break
      case 'approval_request':
        set((s) => ({
          items: [
            ...s.items.map((i) => (i.kind === 'assistant' ? { ...i, streaming: false } : i)),
            {
              kind: 'approval',
              id: 'ap-' + e.id,
              requestId: e.id,
              tool: e.tool,
              action: e.action,
              reason: e.reason,
              category: e.category,
              ...(e.diff ? { diff: e.diff } : {}),
              ...(e.hunks ? { hunks: e.hunks } : {}),
              canAlways: e.canAlways
            }
          ]
        }))
        break
      case 'approval_resolved':
        patch('ap-' + e.id, { decision: e.decision === 'stopped' ? 'stopped' : e.decision })
        break
      case 'error':
        notice(e.message, 'error')
        break
      case 'turn_end':
        set((s) => ({
          busy: false,
          items: s.items.map((i) =>
            i.kind === 'assistant'
              ? { ...i, streaming: false }
              : i.kind === 'approval' && !i.decision
                ? { ...i, decision: 'stopped' }
                : i.kind === 'tool' && i.status === 'running'
                  ? { ...i, status: 'error', output: i.output ?? 'Stopped.', endedAt: Date.now() }
                  : i
          )
        }))
        break
    }
  }

  return {
    items: [],
    busy: false,
    status: 'Thinking',
    runPlan: (id, steps) => {
      if (get().busy || !steps.length) return
      patch(id, { steps, done: true })
      get().send(planPrompt(steps))
    },
    init: () => {
      const api = window.photon?.agent
      if (!api || subscribed) return
      subscribed = true
      api.onEvent(onEvent)
      void api.restore?.()?.then((msgs) => {
        // an early notice must not stop the chat from coming back
        if (!msgs?.length || get().items.some((i) => i.kind !== 'notice')) return
        set({
          items: [
            ...restoredItems(msgs, nextId),
            ...get().items,
            {
              kind: 'notice',
              id: nextId(),
              text: 'Restored your last chat. Press New chat to start fresh.',
              tone: 'info'
            }
          ]
        })
      })
    },
    send: (text) => {
      if (!text.trim()) return
      const t = text.trim()
      if (t.startsWith('/')) {
        add({ kind: 'user', id: nextId(), text: t })
        const p = parseSlash(t)
        if ('call' in p) runTool(p.call)
        else add({ kind: 'assistant', id: nextId(), text: p.reply, streaming: false })
        return
      }
      if (get().busy) return
      add({ kind: 'user', id: nextId(), text: t })
      const api = window.photon?.agent
      if (!api) {
        notice('The agent only works inside the Phot(γ)n desktop app.', 'error')
        return
      }
      get().init()
      set({ busy: true })
      api.run(t).then(
        (r) => {
          if (!r.ok) {
            set({ busy: false })
            notice(r.error ?? 'The agent could not start.', 'error')
          }
        },
        (e: unknown) => {
          set({ busy: false })
          notice(String(e), 'error')
        }
      )
    },
    stop: () => {
      window.photon?.agent.stop()
    },
    clear: () => {
      window.photon?.agent.reset()
      set({ items: [], busy: false })
    },
    decide: (id, decision, accepted) => {
      const item = get().items.find((i) => i.id === id)
      if (item?.kind !== 'approval' || item.decision) return
      patch(id, { decision })
      void window.photon?.safety.decide(item.requestId, decision, ...(accepted ? [accepted] : []))
    }
  }
})
