import { describe, expect, it, vi } from 'vitest'
import { startAutoUpdate, type UpdaterLike } from '../../src/main/updater'

function setup() {
  const handlers: Record<string, (x: never) => void> = {}
  const updater = {
    autoDownload: true,
    autoInstallOnAppQuit: true,
    on: (e: string, cb: (x: never) => void) => (handlers[e] = cb),
    checkForUpdates: vi.fn(() => Promise.reject(new Error('offline'))),
    downloadUpdate: vi.fn(() => Promise.resolve()),
    quitAndInstall: vi.fn()
  }
  const ui = { publish: vi.fn(), log: vi.fn() }
  const control = startAutoUpdate(updater as unknown as UpdaterLike, ui)
  const fire = (e: string, x: object) => handlers[e]!(x as never)
  return { updater, ui, control, fire }
}

describe('auto-update', () => {
  it('never acts on its own, and a failed check stays silent', async () => {
    const { updater, ui } = setup()
    await new Promise((ok) => setTimeout(ok, 0))
    expect(updater.autoDownload).toBe(false)
    expect(updater.autoInstallOnAppQuit).toBe(false)
    expect(ui.log).toHaveBeenCalledWith('update: offline')
    expect(ui.publish).not.toHaveBeenCalled()
  })

  it('downloads and installs only when asked, in that order', () => {
    const { updater, control, fire } = setup()
    fire('update-available', { version: '0.1.2' })
    control.act('install')
    expect(updater.quitAndInstall).not.toHaveBeenCalled()
    control.act('download')
    fire('download-progress', { percent: 41.6 })
    expect(control.state()).toEqual({ phase: 'downloading', version: '0.1.2', percent: 42 })
    fire('update-downloaded', { version: '0.1.2' })
    control.act('install')
    expect(updater.downloadUpdate).toHaveBeenCalledOnce()
    expect(updater.quitAndInstall).toHaveBeenCalledOnce()
  })

  it('shows a failed download, and Later hides the card', () => {
    const { control, fire } = setup()
    fire('update-available', { version: '0.1.2' })
    control.act('download')
    fire('error', new Error('reset'))
    expect(control.state()?.phase).toBe('failed')
    control.act('later')
    expect(control.state()).toBeNull()
  })
})
