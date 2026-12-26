import { describe, expect, it, vi } from 'vitest'
import type { ToolOutcome } from '../../src/shared/agent-tools'
import type { AgentEvent } from '../../src/shared/agent-events'
import { ProviderError } from '../../src/main/gateway/errors'
import type { ChatRequest, StreamChunk } from '../../src/main/gateway/adapters'
import { AgentRuntime, limitResult } from '../../src/main/agent/runtime'
import { ToolRegistry, type ToolHost } from '../../src/main/agent/tools'
import { buildSystemPrompt } from '../../src/main/agent/prompt'

const CHAIN = [{ provider: 'openrouter' as const, model: 'm' }]

type Step = StreamChunk[] | Error | 'hang'
const text = (t: string): StreamChunk[] => [{ type: 'text', text: t }, { type: 'end' }]
const call = (id: string, name: string, args: unknown): StreamChunk[] => [
  { type: 'tool_call', id, name, args },
  { type: 'end' }
]

function setup(
  steps: Step[] | ((n: number) => Step),
  tools: Partial<ToolHost> = {},
  opts: { chain?: typeof CHAIN; maxSteps?: number; maxResultChars?: number } = {}
) {
  const events: AgentEvent[] = []
  const requests: Omit<ChatRequest, 'model'>[] = []
  const persisted: unknown[] = []
  let n = 0
  const host: ToolHost = {
    defs: () => [{ name: 'run_command', description: 'run', parameters: {} }],
    names: () => ['run_command'],
    execute: async () => ({ ok: true, text: '[exit code 0]\nhi' }),
    interrupt: () => undefined,
    ...tools
  }
  const rt = new AgentRuntime({
    stream: (_chain, req) => {
      requests.push(req)
      const s = typeof steps === 'function' ? steps(n) : (steps[n] ?? text('(no more steps)'))
      n++
      return (async function* () {
        if (s === 'hang') await new Promise(() => undefined)
        else if (s instanceof Error) throw s
        else for (const c of s) yield c
      })()
    },
    resolveChain: async () => opts.chain ?? CHAIN,
    tools: host,
    workspace: () => 'C:\\work',
    emit: (e) => events.push(e),
    persist: (_id, m) => persisted.push(m),
    maxSteps: opts.maxSteps,
    maxResultChars: opts.maxResultChars
  })
  return { rt, events, requests, persisted, host }
}

const types = (ev: AgentEvent[]) => ev.filter((e) => e.type !== 'status').map((e) => e.type)

