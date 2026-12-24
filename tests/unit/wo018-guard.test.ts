import { expect, it, vi } from 'vitest'
import { ToolRegistry } from '../../src/main/agent/tools'

it('asks before checks are removed from a test file, even with review off', async () => {
  type Gate = (...args: unknown[]) => Promise<{ allow: false; auditId: number; outcome: object }>
  const gate = vi.fn<Gate>(async () => ({
    allow: false as const,
    auditId: 1,
    outcome: { ok: false, text: 'denied' }
  }))
  const files = { current: async () => "check('a', 1, 1)\ncheck('impossible', 1, 2)\n" }
  const tools = new ToolRegistry(
    { call: vi.fn(), interrupt: vi.fn() } as never,
    files as never,
    undefined,
    undefined,
    undefined,
    undefined,
    { gate, finish: vi.fn(), stopPending: vi.fn(), resetSession: vi.fn() } as never
  )
  await tools.execute('write_file', { path: 'C:\\w\\test.js', content: "check('a', 1, 1)\n" })
  expect(gate.mock.calls[0]![4]).toMatch(/removes checks/)
  await tools.execute('write_file', { path: 'C:\\w\\cart.js', content: 'x' })
  expect(gate.mock.calls[1]![4]).toBeUndefined()
})
