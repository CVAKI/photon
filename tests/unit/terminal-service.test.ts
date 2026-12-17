import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { TerminalService } from '../../src/main/terminal/terminal-service'

type DataCb = (d: string) => void
type ExitCb = (e: { exitCode: number }) => void

function fakePty() {
  const spawned: { file: string; args: string[]; opts: Record<string, unknown>; p: any }[] = []
  const mod = {
    spawn: vi.fn((file: string, args: string[], opts: Record<string, unknown>) => {
      let onData: DataCb = () => {}
      let onExit: ExitCb = () => {}
      const p = {
        pid: 1234,
        write: vi.fn(),
        resize: vi.fn(),
        kill: vi.fn(),
        onData: (cb: DataCb) => void (onData = cb),
        onExit: (cb: ExitCb) => void (onExit = cb),
        emit: (d: string) => onData(d),
        exit: (code: number) => onExit({ exitCode: code })
      }
      spawned.push({ file, args, opts, p })
      return p
    })
  }
  return { mod: mod as any, spawned }
}

describe('TerminalService', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  const make = (loader?: () => any) => {
    const sink = { data: vi.fn(), exit: vi.fn() }
    const f = fakePty()
    const svc = new TerminalService(sink, loader ?? (() => f.mod), 16)
    return { svc, sink, f }
  }

  it('creates a pty and returns an id', () => {
    const { svc, f } = make()
    const r = svc.create({ agent: true, cols: 100, rows: 30 })
    expect(r.ok).toBe(true)
    expect(f.spawned).toHaveLength(1)
    expect(f.spawned[0]!.opts['cols']).toBe(100)
    expect((f.spawned[0]!.opts['env'] as Record<string, string>)['PHOTON_TERMINAL']).toBe('agent')
    expect(svc.size()).toBe(1)
  })

  it('batches output into one flush per ~16ms', () => {
    const { svc, sink, f } = make()
    const r = svc.create()
    if (!r.ok) throw new Error('create failed')
    f.spawned[0]!.p.emit('a')
    f.spawned[0]!.p.emit('b')
    f.spawned[0]!.p.emit('c')
    expect(sink.data).not.toHaveBeenCalled()
    vi.advanceTimersByTime(16)
    expect(sink.data).toHaveBeenCalledTimes(1)
    expect(sink.data).toHaveBeenCalledWith(r.id, 'abc')
  })

  it('flushes immediately for very large chunks', () => {
    const { svc, sink, f } = make()
    svc.create()
    f.spawned[0]!.p.emit('x'.repeat(70_000))
    expect(sink.data).toHaveBeenCalledTimes(1)
  })

  it('forwards write and resize, ignores unknown ids', () => {
    const { svc, f } = make()
    const r = svc.create()
    if (!r.ok) throw new Error('create failed')
    svc.write(r.id, 'dir\r')
    svc.resize(r.id, 120, 40)
    svc.write('nope', 'x')
    expect(f.spawned[0]!.p.write).toHaveBeenCalledWith('dir\r')
    expect(f.spawned[0]!.p.resize).toHaveBeenCalledWith(120, 40)
  })

  it('flushes pending output before reporting exit', () => {
    const { svc, sink, f } = make()
    const r = svc.create()
    if (!r.ok) throw new Error('create failed')
    f.spawned[0]!.p.emit('bye')
    f.spawned[0]!.p.exit(3)
    expect(sink.data).toHaveBeenCalledWith(r.id, 'bye')
    expect(sink.exit).toHaveBeenCalledWith(r.id, 3)
    expect(svc.size()).toBe(0)
  })

  it('killAll kills every pty', () => {
    const { svc, f } = make()
    svc.create()
    svc.create()
    svc.killAll()
    expect(f.spawned.every((s) => s.p.kill.mock.calls.length === 1)).toBe(true)
    expect(svc.size()).toBe(0)
  })

  it('returns a clear error when node-pty is not built', () => {
    const { svc } = make(() => {
      throw new Error('Cannot find module')
    })
    const r = svc.create()
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('npm install')
  })

  it('returns an error when spawn fails', () => {
    const { svc } = make(() => ({
      spawn: () => {
        throw new Error('boom')
      }
    }))
    const r = svc.create()
    expect(r.ok).toBe(false)
  })
})

describe('TerminalService agent support', () => {
  const make2 = () => {
    const sink = { data: vi.fn(), exit: vi.fn() }
    const f = fakePty()
    const killTree = vi.fn()
    const svc = new TerminalService(sink, () => f.mod, 16, killTree)
    return { svc, sink, f, killTree }
  }

  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('finds the visible Agent tab but ignores background job shells', () => {
    const { svc } = make2()
    const user = svc.create()
    const job = svc.create({ agent: true, background: true })
    const agent = svc.create({ agent: true })
    if (!user.ok || !job.ok || !agent.ok) throw new Error('create failed')
    expect(svc.primaryAgentId()).toBe(agent.id)
  })

  it('flags user keystrokes but not agent writes', () => {
    const { svc, f } = make2()
    const r = svc.create({ agent: true })
    if (!r.ok) throw new Error('create failed')
    const pty = svc.attach(r.id)!
    const onInput = vi.fn()
    pty.onUserInput!(onInput)
    pty.write('from agent\r')
    expect(onInput).not.toHaveBeenCalled()
    svc.write(r.id, 'u')
    expect(onInput).toHaveBeenCalledTimes(1)
    expect(f.spawned[0]!.p.write).toHaveBeenCalledWith('from agent\r')
    expect(f.spawned[0]!.p.write).toHaveBeenCalledWith('u')
  })

  it('gives attached listeners raw output immediately, and keeps a readable screen', async () => {
    vi.useRealTimers()
    const { svc, f } = make2()
    const r = svc.create({ agent: true })
    if (!r.ok) throw new Error('create failed')
    const got: string[] = []
    svc.attach(r.id)!.onData((d) => got.push(d))
    f.spawned[0]!.p.emit('\x1b[32mone\x1b[0m\r\ntwo\r\nthree\r\n')
    expect(got).toHaveLength(1)
    expect(await svc.readLines(r.id, 2)).toBe('two\nthree')
  })

  it('can still read the last screen of a terminal that has exited', async () => {
    vi.useRealTimers()
    const { svc, f } = make2()
    const r = svc.create({ agent: true, background: true })
    if (!r.ok) throw new Error('create failed')
    f.spawned[0]!.p.emit('done\r\nbye\r\n')
    f.spawned[0]!.p.exit(0)
    expect(await svc.readLines(r.id, 5)).toBe('done\nbye')
  })

  it('notifies exit listeners and kills the whole process tree', () => {
    const { svc, f, killTree } = make2()
    const r = svc.create()
    if (!r.ok) throw new Error('create failed')
    const onExit = vi.fn()
    svc.onExit(r.id, onExit)
    f.spawned[0]!.p.exit(7)
    expect(onExit).toHaveBeenCalledWith(7)

    const r2 = svc.create()
    if (!r2.ok) throw new Error('create failed')
    svc.kill(r2.id)
    expect(killTree).toHaveBeenCalledWith(1234)
  })
})
