import { dialog, ipcMain, shell, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { pathToFileURL } from 'node:url'
import { IPC } from '@shared/ipc-channels'
import type { FileTools } from '../workspace/file-tools'
import type { WorkspaceService } from '../workspace/workspace-service'

export function registerWorkspaceIpc(
  ws: WorkspaceService,
  files: FileTools,
  getWindow: () => BrowserWindow | null
): void {
  const handle = (channel: string, fn: (arg: unknown) => unknown): void => {
    ipcMain.handle(channel, (e: IpcMainInvokeEvent, arg: unknown) => {
      if (e.sender !== getWindow()?.webContents) throw new Error('untrusted sender')
      return fn(arg)
    })
  }
  // the renderer never sends a folder to use: the user picks it in the system dialog
  const choose = async (use: (folder: string) => void) => {
    const win = getWindow()
    if (!win) return { info: ws.info() }
    const r = await dialog.showOpenDialog(win, {
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: ws.root()
    })
    try {
      if (!r.canceled && r.filePaths[0]) use(r.filePaths[0])
      return { info: ws.info() }
    } catch (e) {
      return { info: ws.info(), error: e instanceof Error ? e.message : String(e) }
    }
  }
  handle(IPC.workspaceInfo, () => ws.info())
  handle(IPC.workspacePick, () => choose((f) => ws.setRoot(f)))
  handle(IPC.workspaceAllow, () => choose((f) => ws.addAllowed(f)))
  handle(IPC.workspaceRemove, (folder) => {
    if (typeof folder === 'string') ws.removeAllowed(folder)
    return ws.info()
  })
  handle(IPC.workspaceList, (path) => files.entries(typeof path === 'string' && path ? path : '.'))
  handle(IPC.workspaceOpen, async (app) => {
    if (app === 'vscode')
      await shell.openExternal(`vscode://file${pathToFileURL(ws.root()).pathname}`)
    else await shell.openPath(ws.root())
  })
}
