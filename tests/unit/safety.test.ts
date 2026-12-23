import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AgentEvent } from '../../src/shared/agent-events'
import type { ApprovalMode } from '../../src/shared/safety'
import { AuditLog } from '../../src/main/safety/audit-log'
import { SafetyService } from '../../src/main/safety/safety-service'
import { ToolRegistry } from '../../src/main/agent/tools'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'photon-safety-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

function make(mode?: ApprovalMode) {
  const events: AgentEvent[] = []
  const audit = new AuditLog(':memory:')
  const safety = new SafetyService({
    audit,
    settingsFile: join(dir, 'safety.json'),
    emit: (e) => events.push(e),
    context: () => ({
      workspace: 'C:\\work',
      allowed: ['C:\\work'],
      readOnly: [],
      home: 'C:\\Users\\sam',
      knownTools: []
    })
  })
  if (mode) safety.setMode(mode)
  const cards = (): Extract<AgentEvent, { type: 'approval_request' }>[] =>
    events.filter(
      (e): e is Extract<AgentEvent, { type: 'approval_request' }> => e.type === 'approval_request'
    )
  /** Answers the next card as soon as it appears. */
  const answer = async (decision: 'approve' | 'always' | 'deny'): Promise<void> => {
    for (let i = 0; i < 50 && cards().length === 0; i++) await new Promise((r) => setTimeout(r, 2))
    safety.decide(cards().at(-1)!.id, decision)
  }
  return { safety, audit, events, cards, answer }
}

describe('SafetyService modes', () => {
  it('runs safe commands without asking, and logs them', async () => {
    const { safety, audit, cards } = make()
    const g = await safety.gate('run_command', { command: 'node test.js' })
    expect(g.allow).toBe(true)
    expect(cards()).toHaveLength(0)
    expect(audit.list()[0]).toMatchObject({ tool: 'run_command', decision: 'safe', tier: 'safe' })
  })

  it('asks for a risky command in Ask for risky, and runs it after Approve', async () => {
    const { safety, audit, cards, answer } = make('ask-risky')
    const done = safety.gate('run_command', { command: 'Remove-Item old.txt' })
    await answer('approve')
    const g = await done
    expect(g.allow).toBe(true)
    expect(cards()[0]).toMatchObject({
      action: 'Remove-Item old.txt',
      category: 'delete',
      canAlways: true
    })
    expect(audit.list()[0]).toMatchObject({ decision: 'approved', tier: 'approval' })
  })

  it('tells the agent about a denial so it can replan, and does not run the command', async () => {
    const { safety, audit, answer } = make('ask-risky')
    const done = safety.gate('run_command', { command: 'Remove-Item old.txt' })
    await answer('deny')
    const g = await done
    expect(g.allow).toBe(false)
    if (!g.allow) {
      expect(g.outcome.ok).toBe(false)
      expect(g.outcome.refused).toBeUndefined() // the turn goes on
      expect(g.outcome.text).toMatch(/denied/)
      expect(g.outcome.text).toMatch(/Replan/)
    }
    expect(audit.list()[0]).toMatchObject({ decision: 'denied' })
  })

  it('Ask always asks for safe commands and file changes, but not for reads', async () => {
    const { safety, cards, answer } = make('ask-all')
    const a = safety.gate('run_command', { command: 'node test.js' })
    await answer('approve')
    expect((await a).allow).toBe(true)
    expect(cards()).toHaveLength(1)
    const b = safety.gate('write_file', { path: 'a.txt', content: 'hi' })
    await answer('deny')
    expect((await b).allow).toBe(false)
    const c = await safety.gate('read_file', { path: 'a.txt' })
    expect(c.allow).toBe(true)
    expect(cards()).toHaveLength(2)
  })

  it('Auto runs deletes inside the workspace unasked, but still asks for installs and outside paths', async () => {
    const { safety, audit, cards, answer } = make('auto')
    expect((await safety.gate('run_command', { command: 'Remove-Item old.txt' })).allow).toBe(true)
    expect(audit.list()[0]).toMatchObject({ decision: 'auto' })
    expect(cards()).toHaveLength(0)

    const install = safety.gate('run_command', { command: 'npm install left-pad' })
    await answer('deny')
    expect((await install).allow).toBe(false)
    expect(cards()).toHaveLength(1)
    expect(cards()[0]!.canAlways).toBe(false)

    const outside = safety.gate('run_command', { command: 'Set-Content C:\\other\\a.txt hi' })
    await answer('approve')
    expect((await outside).allow).toBe(true)
    expect(cards()).toHaveLength(2)
  })

  it.each<ApprovalMode>(['ask-all', 'ask-risky', 'auto'])(
    'a blocked command never runs in %s mode, and never asks',
    async (mode) => {
      const { safety, audit, cards } = make(mode)
      const g = await safety.gate('run_command', { command: 'Remove-Item -Recurse -Force C:\\' })
      expect(g.allow).toBe(false)
      expect(cards()).toHaveLength(0)
      if (!g.allow) {
        expect(g.outcome.refused).toBe(true)
        expect(g.outcome.text).toMatch(/^Blocked:/)
        expect(g.outcome.notice).toMatch(/blocked/)
      }
      expect(audit.list()[0]).toMatchObject({ decision: 'blocked', tier: 'blocked', mode })
    }
  )

  it('stays blocked even for an encoded command', async () => {
    const { safety } = make('auto')
    const enc = Buffer.from('format D:', 'utf16le').toString('base64')
    expect((await safety.gate('run_command', { command: `powershell -enc ${enc}` })).allow).toBe(
      false
    )
  })
})

