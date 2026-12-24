import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import { IPC } from '@shared/ipc-channels'
import type { CheckpointService } from '../workspace/checkpoint-service'

const Id = z.string().regex(/^[0-9a-f]{40}$/)

export function registerCheckpointIpc(
  service: CheckpointService,
  getWindow: () => BrowserWindow | null
): void {
  // only our own window may restore files
  const handle = (channel: string, fn: (arg: unknown) => unknown): void => {
    ipcMain.handle(channel, (e: IpcMainInvokeEvent, arg: unknown) => {
      if (e.sender !== getWindow()?.webContents) throw new Error('untrusted sender')
      return fn(arg)
    })
  }
  handle(IPC.checkpointList, () => service.list())
  handle(IPC.checkpointPlan, (id) => service.plan(Id.parse(id)))
  handle(IPC.checkpointRestore, (id) => service.restore(Id.parse(id)))
}
