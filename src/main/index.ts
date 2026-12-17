import { app, BrowserWindow, dialog, ipcMain, Menu, shell, session } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { APP_NAME } from '@shared/types'
import { IPC } from '@shared/ipc-channels'
import { TerminalService } from './terminal/terminal-service'
import { registerTerminalIpc } from './ipc/terminal'
import { registerAgentIpc } from './ipc/agent'
import { JobManager } from './terminal/job-manager'
import { AgentTerminal } from './agent/agent-terminal'
import { createProviderService, registerProviderIpc } from './ipc/provider'
import { AgentRuntime } from './agent/runtime'
import { ToolRegistry } from './agent/tools'
import { WorkspaceService } from './workspace/workspace-service'
import { FileTools } from './workspace/file-tools'
import { registerWorkspaceIpc } from './ipc/workspace'
import { SkillService } from './skills/skill-service'
import { SAMPLE_SKILLS } from './skills/samples'
import { registerSkillIpc } from './ipc/skills'
import { MemoryService } from './memory/memory-service'
import { ollamaEmbedder } from './memory/embedder'
import { createMemoryHooks } from './memory/hooks'
import { registerMemoryIpc } from './ipc/memory'

const isDev = !app.isPackaged && !!process.env['ELECTRON_RENDERER_URL']

// Dev needs 'unsafe-inline' scripts + websocket for Vite HMR; production is strict.
const CSP = isDev
  ? "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' ws://localhost:* http://localhost:*"
  : "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"

let win: BrowserWindow | null = null

const send = (channel: string, ...args: unknown[]): void => {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args)
}
const terminals = new TerminalService({
  data: (id, data) => send(IPC.termData, id, data),
  exit: (id, code) => send(IPC.termExit, id, code)
})
// Background jobs get their own terminal; tell the UI to show it as a tab.
const jobs = new JobManager(terminals, {
  onSpawn: (j) =>
    send(IPC.termAdopt, { id: j.termId, title: `job: ${j.name}`, shell: j.shell, jobId: j.id })
})
const agentTerminal = new AgentTerminal(terminals, jobs)

/** Window/taskbar icon in dev (the packaged app gets its icon from electron-builder). */
function appIcon(): string | undefined {
  const p = join(__dirname, '../../resources/icon.ico')
  return existsSync(p) ? p : undefined
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1000,
    minHeight: 640,
    title: APP_NAME,
    icon: appIcon(),
    backgroundColor: '#17181a',
    frame: false, // custom title bar in the renderer
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  })
  const w = win

  w.once('ready-to-show', () => w.show())
  w.on('page-title-updated', (e) => e.preventDefault())

  const pushState = (): void => {
    if (!w.isDestroyed()) w.webContents.send(IPC.winState, w.isMaximized())
  }
  w.on('maximize', pushState)
  w.on('unmaximize', pushState)
  w.on('closed', () => {
    terminals.killAll() // no orphan shells after the window closes
    win = null
  })

  // Never navigate the app window or open new Electron windows; send http(s) to the OS browser.
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  w.webContents.on('will-navigate', (e) => e.preventDefault())

  if (isDev) void w.loadURL(process.env['ELECTRON_RENDERER_URL']!)
  else void w.loadFile(join(__dirname, '../renderer/index.html'))
}

function registerWindowIpc(): void {
  ipcMain.handle(IPC.winMinimize, () => win?.minimize())
  ipcMain.handle(IPC.winToggleMaximize, () => {
    if (!win) return false
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
    return win.isMaximized()
  })
  ipcMain.handle(IPC.winClose, () => win?.close())
  ipcMain.handle(IPC.winIsMaximized, () => !!win?.isMaximized())
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null)
  session.defaultSession.webRequest.onHeadersReceived((details, cb) => {
    cb({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [CSP] } })
  })
  // Deny all permission requests (camera, mic, etc.) by default.
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))

  registerWindowIpc()
  registerTerminalIpc(terminals, () => win?.webContents ?? null)
  const providers = createProviderService((e) => send(IPC.gatewayEvent, e))
  const workspace = new WorkspaceService(
    join(app.getPath('userData'), 'workspace.json'),
    join(app.getPath('home'), 'PhotonWorkspace'),
    process.env['PHOTON_WORKSPACE']
  )
  const files = new FileTools(workspace, async (path) => {
    if (!win) return false
    const r = await dialog.showMessageBox(win, {
      type: 'warning',
      message: 'Let the agent delete this file?',
      detail: path,
      buttons: ['Cancel', 'Delete'],
      defaultId: 0,
      cancelId: 0
    })
    return r.response === 1
  })
  registerWorkspaceIpc(workspace, files, () => win)
  const skills = new SkillService(
    join(app.getPath('userData'), 'skills'),
    () => workspace.root(),
    SAMPLE_SKILLS
  )
  registerSkillIpc(skills, () => win)
  const approveSkill = async (name: string, description: string, instructions: string) => {
    if (!win) return false
    const r = await dialog.showMessageBox(win, {
      type: 'question',
      message: `Let the agent save the skill "${name}"?`,
      detail: `${description}\n\n${instructions.slice(0, 1500)}${instructions.length > 1500 ? '\n[…]' : ''}`,
      buttons: ['Cancel', 'Save'],
      defaultId: 0,
      cancelId: 0
    })
    return r.response === 1
  }
  const memory = new MemoryService(join(app.getPath('userData'), 'memory.db'), ollamaEmbedder())
  registerMemoryIpc(memory, () => win)
  const runtime = new AgentRuntime({
    ...createMemoryHooks(
      memory,
      (chain, req) => providers.gateway.stream(chain, req),
      () => providers.service.resolveChain(),
      () => workspace.root()
    ),
    stream: (chain, req) => providers.gateway.stream(chain, req),
    resolveChain: () => providers.service.resolveChain(),
    tools: new ToolRegistry(agentTerminal, files, () => workspace.root(), {
      service: skills,
      approve: approveSkill
    }),
    promptExtra: () => skills.promptIndex(),
    workspace: () => workspace.root(),
    emit: (e) => send(IPC.agentEvent, e)
  })
  registerAgentIpc(agentTerminal, runtime, () => win?.webContents ?? null)
  registerProviderIpc(providers, () => win?.webContents ?? null)
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', () => terminals.killAll())

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
