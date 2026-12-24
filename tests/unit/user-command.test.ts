import { describe, expect, it, vi } from 'vitest'
import { runUserTool } from '../../src/main/agent/user-command'

const terminal = () => ({ call: vi.fn(async () => ({ ok: true, text: 'ran' })) })
const gate = (allow: boolean, text = '') => ({
  gate: vi.fn(async () =>
    allow
      ? { allow: true as const, auditId: 1, dialog: false }
      : { allow: false as const, auditId: 1, outcome: { ok: false, text } }
  ),
  finish: vi.fn()
})
const ws = () => 'C:\\ws'

describe('slash commands', () => {
  it('gates /run in the workspace, then runs and logs the result', async () => {
    const t = terminal()
    const s = gate(true)
    await runUserTool({ tool: 'run_command', command: 'dir' }, t, s, ws)
    expect(s.gate).toHaveBeenCalledWith('run_command', { command: 'dir', cwd: 'C:\\ws' })
    expect(t.call).toHaveBeenCalledWith({ tool: 'run_command', command: 'dir', cwd: 'C:\\ws' })
    expect(s.finish).toHaveBeenCalled()
  })

  it('runs nothing when the gate says no', async () => {
    const t = terminal()
    const out = await runUserTool(
      { tool: 'run_command', command: 'x', background: true },
      t,
      gate(false, 'Blocked: no.'),
      ws
    )
    expect(out.text).toContain('never allowed')
    expect(t.call).not.toHaveBeenCalled()
  })

  it('passes the other slash tools straight to the terminal', async () => {
    const t = terminal()
    const s = gate(true)
    await runUserTool({ tool: 'list_jobs' }, t, s, ws)
    expect(s.gate).not.toHaveBeenCalled()
    expect(t.call).toHaveBeenCalledWith({ tool: 'list_jobs' })
  })
})
