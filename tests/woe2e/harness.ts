import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import type { AgentEvent } from '../../src/shared/agent-events'
import type { WorkMode } from '../../src/shared/work-mode'
import { ready } from '../e2e/helpers'

/** Your real Photon data folder. It is only read: keys are copied into a throwaway folder. */
function realProfile(): string {
  const set = process.env['WOE2E_PROFILE']
  if (set) return set
  const base = process.env['APPDATA'] ?? ''
  const hit = (base ? readdirSync(base) : [])
    .filter((n) => /^phot/i.test(n))
    .map((n) => join(base, n))
    .find((d) => existsSync(join(d, 'providers.json')))
  if (!hit) throw new Error('No Photon profile found. Set WOE2E_PROFILE to the folder holding providers.json.')
  return hit
}

const LIMIT = /rate.?limit|429|quota|daily limit|insufficient|credit|\b402\b/i

export class Real {
  data = mkdtempSync(join(tmpdir(), 'woe2e-data-'))
  ws = mkdtempSync(join(tmpdir(), 'woe2e-ws-'))
  app!: ElectronApplication
  page!: Page

  async start(): Promise<void> {
    const from = realProfile()
    // "Local State" holds the Windows-protected key that unlocks your saved API keys
    for (const f of ['Local State', 'providers.json', 'roles.json'])
      if (existsSync(join(from, f))) copyFileSync(join(from, f), join(this.data, f))
    writeFileSync(join(this.data, 'safety.json'), JSON.stringify({ mode: 'ask-risky' }))
    const env = { ...process.env, PHOTON_NO_SPLASH: '1', PHOTON_E2E_NO_LINUX: '1', PHOTON_WORKSPACE: this.ws } as Record<string, string>
    delete env['ELECTRON_RENDERER_URL']
    delete env['PHOTON_E2E_OLLAMA_URL']
    this.app = await _electron.launch({ args: [resolve('.'), `--user-data-dir=${this.data}`], env })
    this.page = await this.app.firstWindow()
    await ready(this.page)
  }

  async close(): Promise<void> {
    await this.app?.close().catch(() => undefined)
    for (const d of [this.data, this.ws])
      try {
        rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
      } catch {
        /* a leftover temp folder is harmless */
      }
  }

  write(file: string, text: string): void {
    mkdirSync(dirname(join(this.ws, file)), { recursive: true })
    writeFileSync(join(this.ws, file), text)
  }
  read(file: string): string {
    return existsSync(join(this.ws, file)) ? readFileSync(join(this.ws, file), 'utf8') : ''
  }

  /** Sends one message to the real model and waits for the turn to end, answering approval cards. */
  async ask(text: string, opts: { mode?: WorkMode; deny?: boolean } = {}): Promise<Turn> {
    const events = await this.page.evaluate(
      ({ text, mode, deny }) =>
        new Promise<AgentEvent[]>((done, fail) => {
          const seen: AgentEvent[] = []
          const off = window.photon!.agent.onEvent((e) => {
            seen.push(e)
            if (e.type === 'approval_request') void window.photon!.safety.decide(e.id, deny ? 'deny' : 'approve')
            if (e.type === 'turn_end') {
              off()
              done(seen)
            }
          })
          void window.photon!.agent.run(text, mode).then((r) => {
            if (!r.ok) fail(new Error(r.error))
          })
        }),
      { text, mode: opts.mode, deny: opts.deny ?? false }
    )
    const turn = new Turn(events)
    if (turn.end !== 'done' && LIMIT.test(turn.problems))
      test.skip(true, `BLOCKED by provider limit: ${turn.problems.slice(0, 200)}`)
    return turn
  }
}

export class Turn {
  constructor(readonly events: AgentEvent[]) {}
  of<T extends AgentEvent['type']>(type: T): Extract<AgentEvent, { type: T }>[] {
    return this.events.filter((e): e is Extract<AgentEvent, { type: T }> => e.type === type)
  }
  get reply(): string {
    return this.of('text').map((e) => e.delta).join('')
  }
  get tools(): string[] {
    return this.of('tool_start').map((e) => e.name)
  }
  get output(): string {
    return this.of('tool_end').map((e) => e.output).join('\n')
  }
  get end(): string {
    return this.of('turn_end')[0]?.reason ?? 'none'
  }
  get problems(): string {
    return [...this.of('error').map((e) => e.message), ...this.of('notice').map((e) => e.text)].join(' | ')
  }
  ok(): this {
    expect(this.end, `tools: ${this.tools.join(', ')}\n${this.problems}\n${this.reply.slice(-500)}`).toBe('done')
    return this
  }
}
