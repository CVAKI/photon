import { create } from 'zustand'
import type { WorkspaceInfo } from '@shared/workspace'

interface WorkspaceState {
  info: WorkspaceInfo | null
  error: string
  load: () => Promise<void>
  pick: () => Promise<void>
  allow: () => Promise<void>
  remove: (folder: string) => Promise<void>
}

export const useWorkspace = create<WorkspaceState>()((set) => ({
  info: null,
  error: '',
  load: async () => set({ info: await window.photon!.workspace.info() }),
  pick: async () => {
    const r = await window.photon!.workspace.pick()
    set({ info: r.info, error: r.error ?? '' })
  },
  allow: async () => {
    const r = await window.photon!.workspace.allow()
    set({ info: r.info, error: r.error ?? '' })
  },
  remove: async (folder) => set({ info: await window.photon!.workspace.remove(folder) })
}))
