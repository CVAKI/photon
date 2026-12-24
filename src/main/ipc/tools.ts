import type { LinuxShell } from '../linux/linux-shell'
import { ipcMain, shell, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { mkdirSync } from 'node:fs'
import { z } from 'zod'
import { IPC } from '@shared/ipc-channels'
import type { ToolHunter } from '../toolhunter/tool-hunter'

const Id = z.string().min(1).max(300)

export function registerToolsIpc(
  hunter: ToolHunter,
  getWindow: () => BrowserWindow | null,
  linux: LinuxShell
): void {
  const handle = (channel: string, fn: (arg: unknown) => unknown): void => {
    ipcMain.handle(channel, (e: IpcMainInvokeEvent, arg: unknown) => {
      if (e.sender !== getWindow()?.webContents) throw new Error('untrusted sender')
      return fn(arg)
    })
  }
  handle(IPC.linuxReady, () => linux.ready())
  handle(IPC.linuxClear, () => linux.clear())
  handle(IPC.linuxScreen, () => linux.screen())
  handle(IPC.linuxLog, () => linux.log())
  handle(IPC.linuxSetup, () => linux.setup())
  handle(IPC.toolsState, () => hunter.state())
  handle(IPC.toolsUninstall, (id) => hunter.uninstall(Id.parse(id)))
  handle(IPC.toolsUpdate, (id) => hunter.update(Id.parse(id)))
  handle(IPC.toolsToken, (t) => hunter.setGithubToken(z.string().max(500).nullable().parse(t)))
  handle(IPC.toolsOpenFolder, async () => {
    const dir = hunter.state().folder
    mkdirSync(dir, { recursive: true })
    await shell.openPath(dir)
  })
}
