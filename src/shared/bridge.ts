import type { WorkMode } from './work-mode'
import type { RestoredEntry } from './internal-messages'
import type { UpdateAction, UpdateState } from './update'
import type { TermCreateOpts, TermCreateResult } from './terminal'
import type { AdoptedTerminal, AgentToolCall, ToolOutcome } from './agent-tools'
import type { AgentEvent } from './agent-events'
import type { DirEntry, WorkspaceInfo } from './workspace'
import type { SkillInfo, SkillResult } from './skills'
import type { ToolsResult, ToolsState } from './tools'
import type { Roles } from './roles'
import type { McpServerInput, McpServerState } from './mcp'
import type { ApprovalMode, AuditDecision, AuditEntry, Decision, SafetyState } from './safety'
import type { CheckpointList, RestorePlan } from './checkpoint'
import type { MemoryKind, MemorySettings, MemoryState } from './memory'
import type {
  BudgetConfig,
  OtelConfig,
  RangeId,
  TelemetryResult,
  TelemetrySettings,
  UsageSummary
} from './telemetry'
import type {
  ChainStep,
  GatewayNotice,
  KeyInfo,
  ModelsReply,
  ModelInfo,
  ProbeReply,
  ProviderId,
  ProviderResult,
  SaveKeyInput,
  Strategy
} from './providers'

