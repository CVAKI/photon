import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type NavId = 'chat' | 'skills' | 'memory' | 'providers' | 'tools' | 'dashboard' | 'settings'

export const NAV_ITEMS: { id: NavId; label: string }[] = [
  { id: 'chat', label: 'Chat' },
  { id: 'skills', label: 'Skills' },
  { id: 'memory', label: 'Memory' },
  { id: 'providers', label: 'Providers' },
  { id: 'tools', label: 'Tools' },
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'settings', label: 'Settings' }
]

export type Theme = 'dark' | 'light'

export type PaneLayout = Record<string, number>

interface UiState {
  nav: NavId
  theme: Theme
  layout: PaneLayout | undefined
  setNav: (nav: NavId) => void
  toggleTheme: () => void
  setLayout: (layout: PaneLayout) => void
}

export const useUi = create<UiState>()(
  persist(
    (set) => ({
      nav: 'chat',
      theme: 'dark',
      layout: undefined,
      setNav: (nav) => set({ nav }),
      toggleTheme: () => set((s) => ({ theme: s.theme === 'dark' ? 'light' : 'dark' })),
      setLayout: (layout) => set({ layout })
    }),
    { name: 'photon-ui' }
  )
)
