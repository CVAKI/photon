import { create } from 'zustand'
import type { ApprovalMode, AuditDecision, AuditEntry } from '@shared/safety'

interface SafetyStore {
  mode: ApprovalMode
  entries: AuditEntry[]
  filter: AuditDecision | ''
  text: string
  load: () => Promise<void>
  setMode: (m: ApprovalMode) => Promise<void>
  setFilter: (f: AuditDecision | '') => void
  setText: (t: string) => void
  refreshAudit: () => Promise<void>
  clearAudit: () => Promise<void>
}

export const useSafety = create<SafetyStore>((set, get) => ({
  mode: 'ask-risky',
  entries: [],
  filter: '',
  text: '',
  load: async () => {
    const api = window.photon?.safety
    if (!api) return
    set({ mode: (await api.state()).mode })
    await get().refreshAudit()
  },
  setMode: async (m) => {
    const api = window.photon?.safety
    if (!api) return
    set({ mode: (await api.setMode(m)).mode })
    await get().refreshAudit()
  },
  setFilter: (filter) => {
    set({ filter })
    void get().refreshAudit()
  },
  setText: (text) => {
    set({ text })
    void get().refreshAudit()
  },
  refreshAudit: async () => {
    const api = window.photon?.safety
    if (!api) return
    const { filter, text } = get()
    set({
      entries: await api.audit({
        limit: 200,
        ...(filter ? { decision: filter } : {}),
        ...(text ? { text } : {})
      })
    })
  },
  clearAudit: async () => {
    await window.photon?.safety.clearAudit()
    await get().refreshAudit()
  }
}))
