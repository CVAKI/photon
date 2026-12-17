import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { AgentTerminal, type AgentHost } from '../../src/main/agent/agent-terminal'
import { JobManager } from '../../src/main/terminal/job-manager'
import type { PtyLike } from '../../src/main/terminal/terminal-runner'
import { fakeShell, type FakeShell, type FakeShellOpts } from './helpers'

afterEach(() => vi.useRealTimers())

/** A fake TerminalService: a primary Agent terminal plus any job terminals the manager creates. */
function fakeHost(agentOpts: FakeShellOpts = {}, jobOpts: FakeShellOpts = { hang: true }) {
  const terms = new Map<string, { sh: FakeShell; screen: string; exits: ((c: number) => void)[] }>()
  const killed: string[] = []
  let n = 0
  const add = (o: FakeShellOpts): string => {
    const id = `t${++n}`
    const sh = fakeShell(o)
    const t = { sh, screen: '', exits: [] as ((c: number) => void)[] }
    sh.onData((d) => (t.screen += d))
    terms.set(id, t)
    return id
  }
  const agentId = add(agentOpts)
  const host: AgentHost = {
    primaryAgentId: () => agentId,
    shellOf: () => 'powershell',
    create: () => ({ ok: true, id: add(jobOpts), shell: 'powershell', pid: 1 }),
    attach: (id): PtyLike | null => terms.get(id)?.sh ?? null,
    readLines: (id, k = 50) => (terms.get(id)?.screen ?? '').split('\n').slice(-k).join('\n'),
    onExit: (id, cb) => {
      terms.get(id)?.exits.push(cb)
      return () => {}
    },
    kill: (id) => {
      killed.push(id)
      terms.get(id)?.exits.forEach((cb) => cb(1))
    }
  }
  return { host, terms, killed, agentId }
}

function make(agentOpts?: FakeShellOpts, jobOpts?: FakeShellOpts) {
  const f = fakeHost(agentOpts, jobOpts)
  const spawned: string[] = []
  const jobs = new JobManager(f.host, { stopGraceMs: 100, onSpawn: (j) => spawned.push(j.termId) })
  const agent = new AgentTerminal(f.host, jobs, { startWaitMs: 0, settleMs: 0 })
  return { ...f, jobs, agent, spawned }
}

