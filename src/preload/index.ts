import { version } from '../../package.json'
import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '../shared/ipc-channels'
import type { PhotonApi } from '../shared/bridge'
import type { AdoptedTerminal } from '../shared/agent-tools'
import type { GatewayNotice } from '../shared/providers'
import type { AgentEvent } from '../shared/agent-events'
import type { UpdateState } from '../shared/update'

const api: PhotonApi = {
  version,
  update: {
    get: () => ipcRenderer.invoke(IPC.updateGet),
    act: (action) => ipcRenderer.send(IPC.updateAct, action),
    onState: (cb) => {
      const h = (_e: unknown, state: UpdateState | null): void => cb(state)
      ipcRenderer.on(IPC.updateState, h)
      return () => ipcRenderer.removeListener(IPC.updateState, h)
    }
  },
  win: {
    minimize: () => void ipcRenderer.invoke(IPC.winMinimize),
    toggleMaximize: () => ipcRenderer.invoke(IPC.winToggleMaximize),
    close: () => void ipcRenderer.invoke(IPC.winClose),
    isMaximized: () => ipcRenderer.invoke(IPC.winIsMaximized),
    onState: (cb) => {
      const h = (_e: unknown, maximized: boolean): void => cb(maximized)
      ipcRenderer.on(IPC.winState, h)
      return () => ipcRenderer.removeListener(IPC.winState, h)
    }
  },
  term: {
    create: (opts) => ipcRenderer.invoke(IPC.termCreate, opts),
    write: (id, data) => ipcRenderer.send(IPC.termWrite, { id, data }),
    resize: (id, cols, rows) => ipcRenderer.send(IPC.termResize, { id, cols, rows }),
    kill: (id) => ipcRenderer.invoke(IPC.termKill, { id }),
    clear: (id) => ipcRenderer.send(IPC.termClear, { id }),
    onData: (cb) => {
      const h = (_e: unknown, id: string, data: string): void => cb(id, data)
      ipcRenderer.on(IPC.termData, h)
      return () => ipcRenderer.removeListener(IPC.termData, h)
    },
    onExit: (cb) => {
      const h = (_e: unknown, id: string, code: number): void => cb(id, code)
      ipcRenderer.on(IPC.termExit, h)
      return () => ipcRenderer.removeListener(IPC.termExit, h)
    },
    onAdopt: (cb) => {
      const h = (_e: unknown, t: AdoptedTerminal): void => cb(t)
      ipcRenderer.on(IPC.termAdopt, h)
      return () => ipcRenderer.removeListener(IPC.termAdopt, h)
    }
  },
  web: {
    onState: (cb) => {
      const h = (_e: unknown, s: { open: boolean; url: string; handoff: string }): void => cb(s)
      ipcRenderer.on(IPC.webState, h)
      return () => ipcRenderer.removeListener(IPC.webState, h)
    },
    bounds: (b) => ipcRenderer.send(IPC.webBounds, b),
    reload: () => ipcRenderer.send(IPC.webReload),
    inspect: (kind, arg) => ipcRenderer.invoke(IPC.webInspect, kind, arg),
    handoff: (done) => ipcRenderer.send(IPC.webHandoff, done),
    stop: () => {
      ipcRenderer.send(IPC.webStop)
      void ipcRenderer.invoke(IPC.agentStop)
    }
  },
  agent: {
    tool: (call) => ipcRenderer.invoke(IPC.agentTool, call),
    run: (text, mode) => ipcRenderer.invoke(IPC.agentRun, { text, ...(mode ? { mode } : {}) }),
    stop: () => void ipcRenderer.invoke(IPC.agentStop),
    reset: () => void ipcRenderer.invoke(IPC.agentReset),
    restore: () => ipcRenderer.invoke(IPC.agentRestore),
    onEvent: (cb) => {
      const h = (_e: unknown, ev: AgentEvent): void => cb(ev)
      ipcRenderer.on(IPC.agentEvent, h)
      return () => ipcRenderer.removeListener(IPC.agentEvent, h)
    }
  },
  workspace: {
    info: () => ipcRenderer.invoke(IPC.workspaceInfo),
    pick: () => ipcRenderer.invoke(IPC.workspacePick),
    allow: () => ipcRenderer.invoke(IPC.workspaceAllow),
    remove: (folder) => ipcRenderer.invoke(IPC.workspaceRemove, folder),
    list: (path) => ipcRenderer.invoke(IPC.workspaceList, path),
    open: (app) => ipcRenderer.invoke(IPC.workspaceOpen, app)
  },
  skills: {
    list: () => ipcRenderer.invoke(IPC.skillList),
    read: (id) => ipcRenderer.invoke(IPC.skillRead, id),
    save: (id, content) => ipcRenderer.invoke(IPC.skillSave, { id, content }),
    remove: (id) => ipcRenderer.invoke(IPC.skillDelete, id)
  },
  checkpoints: {
    list: () => ipcRenderer.invoke(IPC.checkpointList),
    plan: (id) => ipcRenderer.invoke(IPC.checkpointPlan, id),
    restore: (id) => ipcRenderer.invoke(IPC.checkpointRestore, id)
  },
  clipboard: {
    read: () => ipcRenderer.invoke(IPC.clipboardRead),
    write: (text) => ipcRenderer.invoke(IPC.clipboardWrite, text)
  },
  mcp: {
    list: () => ipcRenderer.invoke(IPC.mcpList),
    add: (server) => ipcRenderer.invoke(IPC.mcpAdd, server),
    remove: (name) => ipcRenderer.invoke(IPC.mcpRemove, name),
    enable: (name, on) => ipcRenderer.invoke(IPC.mcpEnable, { name, on }),
    restart: (name) => ipcRenderer.invoke(IPC.mcpRestart, name),
    log: (name) => ipcRenderer.invoke(IPC.mcpLog, name)
  },
  safety: {
    setSteps: (n) => ipcRenderer.invoke(IPC.safetySetSteps, n),
    state: () => ipcRenderer.invoke(IPC.safetyState),
    setMode: (mode) => ipcRenderer.invoke(IPC.safetySetMode, mode),
    decide: (id, decision, accepted) =>
      ipcRenderer.invoke(IPC.agentApproval, { id, decision, accepted }),
    setReview: (on) => ipcRenderer.invoke(IPC.safetySetReview, on),
    audit: (query) => ipcRenderer.invoke(IPC.safetyAudit, query ?? {}),
    clearAudit: () => ipcRenderer.invoke(IPC.safetyAuditClear)
  },
  linux: {
    ready: () => ipcRenderer.invoke(IPC.linuxReady),
    setup: () => ipcRenderer.invoke(IPC.linuxSetup),
    log: () => ipcRenderer.invoke(IPC.linuxLog),
    screen: () => ipcRenderer.invoke(IPC.linuxScreen),
    clear: () => ipcRenderer.invoke(IPC.linuxClear)
  },
  tools: {
    state: () => ipcRenderer.invoke(IPC.toolsState),
    uninstall: (id) => ipcRenderer.invoke(IPC.toolsUninstall, id),
    update: (id) => ipcRenderer.invoke(IPC.toolsUpdate, id),
    setGithubToken: (token) => ipcRenderer.invoke(IPC.toolsToken, token),
    openFolder: () => ipcRenderer.invoke(IPC.toolsOpenFolder)
  },
  memory: {
    state: (query) => ipcRenderer.invoke(IPC.memoryState, query),
    add: (kind, content) => ipcRenderer.invoke(IPC.memoryAdd, { kind, content }),
    update: (id, content) => ipcRenderer.invoke(IPC.memoryUpdate, { id, content }),
    remove: (id) => ipcRenderer.invoke(IPC.memoryDelete, id),
    removeSession: (id) => ipcRenderer.invoke(IPC.memorySessionDelete, id),
    setSettings: (settings) => ipcRenderer.invoke(IPC.memorySettings, settings),
    export: (format) => ipcRenderer.invoke(IPC.memoryExport, format)
  },
  telemetry: {
    summary: (range) => ipcRenderer.invoke(IPC.telemetrySummary, { range }),
    settings: () => ipcRenderer.invoke(IPC.telemetrySettings),
    setBudget: (budget) => ipcRenderer.invoke(IPC.telemetrySetBudget, budget),
    setPrices: (json) => ipcRenderer.invoke(IPC.telemetrySetPrices, { json }),
    setOtel: (config) => ipcRenderer.invoke(IPC.telemetrySetOtel, config),
    clear: () => ipcRenderer.invoke(IPC.telemetryClear),
    onChange: (cb) => {
      const h = (): void => cb()
      ipcRenderer.on(IPC.telemetryChanged, h)
      return () => ipcRenderer.removeListener(IPC.telemetryChanged, h)
    }
  },
  provider: {
    roles: () => ipcRenderer.invoke(IPC.providerGetRoles),
    setRoles: (roles) => ipcRenderer.invoke(IPC.providerSetRoles, roles),
    saveKey: (input) => ipcRenderer.invoke(IPC.providerSaveKey, input),
    listKeys: () => ipcRenderer.invoke(IPC.providerListKeys),
    deleteKey: (keyId) => ipcRenderer.invoke(IPC.providerDeleteKey, { keyId }),
    models: (provider, refresh = false) =>
      ipcRenderer.invoke(IPC.providerModels, { provider, refresh }),
    getDefaults: () => ipcRenderer.invoke(IPC.providerGetDefaults),
    setDefault: (provider, model) =>
      ipcRenderer.invoke(IPC.providerSetDefault, { provider, model }),
    probe: (provider, model) => ipcRenderer.invoke(IPC.providerProbe, { provider, model }),
    reviveKey: (keyId) => ipcRenderer.invoke(IPC.providerReviveKey, { keyId }),
    setBudget: (keyId, budget) => ipcRenderer.invoke(IPC.providerSetBudget, { keyId, budget }),
    moveKey: (keyId, dir) => ipcRenderer.invoke(IPC.providerMoveKey, { keyId, dir }),
    getStrategy: () => ipcRenderer.invoke(IPC.providerGetStrategy),
    setStrategy: (strategy) => ipcRenderer.invoke(IPC.providerSetStrategy, { strategy }),
    getChain: () => ipcRenderer.invoke(IPC.providerGetChain),
    setChain: (chain) => ipcRenderer.invoke(IPC.providerSetChain, { chain }),
    onEvent: (cb) => {
      const h = (_e: unknown, n: GatewayNotice): void => cb(n)
      ipcRenderer.on(IPC.gatewayEvent, h)
      return () => ipcRenderer.removeListener(IPC.gatewayEvent, h)
    }
  }
}

contextBridge.exposeInMainWorld('photon', api)
