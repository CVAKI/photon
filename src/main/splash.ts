import { BrowserWindow, screen } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

export interface Splash {
  /**
   * Plays the opening: the logo turns and grows with the video inside it. When it starts to fly outward, and
   * once `ready` is done, `reveal` shows the app, so the app appears through the logo. Never throws.
   */
  play(ready: Promise<void>, reveal: () => void): Promise<void>
}

const NEEDED = ['index.html', 'splash.css', 'splash.js', 'logo-mask.png', 'splash.mp4']
/** Whatever goes wrong, the app is shown and the splash is closed by then. */
const GIVE_UP_MS = 25_000
const READY_WAIT_MS = 10_000

/** Opens the splash window, or returns null if its files are missing (the app then just opens). */
export function openSplash(dir: string): Splash | null {
  if (!NEEDED.every((f) => existsSync(join(dir, f)))) return null
  const d = screen.getPrimaryDisplay()
  const win = new BrowserWindow({
    ...d.bounds,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    hasShadow: false,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
  })
  win.setAlwaysOnTop(true, 'screen-saver')
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  const loaded = new Promise<void>((resolve, reject) => {
    win.webContents.once('did-finish-load', () => resolve())
    win.webContents.once('did-fail-load', () => reject(new Error('splash did not load')))
  })
  loaded.catch(() => undefined)
  void win.loadFile(join(dir, 'index.html'))

  const close = (): void => {
    if (!win.isDestroyed()) win.destroy()
  }
  return {
    async play(ready, reveal) {
      let revealed = false
      const showApp = (): void => {
        if (revealed) return
        revealed = true
        reveal()
      }
      const guard = setTimeout(() => {
        showApp()
        close()
      }, GIVE_UP_MS)
      try {
        await loaded
        win.show()
        await win.webContents.executeJavaScript('window.__phase1()')
        await Promise.race([ready, new Promise((r) => setTimeout(r, READY_WAIT_MS))])
        showApp()
        await win.webContents.executeJavaScript('window.__phase2()')
      } catch {
        // the splash is only decoration: a failure must never keep the app from opening
      } finally {
        clearTimeout(guard)
        showApp()
        close()
      }
    }
  }
}