// Shape of window.photon. Each work order adds a namespace.
export interface PhotonApi {
  update: {
    get(): Promise<UpdateState | null>
    act(action: UpdateAction): void
    onState(cb: (state: UpdateState | null) => void): () => void
  }
  readonly version: string
  /** Frameless-window controls (custom title bar). */
  win: {
    minimize(): void
    /** Returns true when the window is maximized afterwards. */
    toggleMaximize(): Promise<boolean>
    close(): void
    isMaximized(): Promise<boolean>
    /** Subscribe to maximize/restore changes. Returns an unsubscribe function. */
    onState(cb: (maximized: boolean) => void): () => void
  }
  /** Real PTY sessions (PowerShell / cmd). */
  term: {
    create(opts: TermCreateOpts): Promise<TermCreateResult>
    write(id: string, data: string): void
    resize(id: string, cols: number, rows: number): void
    kill(id: string): Promise<void>
    /** Tells the shell side the view was cleared, so both agree where the cursor is. */
    clear(id: string): void
    onData(cb: (id: string, data: string) => void): () => void
    onExit(cb: (id: string, code: number) => void): () => void
    /** A terminal opened by the app itself (background job): show it as a tab. */
    onAdopt(cb: (t: AdoptedTerminal) => void): () => void
  }
  /** Agent terminal tools (run_command, read_terminal, send_keys, jobs). WO-007 calls these from the agent loop. */
  web: {
    onState(cb: (s: { open: boolean; url: string; handoff: string }) => void): () => void
    bounds(b: { x: number; y: number; width: number; height: number }): void
    stop(): void
    reload(): void
    inspect(kind: string, arg: string): Promise<string>
    handoff(done: boolean): void
  }
  agent: {
    tool(call: AgentToolCall): Promise<ToolOutcome>
    /** Starts an agent turn. Progress arrives through onEvent; resolves as soon as the turn has started. */
    run(text: string, mode?: WorkMode): Promise<{ ok: boolean; error?: string }>
    /** Stop button: halts the model call and sends Ctrl+C to the running command. */
    stop(): void
    /** New conversation (forgets the history). */
    reset(): void
    /** The last chat's messages after a restart (the agent continues it), or null. */
    restore(): Promise<RestoredEntry[] | null>
    onEvent(cb: (e: AgentEvent) => void): () => void
  }
  /** The agent's working folder. Folders are only ever chosen through the system dialog. */
  workspace: {
    info(): Promise<WorkspaceInfo>
    pick(): Promise<{ info: WorkspaceInfo; error?: string }>
    allow(): Promise<{ info: WorkspaceInfo; error?: string }>
    remove(folder: string): Promise<WorkspaceInfo>
    /** One folder of the file tree; path is relative to the workspace. */
    list(path: string): Promise<DirEntry[]>
    open(app: 'explorer' | 'vscode'): Promise<void>
  }
  /** Skills: .md instructions the agent loads on demand. */
  skills: {
    list(): Promise<SkillInfo[]>
    read(id: string): Promise<string>
    /** id null creates a new global skill. */
    save(id: string | null, content: string): Promise<SkillResult>
    remove(id: string): Promise<SkillResult>
  }
  /** Approval modes, the approval cards and the audit log (WO-013). */
  checkpoints: {
    list(): Promise<CheckpointList>
    plan(id: string): Promise<RestorePlan>
    restore(id: string): Promise<RestorePlan>
  }
  clipboard: {
    read(): Promise<string>
    write(text: string): Promise<void>
  }
  mcp: {
    list(): Promise<McpServerState[]>
    add(server: McpServerInput): Promise<McpServerState[]>
    remove(name: string): Promise<McpServerState[]>
    enable(name: string, on: boolean): Promise<McpServerState[]>
    restart(name: string): Promise<McpServerState[]>
    log(name: string): Promise<string>
  }
  safety: {
    setSteps(n: number): Promise<SafetyState>
    state: () => Promise<SafetyState>
    setMode: (mode: ApprovalMode) => Promise<SafetyState>
    /** Answers an approval card. */
    decide: (id: string, decision: Decision, accepted?: number[]) => Promise<boolean>
    setReview: (on: boolean) => Promise<SafetyState>
    audit: (query?: {
      limit?: number
      decision?: AuditDecision
      text?: string
    }) => Promise<AuditEntry[]>
    clearAudit: () => Promise<void>
  }
  /** Photon's own Linux shell (WO-028). */
  linux: {
    ready(): Promise<boolean>
    log(): Promise<string>
    screen(): Promise<{ running: boolean; text: string }>
    clear(): Promise<void>
    setup(): Promise<{ ok: boolean; message: string }>
  }
  /** Tools the agent installed (WO-012). */
  tools: {
    state(): Promise<ToolsState>
    uninstall(id: string): Promise<ToolsResult>
    update(id: string): Promise<ToolsResult>
    /** null removes the token. */
    setGithubToken(token: string | null): Promise<ToolsResult>
    openFolder(): Promise<void>
  }
  /** Long-term memory. */
  memory: {
    removeSession(id: string): Promise<void>
    state(query: string): Promise<MemoryState>
    add(kind: MemoryKind, content: string): Promise<boolean>
    update(id: number, content: string): Promise<void>
    remove(id: number): Promise<void>
    setSettings(settings: MemorySettings): Promise<void>
    /** Asks where to save, then writes the file. */
    export(format: 'json' | 'md'): Promise<void>
  }
  /** AI providers: keys (stored encrypted by main) and model discovery. */
  /** Usage, estimated cost, budgets and the price table (WO-014). */
  telemetry: {
    summary(range: RangeId): Promise<UsageSummary>
    settings(): Promise<TelemetrySettings>
    setBudget(budget: BudgetConfig): Promise<TelemetryResult>
    /** Price table as JSON text; null = back to the built-in table. */
    setPrices(json: string | null): Promise<TelemetryResult>
    setOtel(config: OtelConfig): Promise<TelemetryResult>
    clear(): Promise<void>
    /** Something was recorded: refresh. Fires at most a few times a second. Returns an unsubscribe function. */
    onChange(cb: () => void): () => void
  }
  provider: {
    roles(): Promise<Roles>
    setRoles(roles: Roles): Promise<Roles>
    /** Checks the key with the provider first; it is only stored when the provider accepts it. */
    saveKey(input: SaveKeyInput): Promise<ProviderResult<{ keyId: string; models: ModelInfo[] }>>
    listKeys(): Promise<KeyInfo[]>
    deleteKey(keyId: string): Promise<ProviderResult>
    models(provider: ProviderId, refresh?: boolean): Promise<ProviderResult<ModelsReply>>
    getDefaults(): Promise<Partial<Record<ProviderId, string>>>
    setDefault(provider: ProviderId, model: string): Promise<ProviderResult>
    /** Live check: the model must call a fake tool and use its result (a full tool-call round trip). */
    probe(provider: ProviderId, model: string): Promise<ProviderResult<ProbeReply>>
    /** Puts a dead / exhausted / cooling key back in play (WO-006). */
    reviveKey(keyId: string): Promise<ProviderResult>
    /** Optional token budget for a key (null = none). */
    setBudget(keyId: string, budget: number | null): Promise<ProviderResult>
    /** Priority among a provider's keys (the failover order). */
    moveKey(keyId: string, dir: 'up' | 'down'): Promise<ProviderResult>
    getStrategy(): Promise<Strategy>
    setStrategy(strategy: Strategy): Promise<ProviderResult>
    /** Fallback chain: who answers when the first choice cannot. */
    getChain(): Promise<ChainStep[]>
    setChain(chain: ChainStep[]): Promise<ProviderResult>
    /** Key switches, provider switches and budget warnings from the gateway. Returns an unsubscribe function. */
    onEvent(cb: (n: GatewayNotice) => void): () => void
  }
}
