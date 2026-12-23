import { describe, expect, it } from 'vitest'
import type { AgentEvent } from '@shared/agent-events'
import type { ToolOutcome } from '@shared/agent-tools'
import type { ChatRequest, StreamChunk } from '../../src/main/gateway/adapters'
import { AgentRuntime } from '../../src/main/agent/runtime'
import { availableAgents, ROLES } from '../../src/main/agent/orchestrator'
import type { ToolHost } from '../../src/main/agent/tools'

const NAMES = [
  'run_command',
  'write_file',
  'read_file',
  'web_search',
  'fetch_url',
  'find_tool',
  'install_tool'
]
const say = (text: string): StreamChunk[] => [{ type: 'text', text } as StreamChunk]
const call = (name: string, args: object, id = 'c1'): StreamChunk[] => [
  { type: 'tool_call', id, name, args } as StreamChunk
]
const hand = (agent: string, task = 'do it'): StreamChunk[] => call('delegate', { agent, task })

function setup(
  steps: StreamChunk[][],
  run: (name: string) => ToolOutcome = () => ({ ok: true, text: 'fine' }),
  delegation = true
) {
  const requests: Omit<ChatRequest, 'model'>[] = []
  const events: AgentEvent[] = []
  const executed: string[] = []
  const logged: { agent: string; ok: boolean }[] = []
  let n = 0
  const tools: ToolHost = {
    defs: () => NAMES.map((name) => ({ name, description: name, parameters: {} })),
    names: () => NAMES,
    execute: async (name) => {
      executed.push(name)
      return run(name)
    },
    interrupt: () => undefined
  }
  const rt = new AgentRuntime({
    stream: (_chain, req) => {
      requests.push({ ...req, messages: [...req.messages] })
      const s = steps[n++] ?? say('(no more steps)')
      return (async function* () {
        for (const c of s) yield c
      })()
    },
    resolveChain: async () => [{ providerId: 'x', model: 'y' }] as never,
    tools,
    workspace: () => 'C:\\work',
    emit: (e) => events.push(e),
    delegation,
    onDelegate: (i) => logged.push({ agent: i.agent, ok: i.ok })
  })
  return { rt, requests, events, executed, logged }
}

const toolNames = (r: Omit<ChatRequest, 'model'>): string[] => (r.tools ?? []).map((t) => t.name)
const toolReply = (r: Omit<ChatRequest, 'model'>): string =>
  r.messages.filter((m) => m.role === 'tool').at(-1)?.content ?? ''

