import { describe, expect, it } from 'vitest'
import { agentTabState, tabState } from '../../src/renderer/termStatus'
import type { ChatItem } from '../../src/renderer/store/chat'
import type { TermTab } from '../../src/renderer/store/terminals'

const tool = (status: 'running' | 'ok' | 'error', name = 'run_command'): ChatItem => ({
  kind: 'tool', id: Math.random().toString(), name, args: '{}', status
})

describe('agentTabState', () => {
  it('is idle before any command', () => {
    expect(agentTabState([{ kind: 'user', id: '1', text: 'hi' }])).toBe('idle')
  })
  it('follows the latest run_command', () => {
    expect(agentTabState([tool('ok'), tool('running')])).toBe('running')
    expect(agentTabState([tool('error'), tool('ok')])).toBe('pass')
    expect(agentTabState([tool('ok'), tool('error')])).toBe('fail')
  })
  it('ignores other tools', () => {
    expect(agentTabState([tool('ok'), tool('error', 'read_terminal')])).toBe('pass')
  })
})

describe('tabState', () => {
  const base: TermTab = { id: 'a', title: 't', agent: false, exited: false }
  it('user shells are idle until they exit', () => {
    expect(tabState(base, 'running')).toBe('idle')
  })
  it('agent tab uses the agent state', () => {
    expect(tabState({ ...base, agent: true }, 'running')).toBe('running')
  })
  it('job tabs run until they exit, then pass or fail by exit code', () => {
    const job = { ...base, agent: true, job: 'job-1' }
    expect(tabState(job, 'idle')).toBe('running')
    expect(tabState({ ...job, exited: true, exitCode: 0 }, 'idle')).toBe('pass')
    expect(tabState({ ...job, exited: true, exitCode: 1 }, 'idle')).toBe('fail')
  })
})