describe('Always for this session', () => {
  it('lets the same kind of action through, once', async () => {
    const { safety, audit, cards, answer } = make('ask-risky')
    const first = safety.gate('run_command', { command: 'Remove-Item a.txt' })
    await answer('always')
    expect((await first).allow).toBe(true)
    const second = await safety.gate('run_command', { command: 'Remove-Item b.txt' })
    expect(second.allow).toBe(true)
    expect(cards()).toHaveLength(1)
    expect(audit.list()[0]).toMatchObject({ decision: 'rule' })
  })

  it('is not offered for installs, and cannot be forced', async () => {
    const { safety, cards, answer } = make('ask-risky')
    const first = safety.gate('run_command', { command: 'pip install requests' })
    await answer('always')
    expect((await first).allow).toBe(true)
    expect(cards()[0]!.canAlways).toBe(false)
    const second = safety.gate('run_command', { command: 'pip install flask' })
    await answer('deny')
    expect((await second).allow).toBe(false)
    expect(cards()).toHaveLength(2)
  })

  it('is forgotten on a new chat and when the mode changes', async () => {
    const { safety, cards, answer } = make('ask-risky')
    const a = safety.gate('run_command', { command: 'Remove-Item a.txt' })
    await answer('always')
    await a
    safety.resetSession()
    const b = safety.gate('run_command', { command: 'Remove-Item b.txt' })
    await answer('approve')
    await b
    expect(cards()).toHaveLength(2)
    safety.setMode('ask-risky')
    const c = safety.gate('run_command', { command: 'Remove-Item c.txt' })
    await answer('deny')
    await c
    expect(cards()).toHaveLength(3)
  })
})

describe('Stop and downloads', () => {
  it('counts a card still open when Stop is pressed as stopped, and closes it', async () => {
    const { safety, audit, events } = make('ask-risky')
    const done = safety.gate('run_command', { command: 'Remove-Item a.txt' })
    await new Promise((r) => setTimeout(r, 5))
    expect(safety.pendingCount()).toBe(1)
    safety.stopPending()
    const g = await done
    expect(g.allow).toBe(false)
    expect(safety.pendingCount()).toBe(0)
    expect(events.some((e) => e.type === 'approval_resolved')).toBe(true)
    expect(audit.list()[0]).toMatchObject({ decision: 'stopped' })
  })

  it('ignores an answer for a card that is gone', () => {
    const { safety } = make()
    expect(safety.decide('nope', 'approve')).toBe(false)
  })

  it('asks before running a file that an approved command downloaded', async () => {
    const { safety, cards, answer } = make('auto')
    const dl = safety.gate('run_command', {
      command: 'Invoke-WebRequest https://x.com/run.ps1 -OutFile run.ps1'
    })
    await answer('approve')
    await dl
    const run = safety.gate('run_command', { command: '.\\run.ps1' })
    await answer('deny')
    expect((await run).allow).toBe(false)
    expect(cards().at(-1)).toMatchObject({ category: 'downloaded-code', canAlways: false })
  })
})