describe('delegate', () => {
  it('is offered only when delegation is on', async () => {
    const on = setup([say('hi')])
    await on.rt.run('hello')
    expect(toolNames(on.requests[0]!)).toContain('delegate')
    const off = setup([say('hi')], undefined, false)
    await off.rt.run('hello')
    expect(toolNames(off.requests[0]!)).not.toContain('delegate')
  })

  it('runs a sub-agent with its own tools and history, labels its calls and returns a report', async () => {
    const t = setup([
      hand('researcher', 'find the version'),
      call('web_search', { query: 'v' }),
      say('RESULT: 1.2'),
      say('done')
    ])
    await t.rt.run('secret user wording')
    const sub = t.requests[1]!
    expect(toolNames(sub).sort()).toEqual(['fetch_url', 'web_search'])
    expect(JSON.stringify(sub.messages)).not.toContain('secret user wording')
    expect(t.events).toContainEqual(
      expect.objectContaining({ type: 'tool_start', name: 'web_search', agent: 'researcher' })
    )
    const report = toolReply(t.requests[3]!)
    expect(report).toContain('RESULT: 1.2')
    expect(report).toContain('web_search ok')
    expect(t.logged).toEqual([{ agent: 'researcher', ok: true }])
  })

  it('refuses a tool outside the role, and never lets a sub-agent delegate', async () => {
    const t = setup([
      hand('researcher'),
      call('run_command', { command: 'dir' }),
      hand('coder'),
      say('RESULT: none'),
      say('done')
    ])
    await t.rt.run('go')
    expect(t.executed).toEqual([])
  })

  it('tells the supervisor what the user denied', async () => {
    const t = setup(
      [
        hand('terminal'),
        call('run_command', { command: 'del a' }),
        say('RESULT: could not'),
        say('ok')
      ],
      () => ({ ok: false, text: 'The user denied this action: del a\nReplan.' })
    )
    await t.rt.run('go')
    expect(toolReply(t.requests[3]!)).toContain('DENIED by the user: run_command')
  })

  it('ends the whole turn when a sub-agent hits a blocked action', async () => {
    const t = setup(
      [hand('coder'), call('run_command', { command: 'format d:' }), say('never')],
      () => ({ ok: false, text: 'Blocked: no.', refused: true, notice: 'a command was blocked.' })
    )
    await t.rt.run('go')
    expect(t.requests).toHaveLength(2)
    expect(t.events).toContainEqual({ type: 'notice', text: 'Stopped: a command was blocked.' })
  })

  it('stops a sub-agent at its step budget', async () => {
    const loop = Array.from({ length: ROLES.researcher.steps }, (_, i) =>
      call('web_search', { query: `q${i}` })
    )
    let k = 0
    const t = setup([hand('researcher'), ...loop, say('ok')], () => ({ ok: true, text: `r${k++}` }))
    await t.rt.run('go')
    expect(t.executed).toHaveLength(ROLES.researcher.steps)
    expect(toolReply(t.requests.at(-1)!)).toContain('Ran out of steps')
  })

  it('keeps the report when the steps run out, and names who really ran', async () => {
    const loop = Array.from({ length: ROLES.hunter.steps }, (_, i) =>
      call('find_tool', { query: `q${i}` })
    )
    let k = 0
    const t = setup([hand('hunter'), ...loop, say('RESULT: installed qrcode'), say('ok')], () => ({
      ok: true,
      text: `r${k++}`
    }))
    await t.rt.run('go')
    expect(toolReply(t.requests.at(-1)!)).toContain('RESULT: installed qrcode')
    expect(t.events).toContainEqual({ type: 'notice', text: 'Sub-agents that ran: Tool-Hunter.' })
  })

  it('stops the main agent doing a named specialist part until it has run', async () => {
    const t = setup([
      call('write_file', { path: 'qr.js' }),
      hand('coder'),
      say('RESULT: written'),
      call('write_file', { path: 'b.js' }),
      say('done')
    ])
    await t.rt.run('Use delegate: Coder writes qr.js')
    expect(toolReply(t.requests[1]!)).toContain('gave this part to Coder')
    expect(t.executed).toEqual(['write_file'])
  })

  it('does not hold back tools when nobody was named', async () => {
    const t = setup([call('write_file', { path: 'a' }), say('done')])
    await t.rt.run('write a file for the coder')
    expect(t.executed).toEqual(['write_file'])
  })

  it('cuts off a sub-agent that keeps calling tools it does not have, keeping the install', async () => {
    const t = setup(
      [
        hand('hunter'),
        call('install_tool', { name: 'qrcode' }),
        call('run_command', { command: 'a' }),
        call('run_command', { command: 'b' }),
        call('run_command', { command: 'c' }),
        say('ok')
      ],
      () => ({ ok: true, text: 'Installed qrcode 1.5.4' })
    )
    await t.rt.run('go')
    const report = toolReply(t.requests.at(-1)!)
    expect(report).toContain('Stopped early')
    expect(report).toContain('Installed qrcode 1.5.4')
  })

  it('limits delegations per message', async () => {
    const pair = [hand('researcher'), say('RESULT: x')]
    const t = setup([
      ...pair,
      ...pair,
      ...pair,
      ...pair,
      ...pair,
      ...pair,
      hand('researcher'),
      say('ok')
    ])
    await t.rt.run('go')
    expect(toolReply(t.requests.at(-1)!)).toContain('limit for one message')
  })

  it('Stop during a sub-agent ends the turn', async () => {
    const t = setup([hand('terminal'), call('run_command', { command: 'x' })], () => {
      t.rt.stop()
      return { ok: true, text: 'fine' }
    })
    await t.rt.run('go')
    expect(t.requests).toHaveLength(2)
    expect(t.events.at(-1)).toEqual({ type: 'turn_end', reason: 'stopped' })
  })

  it('offers only specialists whose tools exist', () => {
    expect(availableAgents(['run_command'])).toEqual(['terminal'])
  })
})
