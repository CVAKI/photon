import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import { IPC } from '@shared/ipc-channels'
import { APPROVAL_MODES } from '@shared/safety'
import type { SafetyService } from '../safety/safety-service'
import type { AuditLog } from '../safety/audit-log'

const Mode = z.enum(APPROVAL_MODES)
const Decide = z.object({
  id: z.string().min(1).max(100),
  decision: z.enum(['approve', 'always', 'deny'])
})
const Query = z.object({
  limit: z.number().int().min(1).max(1000).optional(),
  decision: z
    .enum(['safe', 'auto', 'rule', 'approved', 'always', 'denied', 'blocked', 'stopped'])
    .optional(),
  text: z.string().max(200).optional()
})

export function registerSafetyIpc(
  safety: SafetyService,
  audit: AuditLog,
  getWindow: () => BrowserWindow | null
): void {
  // only our own window may answer: a card is a permission
  const handle = (channel: string, fn: (arg: unknown) => unknown): void => {
    ipcMain.handle(channel, (e: IpcMainInvokeEvent, arg: unknown) => {
      if (e.sender !== getWindow()?.webContents) throw new Error('untrusted sender')
      return fn(arg)
    })
  }
  handle(IPC.safetyState, () => ({ mode: safety.mode() }))
  handle(IPC.safetySetMode, (m) => {
    safety.setMode(Mode.parse(m))
    return { mode: safety.mode() }
  })
  handle(IPC.agentApproval, (arg) => {
    const { id, decision } = Decide.parse(arg)
    return safety.decide(id, decision)
  })
  handle(IPC.safetyAudit, (q) => audit.list(Query.parse(q ?? {})))
  handle(IPC.safetyAuditClear, () => audit.clear())
}