describe('dialog tools', () => {
  it('log the dialog answer as the decision', async () => {
    const { safety, audit } = make('auto')
    const g = await safety.gate('delete_file', { path: 'a.txt' })
    expect(g.allow).toBe(true)
    if (g.allow) {
      safety.finish(g, {
        ok: false,
        text: 'The user did not approve deleting a.txt. Do not try another way.'
      })
      expect(audit.list()[0]).toMatchObject({ tool: 'delete_file', decision: 'denied', ok: false })
    }
    const h = await safety.gate('delete_file', { path: 'b.txt' })
    if (h.allow) {
      safety.finish(h, { ok: true, text: 'Deleted b.txt' })
      expect(audit.list()[0]).toMatchObject({ decision: 'approved', ok: true })
    }
  })
})

describe('mode setting', () => {
  it('is saved and read back', () => {
    const a = make('auto')
    expect(a.safety.mode()).toBe('auto')
    const again = new SafetyService({
      audit: a.audit,
      settingsFile: join(dir, 'safety.json'),
      emit: () => undefined,
      context: () => ({ workspace: 'C:\\work', allowed: ['C:\\work'] })
    })
    expect(again.mode()).toBe('auto')
  })
  it('refuses an unknown mode', () => {
    expect(() => make().safety.setMode('yolo' as ApprovalMode)).toThrow()
  })
})

describe('AuditLog', () => {
  it('lists newest first, filters and searches, and redacts keys', () => {
    const a = new AuditLog(':memory:')
    const base = {
      tool: 'run_command',
      tier: 'safe' as const,
      category: 'safe',
      mode: 'ask-risky' as const,
      detail: '',
      ok: null
    }
    a.record({ ...base, at: 1, action: 'dir', decision: 'safe' })
    a.record({
      ...base,
      at: 2,
      action: 'curl -H "Authorization: Bearer sk-abcdefghijklmnopqrstuvwxyz0123456789"',
      decision: 'denied'
    })
    a.record({ ...base, at: 3, action: 'git status', decision: 'safe' })
    expect(a.list().map((e) => e.action)[0]).toBe('git status')
    expect(a.list({ decision: 'denied' })).toHaveLength(1)
    expect(a.list({ text: 'git' })).toHaveLength(1)
    expect(JSON.stringify(a.list())).not.toContain('sk-abcdefghijkl')
    a.clear()
    expect(a.count()).toBe(0)
  })
})

describe('ToolRegistry with the gate', () => {
  const terminal = {
    calls: [] as unknown[],
    call: async function (c: unknown) {
      this.calls.push(c)
      return { ok: true, text: '[exit code 0 · 0.1s]\nok' }
    },
    interrupt: () => undefined
  }

  it('runs an allowed command and writes the audit row', async () => {
    terminal.calls.length = 0
    const { safety, audit } = make()
    const reg = new ToolRegistry(
      terminal,
      undefined,
      () => 'C:\\work',
      undefined,
      undefined,
      undefined,
      safety
    )
    const out = await reg.execute('run_command', { command: 'node test.js' })
    expect(out.ok).toBe(true)
    expect(terminal.calls).toHaveLength(1)
    expect(audit.list()[0]).toMatchObject({ decision: 'safe', ok: true })
  })

  it('does not reach the terminal when the command is blocked or denied', async () => {
    terminal.calls.length = 0
    const { safety, answer } = make('ask-risky')
    const reg = new ToolRegistry(
      terminal,
      undefined,
      () => 'C:\\work',
      undefined,
      undefined,
      undefined,
      safety
    )
    const blocked = await reg.execute('run_command', { command: 'format D:' })
    expect(blocked.refused).toBe(true)
    const p = reg.execute('run_command', { command: 'Remove-Item a.txt' })
    await answer('deny')
    expect((await p).ok).toBe(false)
    expect(terminal.calls).toHaveLength(0)
  })

  it('Stop through the registry closes an open card', async () => {
    const { safety } = make('ask-risky')
    const reg = new ToolRegistry(
      terminal,
      undefined,
      () => 'C:\\work',
      undefined,
      undefined,
      undefined,
      safety
    )
    const p = reg.execute('run_command', { command: 'Remove-Item a.txt' })
    await new Promise((r) => setTimeout(r, 5))
    reg.interrupt()
    expect((await p).ok).toBe(false)
  })
})
