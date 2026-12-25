import { describe, expect, it, vi } from 'vitest'
import { ToolRegistry, type SafetyGate } from '../../src/main/agent/tools'

const mcp = {
  defs: () => [{ name: 'mcp__a__delete_row', description: 'd', parameters: { type: 'object' } }],
  has: (id: string) => id.startsWith('mcp__'),
  call: vi.fn(async () => ({ ok: true, text: 'done' })),
  interrupt: () => {}
}

const registry = (safety?: SafetyGate) =>
  new ToolRegistry(
    { call: vi.fn(), interrupt: () => {} },
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    safety,
    undefined,
    undefined,
    mcp
  )

describe('WO-019 MCP in the registry', () => {
  it('runs nothing when the gate says no', async () => {
    const safety = {
      gate: async () => ({ allow: false, auditId: 1, outcome: { ok: false, text: 'no' } }),
      finish: () => {},
      stopPending: () => {},
      resetSession: () => {}
    } as unknown as SafetyGate
    expect((await registry(safety).execute('mcp__a__delete_row', {})).text).toBe('no')
    expect(mcp.call).not.toHaveBeenCalled()
  })

  it('offers no MCP tools without a gate or in plan mode', () => {
    expect(registry().names()).not.toContain('mcp__a__delete_row')
    const r = registry({} as SafetyGate)
    expect(r.names()).toContain('mcp__a__delete_row')
    r.setWorkMode('plan')
    expect(r.names()).not.toContain('mcp__a__delete_row')
  })
})
