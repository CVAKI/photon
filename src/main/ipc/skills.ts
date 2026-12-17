import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import { IPC } from '@shared/ipc-channels'
import type { SkillResult } from '@shared/skills'
import type { SkillService } from '../skills/skill-service'

const Id = z.string().min(1).max(300)
const Save = z.object({ id: Id.nullable(), content: z.string().max(100_000) })

export function registerSkillIpc(
  skills: SkillService,
  getWindow: () => BrowserWindow | null
): void {
  const handle = (channel: string, fn: (arg: unknown) => unknown): void => {
    ipcMain.handle(channel, (e: IpcMainInvokeEvent, arg: unknown) => {
      if (e.sender !== getWindow()?.webContents) throw new Error('untrusted sender')
      return fn(arg)
    })
  }
  const attempt = (fn: () => void): SkillResult => {
    try {
      fn()
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  }
  handle(IPC.skillList, () => skills.list())
  handle(IPC.skillRead, (id) => skills.read(Id.parse(id)))
  handle(IPC.skillSave, (arg) =>
    attempt(() => {
      const { id, content } = Save.parse(arg)
      skills.save(id, content)
    })
  )
  handle(IPC.skillDelete, (id) => attempt(() => skills.remove(Id.parse(id))))
}
