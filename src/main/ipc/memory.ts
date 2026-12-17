import { dialog, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { writeFileSync } from 'node:fs'
import { z } from 'zod'
import { IPC } from '@shared/ipc-channels'
import { MEMORY_KINDS, type MemoryState } from '@shared/memory'
import type { MemoryService } from '../memory/memory-service'

const Id = z.number().int().positive()
const Content = z.string().max(2000)

export function registerMemoryIpc(
  memory: MemoryService,
  getWindow: () => BrowserWindow | null
): void {
  const handle = (channel: string, fn: (arg: unknown) => unknown): void => {
    ipcMain.handle(channel, (e: IpcMainInvokeEvent, arg: unknown) => {
      if (e.sender !== getWindow()?.webContents) throw new Error('untrusted sender')
      return fn(arg)
    })
  }
  handle(IPC.memoryState, async (query): Promise<MemoryState> => ({
    settings: memory.settings(),
    items: memory.list(z.string().max(200).parse(query)),
    sessions: memory.recentSessions(),
    semantic: await memory.semantic()
  }))
  handle(IPC.memoryAdd, async (arg) => {
    const a = z.object({ kind: z.enum(MEMORY_KINDS), content: Content }).parse(arg)
    return (await memory.add(a.kind, a.content)) !== null
  })
  handle(IPC.memoryUpdate, (arg) => {
    const a = z.object({ id: Id, content: Content }).parse(arg)
    return memory.update(a.id, a.content)
  })
  handle(IPC.memoryDelete, (id) => memory.remove(Id.parse(id)))
  handle(IPC.memorySessionDelete, (id) => memory.removeSession(z.string().max(100).parse(id)))
  handle(IPC.memorySettings, (arg) =>
    memory.setSettings(z.object({ enabled: z.boolean(), autoExtract: z.boolean() }).parse(arg))
  )
  handle(IPC.memoryExport, async (arg) => {
    const format = z.enum(['json', 'md']).parse(arg)
    const win = getWindow()
    if (!win) return
    const r = await dialog.showSaveDialog(win, { defaultPath: `photon-memory.${format}` })
    if (!r.canceled && r.filePath) writeFileSync(r.filePath, memory.export(format), 'utf8')
  })
}
