/** Auto-update from GitHub Releases. Nothing is downloaded or installed without the user saying yes. */
import type { UpdateAction, UpdateState } from '../shared/update'

/** The parts of electron-updater's autoUpdater that are used here. */
export interface UpdaterLike {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  on(
    event: 'update-available' | 'update-downloaded',
    cb: (info: { version: string }) => void
  ): unknown
  on(event: 'download-progress', cb: (p: { percent: number }) => void): unknown
  on(event: 'update-not-available', cb: () => void): unknown
  on(event: 'error', cb: (e: Error) => void): unknown
  checkForUpdates(): Promise<unknown>
  downloadUpdate(): Promise<unknown>
  quitAndInstall(): void
}

export interface UpdateUi {
  /** Shows the state in the window; null hides the card. */
  publish(state: UpdateState | null): void
  log(line: string): void
}

export interface UpdateControl {
  state(): UpdateState | null
  act(action: UpdateAction): void
}

export function startAutoUpdate(updater: UpdaterLike, ui: UpdateUi): UpdateControl {
  updater.autoDownload = false
  updater.autoInstallOnAppQuit = false
  let state: UpdateState | null = null
  const set = (next: UpdateState | null): void => {
    state = next
    ui.publish(next)
  }
  const failed = (e: unknown): void => {
    ui.log(`update: ${e instanceof Error ? e.message : String(e)}`)
    // a failed check stays silent; a failed download is something the user asked for, so say so
    if (state?.phase === 'downloading') set({ ...state, phase: 'failed' })
  }
  updater.on('error', failed)
  updater.on('update-not-available', () => ui.log('update: no newer version'))
  updater.on('update-available', ({ version }) => {
    ui.log(`update: version ${version} is available`)
    set({ phase: 'available', version })
  })
  updater.on('download-progress', ({ percent }) => {
    if (state?.phase === 'downloading') set({ ...state, percent: Math.round(percent) })
  })
  updater.on('update-downloaded', ({ version }) => set({ phase: 'ready', version }))
  ui.log('update: checking')
  void updater.checkForUpdates().catch(failed)

  return {
    state: () => state,
    act(action) {
      if (!state) return
      if (action === 'later') {
        // a running download goes on; the card comes back when it is ready
        set(null)
      } else if (
        action === 'download' &&
        (state.phase === 'available' || state.phase === 'failed')
      ) {
        set({ phase: 'downloading', version: state.version, percent: 0 })
        void updater.downloadUpdate().catch(failed)
      } else if (action === 'install' && state.phase === 'ready') {
        updater.quitAndInstall()
      }
    }
  }
}
