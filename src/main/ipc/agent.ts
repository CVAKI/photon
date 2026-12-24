import { ipcMain, type WebContents } from 'electron'
import { IPC } from '@shared/ipc-channels'
import type { ToolOutcome } from '@shared/agent-tools'
import { AgentRunSchema } from '@shared/agent-events'
import type { AgentRuntime } from '../agent/runtime'

// AgentTerminal.call() validates the arguments with zod; here we only check who is asking.
// userTool puts slash commands through the safety gate.
export function registerAgentIpc(
  runtime: AgentRuntime,
  getWebContents: () => WebContents | null,
  onNewChat: () => void,
  userTool: (raw: unknown) => Promise<ToolOutcome>
): void {
  ipcMain.handle(IPC.agentTool, (e, raw): Promise<ToolOutcome> | ToolOutcome => {
    if (e.sender !== getWebContents()) return { ok: false, text: 'untrusted sender' }
    return userTool(raw)
  })
  ipcMain.handle(IPC.agentRun, (e, raw): { ok: boolean; error?: string } => {
    if (e.sender !== getWebContents()) return { ok: false, error: 'untrusted sender' }
    const p = AgentRunSchema.safeParse(raw)
    if (!p.success) return { ok: false, error: 'invalid arguments' }
    if (runtime.running) return { ok: false, error: 'The agent is still working.' }
    void runtime.run(p.data.text, p.data.mode ?? 'loop') // progress arrives as agent:event
    return { ok: true }
  })
  ipcMain.handle(IPC.agentStop, (e) => {
    if (e.sender === getWebContents()) runtime.stop()
  })
  ipcMain.handle(IPC.agentReset, (e) => {
    if (e.sender !== getWebContents()) return
    runtime.reset()
    onNewChat()
  })
}
