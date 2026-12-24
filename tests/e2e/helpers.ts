import { _electron, expect, type ElectronApplication, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

/**
 * A stand-in for Ollama, so the tests need no key, no internet and give the same answer every time.
 * A message containing CMD<...> makes the "model" ask to run that command.
 */
export class FakeModel {
  url = ''
  /** Requests to /ping: proves whether a command really ran. */
  pings = 0
  private server: Server = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      if (req.url === '/ping') {
        this.pings++
        return res.end('pong')
      }
      if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'fake' }] }))
      if (req.url === '/api/show') return res.end(JSON.stringify({ capabilities: ['tools'] }))
      if (req.url !== '/api/chat') return res.writeHead(404).end()
      const { messages, tools } = JSON.parse(body) as {
        messages: { role: string; content: string }[]
        tools?: unknown[]
      }
      const last = messages[messages.length - 1]
      const command =
        tools && last?.role === 'user' ? /CMD<(.+?)>/.exec(last.content)?.[1] : undefined
      const linux =
        tools && last?.role === 'user' ? /LINUX<(.+?)>/.exec(last.content)?.[1] : undefined
      const write =
        tools && last?.role === 'user' ? /WRITE<(.+?)>/.exec(last.content)?.[1] : undefined
      const call = (name: string, cmd: string): object => ({
        content: '',
        tool_calls: [{ function: { name, arguments: { command: cmd } } }]
      })
      const message = write
        ? {
            content: '',
            tool_calls: [
              { function: { name: 'write_file', arguments: { path: write, content: 'x' } } }
            ]
          }
        : linux
          ? call('run_linux', linux)
          : command
            ? {
                content: '',
                tool_calls: [{ function: { name: 'run_command', arguments: { command } } }]
              }
            : { content: tools ? 'Fake reply.' : '{}' }
      res.end(JSON.stringify({ message, done: true }) + '\n')
    })
  })

  async start(): Promise<void> {
    await new Promise<void>((ok) => this.server.listen(0, '127.0.0.1', ok))
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`
  }

  stop(): void {
    this.server.closeAllConnections()
    this.server.close()
  }
}

/** A throwaway data folder and workspace: the tests never touch your real chats or keys. */
export class Sandbox {
  data = mkdtempSync(join(tmpdir(), 'photon-e2e-data-'))
  workspace = mkdtempSync(join(tmpdir(), 'photon-e2e-ws-'))
  model = new FakeModel()
  private apps: ElectronApplication[] = []

  async start(mode?: 'ask-all' | 'ask-risky' | 'auto', withModel = true): Promise<void> {
    await this.model.start()
    if (withModel)
      writeFileSync(
        join(this.data, 'providers.json'),
        JSON.stringify({ defaults: { ollama: 'fake' }, active: 'ollama' })
      )
    if (mode) writeFileSync(join(this.data, 'safety.json'), JSON.stringify({ mode }))
  }

  args(): string[] {
    const linux = process.platform === 'linux' ? ['--no-sandbox'] : []
    return [...linux, resolve('.'), `--user-data-dir=${this.data}`]
  }

  env(): Record<string, string> {
    const env = { ...process.env } as Record<string, string>
    delete env['ELECTRON_RENDERER_URL']
    return {
      ...env,
      PHOTON_NO_SPLASH: '1',
      // never touch the real WSL of the PC that runs the tests
      PHOTON_E2E_NO_LINUX: '1',
      PHOTON_WORKSPACE: this.workspace,
      PHOTON_E2E_OLLAMA_URL: this.model.url
    }
  }

  async open(): Promise<{ app: ElectronApplication; page: Page }> {
    const app = await _electron.launch({ args: this.args(), env: this.env() })
    this.apps.push(app)
    return { app, page: await app.firstWindow() }
  }

  /** Kills the app the hard way, helper processes included (like Stop-Process -Name Photon -Force). */
  async crash(app: ElectronApplication): Promise<void> {
    const child = app.process()
    const exited = new Promise((ok) => child.once('exit', ok))
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'])
    else child.kill('SIGKILL')
    await exited
  }

  /** After a crash, Windows can hold the one-window lock for a moment: try for up to 15 seconds. */
  async reopen(): Promise<{ app: ElectronApplication; page: Page }> {
    const until = Date.now() + 15_000
    for (;;) {
      try {
        return await this.open()
      } catch (e) {
        if (Date.now() > until) throw e
        await new Promise((ok) => setTimeout(ok, 500))
      }
    }
  }

  async close(): Promise<void> {
    for (const app of this.apps) await app.close().catch(() => undefined)
    this.model.stop()
    for (const dir of [this.data, this.workspace]) {
      // Windows can hold a file for a moment after the app exits
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
      } catch {
        /* a leftover temp folder is harmless */
      }
    }
  }
}

/** The app with a model ready: skips the welcome screen. */
export async function ready(page: Page): Promise<void> {
  const skip = page.getByRole('button', { name: 'Skip' })
  const box = page.getByPlaceholder(/^Message /)
  await expect(box).toBeVisible()
  // the dialog can show up a moment after the message box, so wait for it rather than look once
  const shown = await skip.waitFor({ timeout: 8000 }).then(
    () => true,
    () => false
  )
  if (shown) await skip.click()
  // the welcome dialog can still be fading out and intercept the next click
  await expect(page.locator('.onb-backdrop')).toBeHidden()
}

export async function send(page: Page, text: string): Promise<void> {
  const box = page.getByPlaceholder(/^Message /)
  await box.fill(text)
  await box.press('Enter')
}
