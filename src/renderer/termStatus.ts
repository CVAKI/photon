import type { ChatItem } from './store/chat'
import type { TermTab } from './store/terminals'

/** What a terminal tab shows: nothing (idle), a circling logo (running), a check (passed) or a cross (failed). */
export type TabState = 'idle' | 'running' | 'pass' | 'fail'

/** The Agent tab follows the agent's latest run_command: running now, or how the last one ended. */
export function agentTabState(items: ChatItem[]): TabState {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]!
    if (it.kind === 'tool' && it.name === 'run_command') {
      return it.status === 'running' ? 'running' : it.status === 'ok' ? 'pass' : 'fail'
    }
  }
  return 'idle'
}

/** Background-job tabs run until the process exits; the exit code decides pass or fail. */
export function tabState(tab: TermTab, agent: TabState): TabState {
  if (tab.exited) return tab.exitCode === 0 ? 'pass' : tab.exitCode === undefined ? 'idle' : 'fail'
  if (tab.job) return 'running'
  if (tab.agent) return agent
  return 'idle'
}

export const STATE_LABEL: Record<TabState, string> = {
  idle: 'idle',
  running: 'running',
  pass: 'passed',
  fail: 'failed'
}
