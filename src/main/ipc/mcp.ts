import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import { IPC } from '../../shared/ipc-channels'
import type { McpManager } from '../mcp/client'

const Name = z.string().min(1).max(20)

export function registerMcpIpc(mcp: McpManager, getWindow: () => BrowserWindow | null): void {
  // only our own window may add a server: adding one starts a program
  const handle = (channel: string, fn: (arg: unknown) => unknown): void => {
    ipcMain.handle(channel, (e: IpcMainInvokeEvent, arg: unknown) => {
      if (e.sender !== getWindow()?.webContents) throw new Error('untrusted sender')
      return fn(arg)
    })
  }
  handle(IPC.mcpList, async () => {
    await mcp.sync()
    return mcp.list()
  })
  handle(IPC.mcpAdd, async (s) => {
    await mcp.add(s)
    return mcp.list()
  })
  handle(IPC.mcpRemove, async (n) => {
    await mcp.remove(Name.parse(n))
    return mcp.list()
  })
  handle(IPC.mcpEnable, async (a) => {
    const { name, on } = z.object({ name: Name, on: z.boolean() }).parse(a)
    await mcp.setEnabled(name, on)
    return mcp.list()
  })
  handle(IPC.mcpRestart, async (n) => {
    await mcp.restart(Name.parse(n))
    return mcp.list()
  })
  handle(IPC.mcpLog, (n) => mcp.log(Name.parse(n)))
}