describe('AgentRuntime loop', () => {
  it('model -> tool -> result -> answer, with live events and history', async () => {
    const execute = vi.fn(async (): Promise<ToolOutcome> => ({
      ok: true,
      text: '[exit code 0]\nhi'
    }))
    const t = setup(
      [
        [
          { type: 'text', text: 'Creating it. ' },
          ...call('c1', 'run_command', { command: 'node hello.js' })
        ],
        text('Done: it printed hi.')
      ],
      { execute }
    )
    await t.rt.run('create hello.js and run it')
    expect(types(t.events)).toEqual([
      'turn_start',
      'text',
      'tool_start',
      'tool_end',
      'text',
      'turn_end'
    ])
    expect(t.events.at(-1)).toEqual({ type: 'turn_end', reason: 'done' })
    expect(execute).toHaveBeenCalledWith('run_command', { command: 'node hello.js' })
    // the second request carries the tool call and its result back to the model
    const second = t.requests[1]!.messages
    expect(second.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'tool'])
    expect(second[2]).toMatchObject({ toolCalls: [{ id: 'c1', name: 'run_command' }] })
    expect(second[3]).toMatchObject({ toolCallId: 'c1', content: '[exit code 0]\nhi' })
    expect(second[0]!.content).toContain('C:\\work')
    expect(t.persisted).toHaveLength(4) // user, assistant+call, tool, assistant answer
    expect(t.requests[0]!.tools).toHaveLength(1)
  })

  it('keeps the conversation across messages, and reset forgets it', async () => {
    const t = setup([text('one'), text('two')])
    await t.rt.run('a')
    await t.rt.run('b')
    expect(t.requests[1]!.messages.map((m) => m.role)).toEqual([
      'system',
      'user',
      'assistant',
      'user'
    ])
    t.rt.reset()
    expect(t.rt.messages).toHaveLength(0)
  })

  it('invalid tool arguments come back to the model as an error, not a crash', async () => {
    const terminal = { call: vi.fn(), interrupt: vi.fn() }
    const reg = new ToolRegistry(terminal)
    const t = setup(
      [
        call('c1', 'run_command', { cmd: 'oops' }),
        call('c2', 'run_command', 'not json{'),
        text('fixed')
      ],
      { execute: (n, a) => reg.execute(n, a), defs: () => reg.defs() }
    )
    await t.rt.run('go')
    expect(terminal.call).not.toHaveBeenCalled()
    const tool1 = t.requests[1]!.messages.at(-1)!
    expect(tool1.content).toMatch(/^ERROR: Invalid arguments for run_command: command/)
    expect(tool1.content).toContain('Fix the arguments and call the tool again')
    expect(t.requests[2]!.messages.at(-1)!.content).toContain('not valid JSON')
    expect(t.events.at(-1)).toEqual({ type: 'turn_end', reason: 'done' })
  })

  it('enforces the step budget', async () => {
    const t = setup(() => call('c', 'run_command', { command: 'x' }), {}, { maxSteps: 3 })
    await t.rt.run('loop forever')
    expect(t.requests).toHaveLength(3)
    expect(t.events.at(-1)).toEqual({ type: 'turn_end', reason: 'step_limit' })
    expect(t.events.some((e) => e.type === 'notice')).toBe(true)
    // every tool call has an answer, so the conversation can continue
    const roles = t.rt.messages.map((m) => m.role)
    expect(roles.filter((r) => r === 'tool')).toHaveLength(3)
  })

  it('limits the size of tool results', async () => {
    const t = setup(
      [call('c', 'run_command', { command: 'x' }), text('ok')],
      {
        execute: async () => ({ ok: true, text: 'A'.repeat(500) + 'B'.repeat(500) })
      },
      { maxResultChars: 200 }
    )
    await t.rt.run('go')
    const result = String(t.requests[1]!.messages.at(-1)!.content)
    expect(result.length).toBeLessThan(260)
    expect(result).toMatch(/characters cut/)
    expect(result.startsWith('A')).toBe(true)
    expect(result.endsWith('B')).toBe(true)
  })

  it('limitResult keeps short text as is', () => {
    expect(limitResult('short', 100)).toBe('short')
  })

  it('reports a provider failure and can run again afterwards', async () => {
    const t = setup([
      new ProviderError('auth', 'No provider could answer. OpenRouter: bad key'),
      text('back')
    ])
    await t.rt.run('a')
    expect(t.events).toContainEqual({
      type: 'error',
      message: 'No provider could answer. OpenRouter: bad key'
    })
    expect(t.events.at(-1)).toEqual({ type: 'turn_end', reason: 'error' })
    t.events.length = 0
    await t.rt.run('b')
    expect(t.events.at(-1)).toEqual({ type: 'turn_end', reason: 'done' })
  })

  it('says so when no model is chosen yet', async () => {
    const t = setup([], {}, { chain: [] as never })
    await t.rt.run('hello')
    expect(t.events[1]).toMatchObject({ type: 'error' })
    expect(JSON.stringify(t.events[1])).toContain('Providers')
    expect(t.requests).toHaveLength(0)
  })

  it('nudges once when the model sends an empty reply, then carries on', async () => {
    const t = setup([
      call('c1', 'run_command', { command: 'x' }),
      [{ type: 'end' }],
      text('All done.')
    ])
    await t.rt.run('go')
    expect(t.events.some((e) => e.type === 'notice' && /empty reply/.test(e.text))).toBe(true)
    const last = t.requests[2]!.messages.at(-1)!
    expect(last.role).toBe('user')
    expect(String(last.content)).toMatch(/continue/i)
    // the empty reply itself is not kept in the history
    expect(
      t.requests[2]!.messages.filter((m) => m.role === 'assistant' && !m.content && !m.toolCalls)
    ).toHaveLength(0)
    expect(t.events.at(-1)).toEqual({ type: 'turn_end', reason: 'done' })
  })

  it('says so when the model stays silent after the nudge', async () => {
    const t = setup([
      call('c1', 'run_command', { command: 'x' }),
      [{ type: 'end' }],
      [{ type: 'end' }]
    ])
    await t.rt.run('go')
    expect(t.events.some((e) => e.type === 'notice' && /twice/.test(e.text))).toBe(true)
    expect(t.events.at(-1)).toEqual({ type: 'turn_end', reason: 'error' })
  })

  it('only counts empty replies in a row, so progress in between allows another nudge', async () => {
    const empty: StreamChunk[] = [{ type: 'end' }]
    const t = setup([empty, call('c1', 'run_command', { command: 'x' }), empty, text('All done.')])
    await t.rt.run('go')
    expect(t.events.some((e) => e.type === 'notice' && /twice/.test(e.text))).toBe(false)
    expect(t.requests).toHaveLength(4)
    expect(t.events.at(-1)).toEqual({ type: 'turn_end', reason: 'done' })
  })

  it('warns on the third identical result and stops a turn that keeps repeating', async () => {
    let ran = 0
    const t = setup((n) => call(`c${n}`, 'run_command', { command: 'node test.js' }), {
      execute: async () => ({ ok: false, text: `[exit code 1 · 0.${++ran}s]\nFAIL` })
    })
    await t.rt.run('go')
    const results = t.requests.at(-1)!.messages.filter((m) => m.role === 'tool')
    expect(String(results[1]!.content)).not.toContain('[repeat:')
    expect(String(results[2]!.content)).toContain('[repeat:')
    expect(ran).toBe(8)
    expect(t.requests).toHaveLength(8)
    expect(t.events.at(-1)).toEqual({ type: 'turn_end', reason: 'step_limit' })
  })

  it('sees the same result through different padding and line wrapping', async () => {
    const outputs = [
      'ItemNot \n   FoundException',
      'ItemNot  \n   FoundException',
      'ItemNot\nFoundException'
    ]
    let ran = 0
    const steps = [0, 1, 2].map((i) => call(`c${i}`, 'run_command', { command: 'Get-Item x' }))
    const t = setup([...steps, text('done')], {
      execute: async () => ({ ok: false, text: `[exit code 1 · 0.1s]\n${outputs[ran++]}` })
    })
    await t.rt.run('go')
    expect(String(t.requests.at(-1)!.messages.at(-1)!.content)).toContain('[repeat:')
  })

  it('keeps counting after "continue" on an unfinished task, and starts over after a finished one', async () => {
    const same = (i: number) => call(`c${i}`, 'run_command', { command: 'x' })
    const unfinished = setup([same(1), same(2), same(3), text('done')], {}, { maxSteps: 2 })
    await unfinished.rt.run('go')
    await unfinished.rt.run('continue')
    expect(JSON.stringify(unfinished.requests.at(-1)!.messages)).toContain('[repeat:')

    const finished = setup([same(1), same(2), text('done'), same(3), text('done')])
    await finished.rt.run('go')
    await finished.rt.run('again')
    expect(JSON.stringify(finished.requests.at(-1)!.messages)).not.toContain('[repeat:')
  })

  it('does not count a command whose result keeps changing', async () => {
    let ran = 0
    const steps = Array.from({ length: 10 }, (_, i) =>
      call(`c${i}`, 'run_command', { command: 'x' })
    )
    const t = setup([...steps, text('done')], {
      execute: async () => ({ ok: true, text: `[exit code 0]\n${++ran}` })
    })
    await t.rt.run('go')
    expect(JSON.stringify(t.requests.at(-1)!.messages)).not.toContain('[repeat:')
    expect(t.events.at(-1)).toEqual({ type: 'turn_end', reason: 'done' })
  })

  it('refuses a second message while one is running', async () => {
    const t = setup(['hang'])
    const first = t.rt.run('a')
    await Promise.resolve()
    await t.rt.run('b')
    expect(t.events.some((e) => e.type === 'error')).toBe(true)
    t.rt.stop()
    await first
  })
})

