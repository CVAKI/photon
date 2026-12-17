import { create } from 'zustand'
import type { AdoptedTerminal } from '@shared/agent-tools'

export interface TermTab {
  id: string
  title: string
  agent: boolean
  /** Set for background-job tabs (the job id, e.g. job-1). */
  job?: string
  exited: boolean
  /** Set when the process has ended. */
  exitCode?: number
}

interface TermState {
  tabs: TermTab[]
  activeId: string | null
  booted: boolean
  error: string | null
  boot: () => Promise<void>
  addTab: (opts?: { agent?: boolean }) => Promise<void>
  closeTab: (id: string) => void
  adoptTab: (t: AdoptedTerminal) => void
  setActive: (id: string) => void
  markExited: (id: string, code?: number) => void
}

let shellCount = 0
let adoptSubscribed = false

export const useTerminals = create<TermState>((set, get) => ({
  tabs: [],
  activeId: null,
  booted: false,
  error: null,

  // Opens the agent shell once (guarded against React StrictMode double mounts).
  boot: async () => {
    if (get().booted) return
    set({ booted: true })
    if (!adoptSubscribed) {
      adoptSubscribed = true
      window.photon?.term.onAdopt((t) => get().adoptTab(t))
    }
    // Only the agent shell: the AI is the one who uses the terminal (no user PowerShell tab).
    await get().addTab({ agent: true })
  },

  addTab: async (opts) => {
    const term = window.photon?.term
    if (!term) {
      set({ error: 'The real terminal only works inside the Phot(γ)n desktop app.' })
      return
    }
    const agent = !!opts?.agent
    const r = await term.create({ agent })
    if (!r.ok) {
      set({ error: r.error })
      return
    }
    const title = agent ? 'Agent' : `${r.shell === 'cmd' ? 'cmd' : 'PowerShell'} ${++shellCount}`
    set((s) => ({
      error: null,
      tabs: [...s.tabs, { id: r.id, title, agent, exited: false }],
      activeId: agent ? (s.activeId ?? r.id) : r.id
    }))
  },

  closeTab: (id) => {
    void window.photon?.term.kill(id)
    set((s) => {
      const tabs = s.tabs.filter((t) => t.id !== id)
      const activeId = s.activeId === id ? (tabs[tabs.length - 1]?.id ?? null) : s.activeId
      return { tabs, activeId }
    })
  },

  // A terminal opened by main (background job). Added as a tab without stealing focus.
  adoptTab: (t) =>
    set((s) =>
      s.tabs.some((x) => x.id === t.id)
        ? s
        : {
            tabs: [
              ...s.tabs,
              { id: t.id, title: t.title, agent: true, job: t.jobId, exited: false }
            ]
          }
    ),

  setActive: (id) => set({ activeId: id }),

  markExited: (id, code) =>
    set((s) => ({
      tabs: s.tabs.map((t) => (t.id === id ? { ...t, exited: true, exitCode: code } : t))
    }))
}))
