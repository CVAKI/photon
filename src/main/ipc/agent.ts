import { ipcMain, type WebContents } from 'electron'
import { IPC } from '@shared/ipc-channels'
import type { ToolOutcome } from '@shared/agent-tools'
import { AgentRunSchema } from '@shared/agent-events'
import type { AgentTerminal } from '../agent/agent-terminal'
import type { AgentRuntime } from '../agent/runtime'

// AgentTerminal.call() validates the arguments with zod; here we only check who is asking.
// WO-013 adds approval (human in the loop) before risky commands run.
export function registerAgentIpc(
  agent: AgentTerminal,
  runtime: AgentRuntime,
  getWebContents: () => WebContents | null
): void {
  ipcMain.handle(IPC.agentTool, (e, raw): Promise<ToolOutcome> | ToolOutcome => {
    if (e.sender !== getWebContents()) return { ok: false, text: 'untrusted sender' }
    return agent.call(raw)
  })
  ipcMain.handle(IPC.agentRun, (e, raw): { ok: boolean; error?: string } => {
    if (e.sender !== getWebContents()) return { ok: false, error: 'untrusted sender' }
    const p = AgentRunSchema.safeParse(raw)
    if (!p.success) return { ok: false, error: 'invalid arguments' }
    if (runtime.running) return { ok: false, error: 'The agent is still working.' }
    void runtime.run(p.data.text) // progress arrives as agent:event
    return { ok: true }
  })
  ipcMain.handle(IPC.agentStop, (e) => {
    if (e.sender === getWebContents()) runtime.stop()
  })
  ipcMain.handle(IPC.agentReset, (e) => {
    if (e.sender === getWebContents()) runtime.reset()
  })
}
