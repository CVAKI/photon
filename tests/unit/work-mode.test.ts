import { describe, expect, it } from 'vitest'
import { ToolRegistry } from '../../src/main/agent/tools'
import { lineDiff, planSteps } from '../../src/shared/work-mode'

const terminal = { call: async () => ({ ok: true, text: 'ran' }), interrupt: () => {} }

describe('work modes', () => {
  it('plan mode offers no command tool and refuses one that is called anyway', async () => {
    const tools = new ToolRegistry(terminal)
    tools.setWorkMode('plan')
    expect(tools.names()).not.toContain('run_command')
    expect((await tools.execute('run_command', { command: 'dir' })).ok).toBe(false)
  })

  it('review mode runs nothing when there is nobody to ask', async () => {
    const tools = new ToolRegistry(terminal)
    tools.setWorkMode('review')
    expect((await tools.execute('run_command', { command: 'dir' })).ok).toBe(false)
  })

  it('reads the numbered steps and shows a change as a diff', () => {
    expect(planSteps('Plan:\n1. Read **cart.js**\n2) Fix it\n   3. nested')).toEqual([
      'Read cart.js',
      'Fix it'
    ])
    expect(lineDiff('a\nb\nc', 'a\nB\nc')).toBe('  a\n- b\n+ B\n  c')
  })
})
