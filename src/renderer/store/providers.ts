import { create } from 'zustand'
import {
  PROVIDER_LABELS,
  type ChainStep,
  type GatewayNotice,
  type KeyInfo,
  type ModelsReply,
  type ProviderId,
  type Strategy
} from '@shared/providers'

interface ProvState {
  selected: ProviderId
  keys: KeyInfo[]
  models: Partial<Record<ProviderId, ModelsReply>>
  defaults: Partial<Record<ProviderId, string>>
  loading: Partial<Record<ProviderId, boolean>>
  /** Last problem loading a provider's models (shown under its model list). */
  error: Partial<Record<ProviderId, string>>
  chain: ChainStep[]
  strategy: Strategy
  setStrategy: (s: Strategy) => Promise<void>
  setBudget: (keyId: string, budget: number | null) => Promise<void>
  moveKey: (keyId: string, dir: 'up' | 'down') => Promise<void>
  /** Short message about a key / provider switch; clears itself. */
  toast: string | null
  ready: boolean
  refreshKeys: () => Promise<void>
  reviveKey: (keyId: string) => Promise<void>
  setChain: (chain: ChainStep[]) => Promise<void>
  dismissToast: () => void
  init: () => Promise<void>
  select: (p: ProviderId) => void
  saveKey: (
    p: Exclude<ProviderId, 'ollama'>,
    label: string,
    key: string
  ) => Promise<{ ok: true; count: number } | { ok: false; error: string }>
  deleteKey: (keyId: string) => Promise<void>
  loadModels: (p: ProviderId, refresh?: boolean) => Promise<void>
  setDefault: (p: ProviderId, model: string) => Promise<void>
}

const api = (): NonNullable<typeof window.photon>['provider'] | undefined => window.photon?.provider

const REASONS: Record<string, string> = {
  auth: 'was rejected',
  credit: 'is out of credit',
  rate: 'is rate limited',
  server: 'had a server error',
  network: 'could not connect',
  no_keys: 'has no key',
  client: 'failed'
}

function noticeText(n: GatewayNotice): string | null {
  switch (n.type) {
    case 'key_switched':
      return `${PROVIDER_LABELS[n.provider]} ${n.from} ${REASONS[n.reason] ?? 'failed'}. Switched to ${n.to}.`
    case 'provider_switched':
      return `${PROVIDER_LABELS[n.from]} ${REASONS[n.reason] ?? 'failed'}. Using ${PROVIDER_LABELS[n.to]} instead.`
    case 'budget_warning':
      return n.message
    default:
      return null
  }
}

export const useProviders = create<ProvState>((set, get) => ({
  selected: 'anthropic',
  keys: [],
  models: {},
  defaults: {},
  loading: {},
  error: {},
  chain: [],
  strategy: 'failover',
  toast: null,

  setStrategy: async (strategy) => {
    set({ strategy })
    await api()?.setStrategy(strategy)
  },

  setBudget: async (keyId, budget) => {
    await api()?.setBudget(keyId, budget)
    await get().refreshKeys()
  },

  moveKey: async (keyId, dir) => {
    await api()?.moveKey(keyId, dir)
    await get().refreshKeys()
  },
  ready: false,

  refreshKeys: async () => {
    const p = api()
    if (p) set({ keys: await p.listKeys() })
  },

  reviveKey: async (keyId) => {
    const p = api()
    if (!p) return
    await p.reviveKey(keyId)
    await get().refreshKeys()
  },

  setChain: async (chain) => {
    set({ chain })
    await api()?.setChain(chain)
  },

  dismissToast: () => set({ toast: null }),

  init: async () => {
    const p = api()
    if (!p || get().ready) return
    const [keys, defaults, chain, strategy] = await Promise.all([
      p.listKeys(),
      p.getDefaults(),
      p.getChain(),
      p.getStrategy()
    ])
    set({ keys, defaults, chain, strategy, ready: true })
    p.onEvent((n) => {
      void get().refreshKeys()
      const msg = noticeText(n)
      if (!msg) return
      set({ toast: msg })
      setTimeout(() => {
        if (get().toast === msg) set({ toast: null })
      }, 7000)
    })
    // cached lists only: this never calls a provider unless the cache is empty
    for (const id of new Set(keys.map((k) => k.provider))) void get().loadModels(id)
  },

  select: (selected) => {
    set({ selected })
    if (selected === 'ollama' && !get().models.ollama && !get().loading.ollama)
      void get().loadModels('ollama')
  },

  saveKey: async (provider, label, key) => {
    const p = api()
    if (!p) return { ok: false, error: 'Open Phot(γ)n as the desktop app to save keys.' }
    const r = await p.saveKey({ provider, label, key })
    if (!r.ok) return { ok: false, error: r.error }
    const [keys, models] = await Promise.all([p.listKeys(), p.models(provider)])
    set((s) => ({
      keys,
      error: { ...s.error, [provider]: undefined },
      models: models.ok ? { ...s.models, [provider]: models } : s.models
    }))
    return { ok: true, count: r.models.length }
  },

  deleteKey: async (keyId) => {
    const p = api()
    if (!p) return
    const gone = get().keys.find((k) => k.keyId === keyId)
    await p.deleteKey(keyId)
    const keys = await p.listKeys()
    set((s) => {
      const left = keys.some((k) => k.provider === gone?.provider)
      const models = { ...s.models }
      const defaults = { ...s.defaults }
      if (gone && !left) {
        delete models[gone.provider]
        delete defaults[gone.provider]
      }
      return { keys, models, defaults }
    })
  },

  loadModels: async (provider, refresh = false) => {
    const p = api()
    if (!p) return
    set((s) => ({ loading: { ...s.loading, [provider]: true } }))
    const r = await p.models(provider, refresh)
    set((s) => ({
      loading: { ...s.loading, [provider]: false },
      models: r.ok ? { ...s.models, [provider]: r } : s.models,
      error: { ...s.error, [provider]: r.ok ? undefined : r.error }
    }))
  },

  setDefault: async (provider, model) => {
    set((s) => ({ defaults: { ...s.defaults, [provider]: model } }))
    await api()?.setDefault(provider, model)
  }
}))
