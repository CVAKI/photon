import { ipcMain, type WebContents } from 'electron'
import { IPC } from '@shared/ipc-channels'
import {
  TermCreateSchema,
  TermIdSchema,
  TermResizeSchema,
  TermWriteSchema,
  type TermCreateResult
} from '@shared/terminal'
import type { TerminalService } from '../terminal/terminal-service'

// All handlers validate input with zod and only accept calls from the app window.
export function registerTerminalIpc(
  service: TerminalService,
  getWebContents: () => WebContents | null
): void {
  const trusted = (sender: WebContents): boolean => sender === getWebContents()

  ipcMain.handle(IPC.termCreate, (e, raw): TermCreateResult => {
    if (!trusted(e.sender)) return { ok: false, error: 'untrusted sender' }
    const p = TermCreateSchema.safeParse(raw)
    if (!p.success) return { ok: false, error: 'invalid arguments' }
    return service.create(p.data)
  })
  ipcMain.on(IPC.termWrite, (e, raw) => {
    if (!trusted(e.sender)) return
    const p = TermWriteSchema.safeParse(raw)
    if (p.success) service.write(p.data.id, p.data.data)
  })
  ipcMain.on(IPC.termResize, (e, raw) => {
    if (!trusted(e.sender)) return
    const p = TermResizeSchema.safeParse(raw)
    if (p.success) service.resize(p.data.id, p.data.cols, p.data.rows)
  })
  ipcMain.on(IPC.termClear, (e, raw) => {
    if (!trusted(e.sender)) return
    const p = TermIdSchema.safeParse(raw)
    if (p.success) service.clear(p.data.id)
  })
  ipcMain.handle(IPC.termKill, (e, raw) => {
    if (!trusted(e.sender)) return
    const p = TermIdSchema.safeParse(raw)
    if (p.success) service.kill(p.data.id)
  })
}
