// IPC channel names. One namespace per work order.
export const IPC = {
  // WO-002: frameless window controls
  winMinimize: 'win:minimize',
  winToggleMaximize: 'win:toggle-maximize',
  winClose: 'win:close',
  winIsMaximized: 'win:is-maximized',
  winState: 'win:state', // main -> renderer
  // WO-003: terminal
  termCreate: 'term:create',
  termWrite: 'term:write',
  termResize: 'term:resize',
  termKill: 'term:kill',
  termClear: 'term:clear',
  termData: 'term:data', // main -> renderer
  termExit: 'term:exit', // main -> renderer
  // WO-004: agent terminal tools
  agentTool: 'agent:tool',
  // WO-007: agent runtime
  agentRun: 'agent:run',
  agentStop: 'agent:stop',
  agentReset: 'agent:reset',
  webState: 'web:state',
  webBounds: 'web:bounds',
  webStop: 'web:stop',
  webHandoff: 'web:handoff',
  webReload: 'web:reload',
  webInspect: 'web:inspect',
  agentRestore: 'agent:restore',
  agentEvent: 'agent:event', // main -> renderer
  termAdopt: 'term:adopt', // main -> renderer: a terminal main opened (background job) needs a tab
  // WO-008: workspace
  workspaceInfo: 'workspace:info',
  workspacePick: 'workspace:pick',
  workspaceAllow: 'workspace:allow',
  workspaceRemove: 'workspace:remove',
  workspaceList: 'workspace:list',
  workspaceOpen: 'workspace:open',
  // WO-009: skills
  skillList: 'skill:list',
  skillRead: 'skill:read',
  skillSave: 'skill:save',
  skillDelete: 'skill:delete',
  // WO-010: memory
  memoryState: 'memory:state',
  memoryAdd: 'memory:add',
  memoryUpdate: 'memory:update',
  memoryDelete: 'memory:delete',
  memorySessionDelete: 'memory:session-delete',
  memorySettings: 'memory:settings',
  memoryExport: 'memory:export',
  // WO-016: checkpoints
  checkpointList: 'checkpoint:list',
  checkpointPlan: 'checkpoint:plan',
  checkpointRestore: 'checkpoint:restore',
  // WO-020: model roles
  providerGetRoles: 'provider:get-roles',
  providerSetRoles: 'provider:set-roles',
  // WO-019: MCP
  mcpList: 'mcp:list',
  mcpAdd: 'mcp:add',
  mcpRemove: 'mcp:remove',
  mcpEnable: 'mcp:enable',
  mcpRestart: 'mcp:restart',
  mcpLog: 'mcp:log',
  // WO-013: safety
  safetyState: 'safety:state',
  safetySetMode: 'safety:set-mode',
  safetySetReview: 'safety:set-review',
  safetySetSteps: 'safety:set-steps',
  clipboardRead: 'clipboard:read',
  clipboardWrite: 'clipboard:write',
  safetyAudit: 'safety:audit',
  safetyAuditClear: 'safety:audit-clear',
  agentApproval: 'agent:approval',
  // WO-014: telemetry
  telemetrySummary: 'telemetry:summary',
  telemetrySettings: 'telemetry:settings',
  telemetrySetBudget: 'telemetry:set-budget',
  telemetrySetPrices: 'telemetry:set-prices',
  telemetrySetOtel: 'telemetry:set-otel',
  telemetryClear: 'telemetry:clear',
  updateState: 'update:state', // main -> renderer
  updateGet: 'update:get',
  updateAct: 'update:act',
  telemetryChanged: 'telemetry:changed', // main -> renderer
  // WO-012: tools
  linuxReady: 'linux:ready',
  linuxClear: 'linux:clear',
  linuxScreen: 'linux:screen',
  linuxLog: 'linux:log',
  linuxSetup: 'linux:setup',
  toolsState: 'tools:state',
  toolsUninstall: 'tools:uninstall',
  toolsUpdate: 'tools:update',
  toolsToken: 'tools:token',
  toolsOpenFolder: 'tools:open-folder',
  // WO-005: providers
  providerSaveKey: 'provider:save-key',
  providerListKeys: 'provider:list-keys',
  providerDeleteKey: 'provider:delete-key',
  providerModels: 'provider:models',
  providerGetDefaults: 'provider:get-defaults',
  providerSetDefault: 'provider:set-default',
  providerProbe: 'provider:probe',
  // WO-006: gateway
  providerReviveKey: 'provider:revive-key',
  providerGetChain: 'provider:get-chain',
  providerSetChain: 'provider:set-chain',
  providerSetBudget: 'provider:set-budget',
  providerMoveKey: 'provider:move-key',
  providerGetStrategy: 'provider:get-strategy',
  providerSetStrategy: 'provider:set-strategy',
  gatewayEvent: 'gateway:event' // main -> renderer
} as const
export type IpcChannel = (typeof IPC)[keyof typeof IPC]