describe('AgentRuntime Stop', () => {
  it('halts within 1s while a command is running, and interrupts it', async () => {
    const interrupt = vi.fn()
    const t = setup([call('c1', 'run_command', { command: 'sleep 999' }), text('never')], {
      execute: () => new Promise(() => undefined), // a command that never ends
      interrupt
    })
    const done = t.rt.run('go')
    await vi.waitFor(() => expect(t.events.some((e) => e.type === 'tool_start')).toBe(true))
    const t0 = Date.now()
    t.rt.stop()
    await done
    expect(Date.now() - t0).toBeLessThan(1000)
    expect(interrupt).toHaveBeenCalled()
    expect(t.events.at(-1)).toEqual({ type: 'turn_end', reason: 'stopped' })
    const end = t.events.find((e) => e.type === 'tool_end')
    expect(end).toMatchObject({ ok: false })
    // the call still has an answer in the history
    expect(t.rt.messages.at(-1)).toMatchObject({ role: 'tool', toolCallId: 'c1' })
    expect(t.requests).toHaveLength(1)
  })

  it('halts within 1s while the model is still thinking', async () => {
    const t = setup(['hang'])
    const done = t.rt.run('go')
    await vi.waitFor(() => expect(t.requests).toHaveLength(1))
    const t0 = Date.now()
    t.rt.stop()
    await done
    expect(Date.now() - t0).toBeLessThan(1000)
    expect(t.events.at(-1)).toEqual({ type: 'turn_end', reason: 'stopped' })
  })

  it('skips the remaining tool calls of a step but answers each one', async () => {
    let release: (o: ToolOutcome) => void = () => undefined
    const t = setup(
      [
        [
          { type: 'tool_call', id: 'a', name: 'run_command', args: { command: '1' } },
          { type: 'tool_call', id: 'b', name: 'run_command', args: { command: '2' } },
          { type: 'end' }
        ]
      ],
      { execute: () => new Promise<ToolOutcome>((r) => (release = r)) }
    )
    const done = t.rt.run('go')
    await vi.waitFor(() => expect(t.events.some((e) => e.type === 'tool_start')).toBe(true))
    t.rt.stop()
    await done
    release({ ok: true, text: 'late' })
    const answered = t.rt.messages.filter((m) => m.role === 'tool').map((m) => m.toolCallId)
    expect(answered).toEqual(['a', 'b'])
  })
})

