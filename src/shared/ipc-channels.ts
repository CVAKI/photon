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
  termData: 'term:data', // main -> renderer
  termExit: 'term:exit', // main -> renderer
  // WO-004: agent terminal tools
  agentTool: 'agent:tool',
  // WO-007: agent runtime
  agentRun: 'agent:run',
  agentStop: 'agent:stop',
  agentReset: 'agent:reset',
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