describe('AgentTerminal tools', () => {
  it('run_command returns exit code and output', async () => {
    const { agent } = make({ exitCode: 1, output: 'boom\r\n' })
    const r = await agent.call({ tool: 'run_command', command: 'npm test' })
    expect(r.ok).toBe(false)
    expect(r.text).toContain('[exit code 1')
    expect(r.text).toContain('boom')
  })

  it('rejects invalid arguments without throwing', async () => {
    const { agent } = make()
    expect((await agent.call({ tool: 'run_command', command: '' })).ok).toBe(false)
    expect((await agent.call({ tool: 'nope' })).text).toMatch(/Invalid tool arguments/)
    expect((await agent.call({ tool: 'send_keys', keys: ['rm -rf'] })).ok).toBe(false)
  })

  it('prefixes the working directory and quotes it (inside the loaded wrapper, not on screen)', async () => {
    const { agent, terms, agentId } = make({ hang: true })
    const p = agent.call({
      tool: 'run_command',
      command: 'dir',
      cwd: "C:\\it's here",
      timeoutSec: 1
    })
    const line = terms.get(agentId)!.sh.written[0]!
    const marker = /__PHOTON_[0-9a-f]{8}__/.exec(line)![0]
    expect(line).not.toContain('Set-Location')
    // the command line is passed to [scriptblock]::Create as one quoted string, so its quotes are doubled once more
    expect(readFileSync(join(tmpdir(), 'photon-cmd', `${marker}.w`), 'utf8')).toContain(
      "Set-Location -LiteralPath ''C:\\it''''s here''; "
    )
    await p
  })

  it('a timed-out command keeps the terminal busy until it finishes late', async () => {
    vi.useFakeTimers()
    const { agent, terms, agentId } = make({ hang: true, output: 'compiling\r\n' })
    const p = agent.call({ tool: 'run_command', command: 'build', timeoutSec: 2 })
    await vi.advanceTimersByTimeAsync(2000)
    await vi.advanceTimersByTimeAsync(100)
    const r = await p
    expect(r.text).toContain('STILL RUNNING')
    expect(r.text).toContain('compiling')

    const busy = await agent.call({ tool: 'run_command', command: 'other' })
    expect(busy.ok).toBe(false)
    expect(busy.text).toMatch(/still busy/)

    const sh = terms.get(agentId)!.sh
    const marker = /__PHOTON_[0-9a-f]{8}__/.exec(sh.written[0]!)![0]
    sh.emit(`${marker}0E\r\n`)
    const next = agent.call({ tool: 'run_command', command: 'other', timeoutSec: 1 })
    await vi.advanceTimersByTimeAsync(1100)
    expect((await next).text).not.toMatch(/still busy/)
  })

  it('send_keys ctrl-c frees a busy terminal and writes the control character', async () => {
    vi.useFakeTimers()
    const { agent, terms, agentId } = make({ hang: true })
    const p = agent.call({ tool: 'run_command', command: 'server', timeoutSec: 1 })
    await vi.advanceTimersByTimeAsync(1000)
    await vi.advanceTimersByTimeAsync(100)
    await p
    const k = agent.call({ tool: 'send_keys', keys: ['ctrl-c'] })
    await vi.advanceTimersByTimeAsync(10)
    const kr = await k
    expect(kr.text).toContain('Sent: ctrl-c')
    expect(terms.get(agentId)!.sh.written).toContain('\x03')
    const again = agent.call({ tool: 'run_command', command: 'next', timeoutSec: 1 })
    await vi.advanceTimersByTimeAsync(1100)
    expect((await again).text).not.toMatch(/still busy/)
  })

  it('interrupt (Stop button) sends Ctrl+C to a running command and frees the terminal', async () => {
    const { agent, terms, agentId } = make({ hang: true })
    const p = agent.call({ tool: 'run_command', command: 'server', timeoutSec: 300 })
    await new Promise((r) => setTimeout(r, 20))
    agent.interrupt()
    expect(terms.get(agentId)!.sh.written).toContain('\x03')
    const r = await p
    expect(r.text).toContain('STILL RUNNING')
    // nothing to interrupt now: no second Ctrl+C, and the terminal accepts a new command
    const before = terms.get(agentId)!.sh.written.length
    agent.interrupt()
    expect(terms.get(agentId)!.sh.written.length).toBe(before)
    const next = agent.call({ tool: 'run_command', command: 'next', timeoutSec: 1 })
    await new Promise((r) => setTimeout(r, 1100))
    expect((await next).text).not.toMatch(/still busy/)
  })

  it('send_keys maps y/n and enter for prompts', async () => {
    const { agent, terms, agentId } = make()
    await agent.call({ tool: 'send_keys', keys: ['y', 'enter'] })
    expect(terms.get(agentId)!.sh.written).toContain('y\r')
  })

  it('refuses a nested powershell -Command with a corrective message and types nothing', async () => {
    const { agent, terms, agentId } = make()
    const before = terms.get(agentId)!.sh.written.length
    for (const c of [
      'powershell -Command "Get-Date"',
      'powershell -NoProfile -c "ls"',
      'pwsh.exe -NoProfile -Command ls'
    ]) {
      const r = await agent.call({ tool: 'run_command', command: c })
      expect(r.ok).toBe(false)
      expect(r.text).toMatch(/already in PowerShell/)
    }
    expect(terms.get(agentId)!.sh.written.length).toBe(before)
  })

  it('still allows powershell -File and commands that merely mention powershell', async () => {
    vi.useFakeTimers()
    const { agent, terms, agentId } = make()
    const p1 = agent.call({ tool: 'run_command', command: 'powershell -File x.ps1', timeoutSec: 1 })
    await vi.advanceTimersByTimeAsync(1100)
    await p1
    expect(terms.get(agentId)!.sh.written.length).toBeGreaterThan(0)
    vi.useRealTimers()
  })

  it('adds a hint when the command failed because && or || is not valid', async () => {
    const { agent } = make({
      exitCode: 1,
      output: "The token '&&' is not a valid statement separator in this version.\r\n"
    })
    const r = await agent.call({ tool: 'run_command', command: 'cd x && node y.js' })
    expect(r.ok).toBe(false)
    expect(r.text).toMatch(/hint: Windows PowerShell 5\.1 has no/)
    expect(r.text).toMatch(/cwd/)
  })

  it('suggests commas when Remove-Item was given several paths', async () => {
    const { agent } = make({
      exitCode: 1,
      output: 'Remove-Item : A positional parameter cannot be found that accepts argument \r\n'
    })
    const r = await agent.call({ tool: 'run_command', command: 'Remove-Item a.js b.js' })
    expect(r.text).toMatch(/separate the paths with commas/)
  })

  it('adds no hint to other failures', async () => {
    const { agent } = make({ exitCode: 1, output: 'boom\r\n' })
    const r = await agent.call({ tool: 'run_command', command: 'node y.js' })
    expect(r.text).not.toMatch(/hint:/)
  })

  it('read_terminal returns the last lines without sentinel lines', async () => {
    const { agent, terms, agentId } = make()
    terms.get(agentId)!.sh.emit('one\r\ntwo __PHOTON_abcd1234__ x\r\nthree\r\n')
    const r = await agent.call({ tool: 'read_terminal', lines: 5 })
    expect(r.text).toContain('one')
    expect(r.text).toContain('three')
    expect(r.text).not.toContain('__PHOTON_')
  })
})