describe('ToolRegistry', () => {
  const terminal = {
    call: vi.fn(async (): Promise<ToolOutcome> => ({ ok: true, text: 'ran' })),
    interrupt: vi.fn()
  }
  const reg = new ToolRegistry(terminal)

  it('exposes the terminal tools with provider-safe JSON schemas', () => {
    const defs = reg.defs()
    expect(defs.map((d) => d.name)).toEqual([
      'run_command',
      'read_terminal',
      'send_keys',
      'job_status',
      'stop_job',
      'list_jobs'
    ])
    const run = defs[0]!.parameters as Record<string, any>
    expect(run['$schema']).toBeUndefined()
    expect(run.type).toBe('object')
    expect(run.required).toEqual(['command']) // defaulted fields are optional
    expect(Object.keys(run.properties)).toContain('timeoutSec')
  })

  it('validates, fills defaults, and forwards to the terminal', async () => {
    await reg.execute('run_command', { command: 'dir' })
    expect(terminal.call).toHaveBeenCalledWith({
      tool: 'run_command',
      command: 'dir',
      timeoutSec: 60,
      background: false
    })
  })

  it('rejects unknown tools and wrong argument types with a corrective message', async () => {
    terminal.call.mockClear()
    const a = await reg.execute('delete_everything', {})
    expect(a).toMatchObject({ ok: false })
    expect(a.text).toContain('Available tools: run_command')
    const b = await reg.execute('send_keys', { keys: ['ctrl-q'] })
    expect(b.ok).toBe(false)
    expect(b.text).toContain('Expected parameters')
    const c = await reg.execute('run_command', { command: 'x', timeoutSec: 99999 })
    expect(c.ok).toBe(false)
    expect(terminal.call).not.toHaveBeenCalled()
  })

  it('turns a throwing terminal into an error result', async () => {
    terminal.call.mockRejectedValueOnce(new Error('pty gone'))
    expect(await reg.execute('list_jobs', {})).toEqual({
      ok: false,
      text: 'ERROR: list_jobs failed: pty gone'
    })
  })
})

describe('buildSystemPrompt', () => {
  it('names the workspace and lists the tools', () => {
    const p = buildSystemPrompt({
      workspace: 'D:\\proj',
      tools: [{ name: 'run_command', description: 'Run a command.' }],
      extra: ['## Skills index\n(none)']
    })
    expect(p).toContain('D:\\proj')
    expect(p).toContain('- run_command: Run a command.')
    expect(p).toContain('## Skills index')
    expect(p).toContain('PowerShell')
  })
})

