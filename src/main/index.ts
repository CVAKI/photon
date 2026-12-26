import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  clipboard,
  Menu,
  shell,
  session,
  net,
  safeStorage
} from 'electron'
import { AgentWebView } from './web/web-view'
import { CodeMap } from './codemap/code-map'
import electronUpdater from 'electron-updater'
import { startAutoUpdate } from './updater'
import { fakeUpdater } from './fake-updater'
import { existsSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { APP_NAME } from '@shared/types'
import { IPC } from '@shared/ipc-channels'
import { TerminalService } from './terminal/terminal-service'
import { registerTerminalIpc } from './ipc/terminal'
import { registerAgentIpc } from './ipc/agent'
import { LinuxShell } from './linux/linux-shell'
import { runUserTool } from './agent/user-command'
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
import { openSplash, type Splash } from './splash'
import { MemoryService } from './memory/memory-service'
import { WebService } from './web/web-service'
import { ollamaEmbedder } from './memory/embedder'
import { createMemoryHooks } from './memory/hooks'
import { registerMemoryIpc } from './ipc/memory'
import { ToolHunter, type InstallApproval } from './toolhunter/tool-hunter'
import { ToolRegistry as InstalledTools } from './toolhunter/registry'
import { defaultExec } from './toolhunter/sources'
import { registerToolsIpc } from './ipc/tools'
import { AuditLog } from './safety/audit-log'
import { CheckpointService } from './workspace/checkpoint-service'
import { registerCheckpointIpc } from './ipc/checkpoints'
import { SafetyService } from './safety/safety-service'
import { JsonFile } from './gateway/key-store'
import { Router } from './gateway/router'
import { registerMcpIpc } from './ipc/mcp'
import { McpManager } from './mcp/client'
import { registerSafetyIpc } from './ipc/safety'
import { Telemetry } from './telemetry/metrics'
import { OtelExporter } from './telemetry/otel'
import { registerTelemetryIpc } from './ipc/telemetry'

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

// One copy at a time: two would write the same database and settings.
if (!app.requestSingleInstanceLock()) app.exit(0)
app.on('second-instance', () => {
  const w = BrowserWindow.getAllWindows()[0]
  if (w?.isMinimized()) w.restore()
  w?.focus()
})
// Must match appId, so Windows groups the taskbar icon with the installed shortcut.
app.setAppUserModelId('com.photon.app')

/** Window/taskbar icon in dev (the packaged app gets its icon from electron-builder). */
function appIcon(): string | undefined {
  const p = join(__dirname, '../../resources/icon.ico')
  return existsSync(p) ? p : undefined
}

/** Where the opening screen's files are: next to the app when packaged, in the project folder when developing. */
function splashDir(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'splash')
    : join(__dirname, '../../resources/splash')
}

