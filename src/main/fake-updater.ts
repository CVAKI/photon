import { EventEmitter } from 'node:events'
import type { UpdaterLike } from './updater'

/** A pretend update, to look at and test the update card without publishing a release (dev only). */
export function fakeUpdater(): UpdaterLike {
  const bus = new EventEmitter()
  const version = '9.9.9'
  return Object.assign(bus, {
    autoDownload: false,
    autoInstallOnAppQuit: false,
    checkForUpdates: async () =>
      void setTimeout(() => bus.emit('update-available', { version }), 800),
    downloadUpdate: async () => {
      let percent = 0
      const timer = setInterval(() => {
        percent += 10
        bus.emit('download-progress', { percent })
        if (percent < 100) return
        clearInterval(timer)
        bus.emit('update-downloaded', { version })
      }, 250)
    },
    quitAndInstall: () => bus.removeAllListeners()
  })
}