describe('refused paths', () => {
  it('ends the turn, runs nothing else and tells the user', async () => {
    const execute = vi.fn(async (): Promise<ToolOutcome> => ({
      ok: false,
      text: 'ERROR: write_file failed: "..\\x" is outside the allowed folders.',
      refused: true
    }))
    const t = setup(
      [
        [
          { type: 'tool_call', id: 'a', name: 'write_file', args: {} },
          { type: 'tool_call', id: 'b', name: 'write_file', args: {} },
          { type: 'end' }
        ],
        text('I wrote it somewhere else.')
      ],
      { execute }
    )
    await t.rt.run('write ..\\x')
    expect(execute).toHaveBeenCalledTimes(1)
    expect(t.requests).toHaveLength(1)
    expect(t.rt.messages.filter((m) => m.role === 'tool')).toHaveLength(2)
    expect(t.events.some((e) => e.type === 'notice' && e.text.includes('refused'))).toBe(true)
  })
})

describe('web check when the model is unsure', () => {
  const webTools = {
    defs: () => [
      { name: 'run_command', description: 'run', parameters: {} },
      { name: 'web_search', description: 'search', parameters: {} }
    ],
    names: () => ['run_command', 'web_search']
  }

  it('sends one nudge when a plain answer admits it does not know, then answers from the search', async () => {
    const { rt, events, requests } = setup(
      [
        text("I'm not sure what the latest Foo version is."),
        call('c1', 'web_search', { query: 'foo latest version' }),
        text('Foo 3.2 (https://foo.dev).')
      ],
      { ...webTools, execute: async () => ({ ok: true, text: 'results' }) }
    )
    await rt.run('What is the latest Foo version?')
    expect(events.some((e) => e.type === 'notice' && /Searching the web/.test(e.text))).toBe(true)
    expect(events.filter((e) => e.type === 'tool_start')).toHaveLength(1)
    const nudge = requests[1]!.messages.at(-1)!
    expect(nudge.role).toBe('user')
    expect(String(nudge.content)).toMatch(/web_search/)
  })

  it('nudges only once per message', async () => {
    const { rt, requests } = setup(
      [text('I do not know.'), text("I still don't know."), text('x')],
      webTools
    )
    await rt.run('What is Foo?')
    expect(requests).toHaveLength(2)
  })

  it('does not nudge a confident answer, an answer after tool work, or a model without web_search', async () => {
    const a = setup([text('Foo is 3.2.')], webTools)
    await a.rt.run('q')
    expect(a.requests).toHaveLength(1)

    const b = setup(
      [call('c1', 'run_command', { command: 'ls' }), text("I'm not sure why it failed.")],
      webTools
    )
    await b.rt.run('q')
    expect(b.requests).toHaveLength(2)

    const c = setup([text("I don't know.")])
    await c.rt.run('q')
    expect(c.requests).toHaveLength(1)
  })
})

describe('soundsUnsure', () => {
  it('matches admissions and ignores normal sentences', async () => {
    const { soundsUnsure } = await import('../../src/main/agent/unsure')
    for (const t of [
      "I don't know the answer to that.",
      "I'm not sure which version is current.",
      'I am unable to verify this.',
      'As of my knowledge cutoff, it was 2.1.',
      "I can't browse the internet."
    ])
      expect(soundsUnsure(t), t).toBe(true)
    for (const t of ['Node 26 is the current LTS.', 'Use the tabs setting.', 'The test passed.'])
      expect(soundsUnsure(t), t).toBe(false)
  })
})

describe('empty memory line', () => {
  it('shows no notice when nothing was recalled', async () => {
    const events: AgentEvent[] = []
    const rt = new AgentRuntime({
      stream: () =>
        (async function* () {
          yield { type: 'text', text: 'ok' } as StreamChunk
          yield { type: 'end' } as StreamChunk
        })(),
      resolveChain: async () => CHAIN,
      tools: {
        defs: () => [],
        names: () => [],
        execute: async () => ({ ok: true, text: '' }),
        interrupt: () => undefined
      },
      workspace: () => 'C:\\work',
      emit: (e) => events.push(e),
      recall: async () => ({ prompt: '', sources: '' })
    })
    await rt.run('hi')
    expect(events.some((e) => e.type === 'notice')).toBe(false)
  })
})