function createWindow(splash: Splash | null = null): void {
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

  const ready = new Promise<void>((resolve) => w.once('ready-to-show', () => resolve()))
  if (splash)
    // the app opens full-screen, from behind the logo
    void splash.play(ready, () => {
      if (w.isDestroyed()) return
      w.maximize()
      w.show()
      w.focus()
    })
  else void ready.then(() => w.show())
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
  // first, so the logo is on screen while everything else starts (PHOTON_NO_SPLASH=1 turns it off)
  const splash = process.env['PHOTON_NO_SPLASH'] === '1' ? null : openSplash(splashDir())
  Menu.setApplicationMenu(null)
  session.defaultSession.webRequest.onHeadersReceived((details, cb) => {
    cb({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [CSP] } })
  })
  // Deny all permission requests (camera, mic, etc.) by default.
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))

  registerWindowIpc()
  registerTerminalIpc(terminals, () => win?.webContents ?? null)
  // WO-014: every model request is recorded (tokens, latency, ok, estimated cost) and checked against the budgets
  let changeTimer: ReturnType<typeof setTimeout> | null = null
  const telemetry = new Telemetry(join(app.getPath('userData'), 'memory.db'), {
    onChange: () => {
      if (changeTimer) return // at most one refresh every 400 ms
      changeTimer = setTimeout(() => {
        changeTimer = null
        send(IPC.telemetryChanged)
      }, 400)
    }
  })
  const otel = new OtelExporter({
    telemetry,
    version: app.getVersion(),
    fetcher: (url, init) => net.fetch(url, init)
  })
  otel.apply(telemetry.otel())
  const providers = createProviderService((e) => send(IPC.gatewayEvent, e), telemetry)
  // the chat a request belongs to, for the per-chat budget (set once the runtime exists)
  const sessionHolder: { id: () => string } = { id: () => '' }
  const counted: typeof providers.gateway.stream = (chain, req) =>
    providers.gateway.stream(chain, { ...req, sessionId: req.sessionId ?? sessionHolder.id() })
  const workspace = new WorkspaceService(
    join(app.getPath('userData'), 'workspace.json'),
    join(app.getPath('home'), 'PhotonWorkspace'),
    process.env['PHOTON_WORKSPACE']
  )
  const toolsFolder = join(app.getPath('userData'), 'tools')
  const files = new FileTools(
    workspace,
    async (path) => {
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
    },
    [toolsFolder] // the agent may read what it installed, never change it
  )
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
  // WO-012: tool hunter. Installs run in the visible Agent terminal, after the user has seen the evidence.
  const approveInstall = async (a: InstallApproval): Promise<boolean> => {
    if (!win) return false
    const r = await dialog.showMessageBox(win, {
      type: a.systemWide ? 'warning' : 'question',
      title: 'Install a tool',
      message: a.title,
      detail: [
        ...a.lines,
        ...(a.warnings.length ? ['', ...a.warnings.map((w) => `! ${w}`)] : []),
        '',
        'Commands that will run in the Agent terminal:',
        ...a.commands.map((c) => `> ${c.length > 300 ? `${c.slice(0, 300)}…` : c}`)
      ].join('\n'),
      buttons: ['Cancel', a.systemWide ? 'Install system-wide' : 'Install'],
      defaultId: 0,
      cancelId: 0
    })
    return r.response === 1
  }
  const hunter = new ToolHunter({
    toolsDir: toolsFolder,
    registry: new InstalledTools(join(app.getPath('userData'), 'tools.json')),
    run: (command, cwd, timeoutSec) =>
      agentTerminal.call({ tool: 'run_command', command, cwd, timeoutSec }),
    approve: approveInstall,
    confirm: async (title, detail) => {
      if (!win) return false
      const r = await dialog.showMessageBox(win, {
        type: 'warning',
        message: title,
        detail,
        buttons: ['Cancel', 'Uninstall'],
        defaultId: 0,
        cancelId: 0
      })
      return r.response === 1
    },
    secrets: {
      available: () => safeStorage.isAsyncEncryptionAvailable(),
      encrypt: async (plain) => (await safeStorage.encryptStringAsync(plain)).toString('base64'),
      decrypt: async (enc) =>
        (await safeStorage.decryptStringAsync(Buffer.from(enc, 'base64'))).result
    },
    source: {
      fetcher: (url, init) => net.fetch(url, init as Parameters<typeof net.fetch>[1]),
      exec: defaultExec
    }
  })
  // e2e only: behave like a PC with no Linux shell, whatever this PC has
  const linux = new LinuxShell(
    !app.isPackaged && process.env['PHOTON_E2E_NO_LINUX'] === '1'
      ? async () => ({ code: 1, out: 'WSL is not installed' })
      : undefined
  )
  registerToolsIpc(hunter, () => win, linux)
  const memory = new MemoryService(join(app.getPath('userData'), 'memory.db'), ollamaEmbedder())
  registerMemoryIpc(memory, () => win)
  // WO-013: every tool call goes through the safety gate (risk tier, approval mode, audit log)
  const audit = new AuditLog(join(app.getPath('userData'), 'memory.db'))
  const safety = new SafetyService({
    audit,
    settingsFile: join(app.getPath('userData'), 'safety.json'),
    emit: (e) => send(IPC.agentEvent, e),
    context: () => ({
      workspace: workspace.root(),
      allowed: workspace.roots(),
      readOnly: [toolsFolder],
      home: app.getPath('home'),
      knownTools: hunter
        .state()
        .tools.flatMap((t) => [
          t.name.split(/[./\\]/).pop() ?? t.name,
          (t.run ?? '')
            .split(/[\\/]/)
            .pop()
            ?.replace(/\.(?:exe|cmd|bat)$/i, '') ?? ''
        ])
        .filter(Boolean)
    })
  })
  registerSafetyIpc(safety, audit, () => win)
  const mcp = new McpManager(
    new JsonFile(join(app.getPath('userData'), 'mcp.json')),
    {
      available: () => safeStorage.isAsyncEncryptionAvailable(),
      encrypt: async (plain) => (await safeStorage.encryptStringAsync(plain)).toString('base64'),
      decrypt: async (enc) =>
        (await safeStorage.decryptStringAsync(Buffer.from(enc, 'base64'))).result
    },
    () => workspace.root()
  )
  registerMcpIpc(mcp, () => win)
  void mcp.load()
  app.on('before-quit', () => void mcp.close())
  // the page itself is refused clipboard access, so copy and paste go through here, for our window only
  ipcMain.handle(IPC.clipboardRead, (e) =>
    e.sender === win?.webContents ? clipboard.readText() : ''
  )
  ipcMain.handle(IPC.clipboardWrite, (e, text: unknown) => {
    if (e.sender === win?.webContents && typeof text === 'string') clipboard.writeText(text)
  })
  const checkpoints = new CheckpointService(join(app.getPath('userData'), 'checkpoints'), () =>
    workspace.root()
  )
  registerCheckpointIpc(checkpoints, () => win)
  const codeMap = new CodeMap(join(app.getPath('userData'), 'codemap.json'))
  const agentView = new AgentWebView(
    () => win,
    () => workspace.root(),
    (s) => send(IPC.webState, s)
  )
  app.on('will-quit', () => agentView.close())
  ipcMain.on(IPC.webBounds, (e, b) => {
    if (e.sender === win?.webContents) agentView.setBounds(b)
  })
  ipcMain.on(IPC.webReload, (e) => {
    if (e.sender === win?.webContents) agentView.reload()
  })
  ipcMain.handle(IPC.webInspect, (e, kind, arg) =>
    e.sender === win?.webContents ? agentView.inspect(String(kind), String(arg).slice(0, 4000)) : ''
  )
  ipcMain.on(IPC.webHandoff, (e, done) => {
    if (e.sender === win?.webContents) agentView.endHandoff(done === true ? 'done' : 'cannot')
  })
  ipcMain.on(IPC.webStop, (e) => {
    if (e.sender === win?.webContents) agentView.close()
  })
  const router = new Router(new JsonFile(join(app.getPath('userData'), 'roles.json')))
  void router.load()
  const runtime = new AgentRuntime({
    maxSteps: () => safety.maxSteps(),
    router,
    ...createMemoryHooks(
      memory,
      // memory notes are a side job: the fast model writes them
      (chain, req) => counted(chain, { ...req, role: 'fast' }),
      async () => router.chain('fast', await providers.service.resolveChain()),
      () => workspace.root()
    ),
    stream: counted,
    resolveChain: () => providers.service.resolveChain(),
    tools: new ToolRegistry(
      agentTerminal,
      files,
      () => workspace.root(),
      {
        service: skills,
        approve: approveSkill
      },
      new WebService({
        searchFetcher: (url, init) => net.fetch(url, init as Parameters<typeof net.fetch>[1])
      }),
      hunter,
      safety,
      linux,
      (label) => checkpoints.save(label),
      mcp,
      codeMap,
      agentView
    ),
    promptExtra: () => {
      void codeMap.refresh(workspace.root()).catch(() => undefined) // ready for the next step
      return [
        ...skills.promptIndex(),
        ...hunter.promptIndex(),
        ...codeMap.summary(workspace.root())
      ]
    },
    workspace: () => workspace.root(),
    emit: (e) => send(IPC.agentEvent, e),
    delegation: true,
    verify: true,
    onDelegate: ({ agent, task, ok }) => {
      audit.record({
        at: Date.now(),
        tool: 'delegate',
        action: `delegate ${agent}: ${task.slice(0, 500)}`,
        tier: 'safe',
        category: 'delegate',
        mode: safety.mode(),
        decision: 'safe',
        detail: 'Handed to a sub-agent. Its tool calls are logged on their own.',
        ok
      })
    }
  })
  sessionHolder.id = () => runtime.session
  registerTelemetryIpc(
    telemetry,
    otel,
    () => runtime.session,
    () => win
  )
  registerAgentIpc(
    runtime,
    () => win?.webContents ?? null,
    () => {
      memory.startFresh()
      agentView.close()
    },
    (raw) => runUserTool(raw, agentTerminal, safety, () => workspace.root())
  )
  ipcMain.handle(IPC.agentRestore, (e) => {
    if (e.sender !== win?.webContents) return null
    // the window reloaded while the app kept running: show the same chat again
    if (runtime.messages.length > 0) return memory.restorableView(runtime.id)
    const last = memory.restorable()
    console.log(`restore: ${last ? `${last.messages.length} messages` : 'nothing to restore'}`)
    if (!last) return null
    runtime.resume(last.id, last.messages)
    return memory.restorableView(last.id)
  })
  registerProviderIpc(providers, () => win?.webContents ?? null, router)
  createWindow(splash)
  // installed app only: a dev or test run must never replace itself (PHOTON_FAKE_UPDATE shows a pretend one)
  const source = app.isPackaged
    ? electronUpdater.autoUpdater
    : process.env['PHOTON_FAKE_UPDATE'] === '1'
      ? fakeUpdater()
      : null
  const updates =
    source &&
    startAutoUpdate(source, {
      publish: (state) => send(IPC.updateState, state),
      // an installed app has no console: keep the lines where they can be read
      log: (line) => {
        try {
          appendFileSync(
            join(app.getPath('userData'), 'update.log'),
            `${new Date().toISOString()} ${line}\n`
          )
        } catch {
          // logging must never break the app
        }
      }
    })
  ipcMain.handle(IPC.updateGet, (e) =>
    e.sender === win?.webContents ? (updates?.state() ?? null) : null
  )
  ipcMain.on(IPC.updateAct, (e, action: unknown) => {
    if (e.sender !== win?.webContents) return
    if (action === 'download' || action === 'install' || action === 'later') updates?.act(action)
  })
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', () => terminals.killAll())

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
