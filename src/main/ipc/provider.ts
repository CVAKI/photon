import type { Router } from '../gateway/router'
import type { ProviderId } from '@shared/providers'
import { app, ipcMain, safeStorage, type WebContents } from 'electron'
import { join } from 'node:path'
import { IPC } from '@shared/ipc-channels'
import {
  DeleteKeySchema,
  ModelsRequestSchema,
  ProbeSchema,
  MoveKeySchema,
  ReviveKeySchema,
  SetBudgetSchema,
  SetStrategySchema,
  SaveKeySchema,
  SetChainSchema,
  SetDefaultSchema,
  type GatewayNotice,
  type ProviderResult
} from '@shared/providers'
import { createAdapter } from '../gateway/adapters'
import { JsonFile, KeyStore, type Secrets } from '../gateway/key-store'
import { Gateway, type GatewayTelemetry } from '../gateway/gateway'
import { ProviderService } from '../gateway/provider-service'

/** Electron safeStorage = Windows DPAPI: keys can only be decrypted by this Windows user. */
const electronSecrets: Secrets = {
  available: () => safeStorage.isAsyncEncryptionAvailable(),
  encrypt: async (plain) => (await safeStorage.encryptStringAsync(plain)).toString('base64'),
  decrypt: async (enc) => (await safeStorage.decryptStringAsync(Buffer.from(enc, 'base64'))).result
}

export interface ProviderBundle {
  service: ProviderService
  gateway: Gateway
}

// E2E tests point Ollama at a fake local server. Ignored by the installed (packaged) app.
const adapterFor = (id: ProviderId): ReturnType<typeof createAdapter> => {
  const url = app.isPackaged ? undefined : process.env['PHOTON_E2E_OLLAMA_URL']
  return createAdapter(id, id === 'ollama' && url ? { baseUrl: url } : {})
}

/** The key store, the provider service and the gateway (key rotation + fallback) that sits on top. */
export function createProviderService(
  onEvent: (e: GatewayNotice) => void = () => undefined,
  telemetry?: GatewayTelemetry
): ProviderBundle {
  const store = new KeyStore(
    new JsonFile(join(app.getPath('userData'), 'providers.json')),
    electronSecrets
  )
  const holder: { service?: ProviderService } = {}
  const gateway = new Gateway({
    keysFor: (p) => holder.service!.keysFor(p),
    adapterFor,
    strategy: () => holder.service!.getStrategy(),
    onEvent,
    telemetry
  })
  const service = new ProviderService({
    store,
    adapterFor,
    stream: (chain, req) => gateway.stream(chain, req)
  })
  holder.service = service
  return { service, gateway }
}

const bad = (): ProviderResult => ({ ok: false, error: 'invalid arguments' })

export function registerProviderIpc(
  { service, gateway }: ProviderBundle,
  getWebContents: () => WebContents | null,
  router: Router
): void {
  const trusted = (s: WebContents): boolean => s === getWebContents()
  const denied = (): ProviderResult => ({ ok: false, error: 'untrusted sender' })

  ipcMain.handle(IPC.providerSaveKey, (e, raw) => {
    if (!trusted(e.sender)) return denied()
    const p = SaveKeySchema.safeParse(raw)
    return p.success ? service.saveKey(p.data) : bad()
  })
  ipcMain.handle(IPC.providerListKeys, (e) =>
    trusted(e.sender) ? service.listKeys(gateway.states()) : []
  )
  ipcMain.handle(IPC.providerReviveKey, (e, raw): ProviderResult => {
    if (!trusted(e.sender)) return denied()
    const p = ReviveKeySchema.safeParse(raw)
    if (!p.success) return bad()
    return gateway.revive(p.data.keyId)
      ? { ok: true }
      : { ok: false, error: 'That key is not in use yet, so there is nothing to revive.' }
  })
  ipcMain.handle(IPC.providerSetBudget, (e, raw) => {
    if (!trusted(e.sender)) return denied()
    const p = SetBudgetSchema.safeParse(raw)
    return p.success ? service.setBudget(p.data.keyId, p.data.budget) : bad()
  })
  ipcMain.handle(IPC.providerMoveKey, (e, raw) => {
    if (!trusted(e.sender)) return denied()
    const p = MoveKeySchema.safeParse(raw)
    return p.success ? service.moveKey(p.data.keyId, p.data.dir) : bad()
  })
  ipcMain.handle(IPC.providerGetStrategy, (e) =>
    trusted(e.sender) ? service.getStrategy() : 'failover'
  )
  ipcMain.handle(IPC.providerSetStrategy, async (e, raw): Promise<ProviderResult> => {
    if (!trusted(e.sender)) return denied()
    const p = SetStrategySchema.safeParse(raw)
    if (!p.success) return bad()
    await service.setStrategy(p.data.strategy)
    return { ok: true }
  })
  ipcMain.handle(IPC.providerGetChain, (e) => (trusted(e.sender) ? service.getChain() : []))
  ipcMain.handle(IPC.providerSetChain, async (e, raw): Promise<ProviderResult> => {
    if (!trusted(e.sender)) return denied()
    const p = SetChainSchema.safeParse(raw)
    if (!p.success) return bad()
    await service.setChain(p.data.chain)
    return { ok: true }
  })
  ipcMain.handle(IPC.providerGetRoles, (e) => (trusted(e.sender) ? router.get() : undefined))
  ipcMain.handle(IPC.providerSetRoles, (e, raw) => {
    if (!trusted(e.sender)) throw new Error('untrusted sender')
    return router.set(raw)
  })
  ipcMain.handle(IPC.providerDeleteKey, (e, raw) => {
    if (!trusted(e.sender)) return denied()
    const p = DeleteKeySchema.safeParse(raw)
    return p.success ? service.deleteKey(p.data.keyId) : bad()
  })
  ipcMain.handle(IPC.providerModels, (e, raw) => {
    if (!trusted(e.sender)) return denied()
    const p = ModelsRequestSchema.safeParse(raw)
    return p.success ? service.models(p.data.provider, p.data.refresh) : bad()
  })
  ipcMain.handle(IPC.providerProbe, (e, raw) => {
    if (!trusted(e.sender)) return denied()
    const p = ProbeSchema.safeParse(raw)
    return p.success ? service.probe(p.data.provider, p.data.model) : bad()
  })
  ipcMain.handle(IPC.providerGetDefaults, (e) => (trusted(e.sender) ? service.getDefaults() : {}))
  ipcMain.handle(IPC.providerSetDefault, async (e, raw): Promise<ProviderResult> => {
    if (!trusted(e.sender)) return denied()
    const p = SetDefaultSchema.safeParse(raw)
    if (!p.success) return bad()
    await service.setDefault(p.data.provider, p.data.model)
    return { ok: true }
  })
}