describe('background jobs', () => {
  it('starts a dev server as a job in its own terminal, polls it and stops it', async () => {
    const { agent, jobs, terms, spawned, killed } = make(undefined, {
      hang: true,
      output: 'ready on :5173\r\n'
    })
    const start = await agent.call({
      tool: 'run_command',
      command: 'npm run dev',
      background: true,
      name: 'dev'
    })
    expect(start.ok).toBe(true)
    expect(start.text).toContain('job-1')
    expect(start.text).toContain('ready on :5173')
    expect(spawned).toHaveLength(1)

    const status = await agent.call({ tool: 'job_status', job: 'job-1' })
    expect(status.text).toContain('running')
    expect(status.text).toContain('ready on :5173')
    expect(status.text).not.toContain('__PHOTON_')

    vi.useFakeTimers()
    const stop = agent.call({ tool: 'stop_job', job: 'job-1' })
    await vi.advanceTimersByTimeAsync(100)
    const sr = await stop
    expect(sr.text).toContain('stopped by agent')
    expect(terms.get(spawned[0]!)!.sh.written).toContain('\x03')
    expect(killed).toContain(spawned[0])
    expect(jobs.get('job-1')!.status).toBe('stopped')
  })

  it('records the exit code when a job finishes by itself', async () => {
    const { agent, terms, spawned } = make()
    await agent.call({ tool: 'run_command', command: 'npm run build', background: true })
    const sh = terms.get(spawned[0]!)!.sh
    const marker = /__PHOTON_[0-9a-f]{8}__/.exec(sh.written[0]!)![0]
    sh.emit(`done\r\n${marker}2E\r\n`)
    sh.emit('PS C:\\proj> ')
    const r = await agent.call({ tool: 'job_status', job: 'job-1' })
    expect(r.text).toContain('exited with code 2')
    expect(r.text).toContain('done')
    expect(r.text).not.toContain('PS C:')
  })

  it('records the exit code when the job terminal closes', async () => {
    const { agent, jobs, terms, spawned } = make()
    await agent.call({ tool: 'run_command', command: 'x', background: true })
    terms.get(spawned[0]!)!.exits.forEach((cb) => cb(9))
    expect(jobs.get('job-1')).toMatchObject({ status: 'exited', exitCode: 9 })
  })

  it('send_keys can answer a prompt inside a job, and list_jobs lists them', async () => {
    const { agent, terms, spawned } = make()
    await agent.call({ tool: 'run_command', command: 'installer', background: true, name: 'inst' })
    await agent.call({ tool: 'send_keys', keys: ['y', 'enter'], job: 'job-1' })
    expect(terms.get(spawned[0]!)!.sh.written).toContain('y\r')
    expect((await agent.call({ tool: 'list_jobs' })).text).toContain('job-1: running')
  })

  it('unknown jobs give a helpful error', async () => {
    const { agent } = make()
    expect((await agent.call({ tool: 'stop_job', job: 'job-9' })).ok).toBe(false)
    expect((await agent.call({ tool: 'job_status', job: 'job-9' })).text).toMatch(/list_jobs/)
  })
})