describe('loop mode', () => {
  const big = { path: 'a.js', content: 'a\nb\nc\nd\ne\nf' }
  function loopSetup(steps: Step[]) {
    const t = setup(steps, { execute: async () => ({ ok: true, text: 'done' }) })
    ;(t.rt as unknown as { d: { verify: boolean } }).d.verify = true
    return t
  }
  const notices = (ev: AgentEvent[]) =>
    ev.flatMap((e) => (e.type === 'notice' ? [e.text] : [])).join('\n')

  it('goes again when the review fails, then stops once it passes', async () => {
    const t = loopSetup([
      call('1', 'write_file', big),
      text('Written.'),
      text('FAIL\nThe function is missing.'),
      call('2', 'write_file', big),
      text('Fixed.'),
      text('PASS')
    ])
    await t.rt.run('add a function', 'loop')
    expect(notices(t.events)).toContain('Review passed')
    expect(notices(t.events)).not.toContain('without success')
    // the reviewer gets no tools and none of the chat
    expect(t.requests[2]!.tools).toEqual([])
    expect(t.requests[2]!.messages).toHaveLength(2)
  })

  it('stops early when the review finds the same problem twice', async () => {
    const t = loopSetup([
      call('1', 'write_file', big),
      text('Written.'),
      text('FAIL\nThe function is missing.'),
      call('2', 'write_file', big),
      text('Fixed.'),
      text('FAIL\nThe function is missing.')
    ])
    await t.rt.run('add a function', 'loop')
    expect(t.requests).toHaveLength(6)
    expect(notices(t.events)).toContain('without success')
  })

  it('skips the review for a one-line change', async () => {
    const t = loopSetup([
      call('1', 'edit_file', { path: 'a.js', oldText: 'a - b', newText: 'a + b' }),
      text('Fixed.')
    ])
    await t.rt.run('fix add', 'loop')
    expect(t.requests).toHaveLength(2)
    expect(notices(t.events)).not.toContain('Review')
  })
})

describe('WO-018 self plan', () => {
  it('shows the plan and ends the turn without running anything else', async () => {
    const execute = vi.fn(async (): Promise<ToolOutcome> => ({ ok: true, text: 'done' }))
    const t = setup(
      [
        [
          ...call('1', 'propose_plan', { steps: ['Add total', 'Add a test'] }),
          ...call('2', 'write_file', { path: 'a.js', content: 'x' })
        ]
      ],
      { execute }
    )
    await t.rt.run('rework the cart', 'loop')
    expect(execute).not.toHaveBeenCalled()
    expect(t.requests).toHaveLength(1)
    expect(t.events).toContainEqual({ type: 'plan', steps: ['Add total', 'Add a test'] })
  })
  it('does not offer planning for an approved plan', async () => {
    const t = setup([text('ok')])
    await t.rt.run('Carry out this approved plan, in order:\n1. x', 'loop')
    expect(t.requests[0]!.tools!.map((d) => d.name)).not.toContain('propose_plan')
  })
})

it('after Deny, the same file cannot be changed another way in that message', async () => {
  const execute = vi.fn(async (): Promise<ToolOutcome> => ({ ok: false, denied: true, text: 'no' }))
  const t = setup(
    [
      call('c1', 'edit_file', { path: 'cart.js' }),
      call('c2', 'write_file', { path: './Cart.js' }),
      text('What do you want instead?'),
      call('c3', 'write_file', { path: 'cart.js' }),
      text('ok')
    ],
    { execute }
  )
  await t.rt.run('add hello')
  expect(execute).toHaveBeenCalledTimes(1)
  // a new message from the user starts clean
  await t.rt.run('do it')
  expect(execute).toHaveBeenCalledTimes(2)
})

describe('WO-017 smoke check', () => {
  it('syntax-checks an edited script when the project has no tests', async () => {
    const execute = vi.fn(async (): Promise<ToolOutcome> => ({ ok: true, text: 'done' }))
    const t = setup(
      [call('1', 'write_file', { path: 'hello.js', content: 'x' }), text('Done.'), text('Ok.')],
      { execute }
    )
    ;(t.rt as unknown as { d: { verify: boolean } }).d.verify = true
    await t.rt.run('write hello', 'auto')
    expect(execute).toHaveBeenCalledWith(
      'run_command',
      expect.objectContaining({ command: "node --check 'hello.js'" })
    )
    expect(JSON.stringify(t.events)).toContain('only a syntax check')
  })
})
