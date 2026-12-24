import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { homedir } from 'node:os'
import type { IPty } from 'node-pty'
import type { Shell, TermCreateOpts, TermCreateResult } from '@shared/terminal'
import type { PtyLike } from './terminal-runner'
import { Screen } from './screen'

type PtyModule = typeof import('node-pty')

export interface TerminalSink {
  data(id: string, data: string): void
  exit(id: string, code: number): void
}

interface Entry {
  pty: IPty
  agent: boolean
  /** Background job shells are agent shells that are not THE Agent tab. */
  background: boolean
  shell: string
  buf: string
  timer: ReturnType<typeof setTimeout> | null
  /** Hidden terminal that mirrors what the pane shows, so the agent can read_terminal accurately. */
  screen: Screen
  cols: number
  rows: number
  dataListeners: Set<(d: string) => void>
  inputListeners: Set<() => void>
  exitListeners: Set<(code: number) => void>
}

export type CreateOpts = TermCreateOpts & { background?: boolean }

const MAX_BATCH = 64 * 1024 // flush immediately above this

/** On Windows, killing the shell alone can leave its children (a dev server) running; kill the tree. */
function defaultKillTree(pid: number): void {
  if (process.platform !== 'win32') return
  try {
    spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on(
      'error',
      () => {}
    )
  } catch {
    // best effort
  }
}

/**
 * Where agent shells start: PHOTON_WORKSPACE if set, else the project folder when running `npm run dev`
 * (the dev process starts there), else the home folder. The agent's own folder comes from WorkspaceService.
 */
export function agentCwd(): string {
  const env = process.env['PHOTON_WORKSPACE']
  if (env) return env
  return process.env['ELECTRON_RENDERER_URL'] ? process.cwd() : homedir()
}

function loadNodePty(): PtyModule {
  // Native module: loaded lazily so the app still starts (with a clear message) if it is not built.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('node-pty') as PtyModule
}

function shellCommand(shell: Shell | undefined): { file: string; args: string[]; label: string } {
  if (process.platform === 'win32') {
    if (shell === 'cmd') return { file: 'cmd.exe', args: [], label: 'cmd' }
    return { file: 'powershell.exe', args: ['-NoLogo'], label: 'powershell' }
  }
  // Non-Windows (development convenience only)
  return { file: process.env['SHELL'] ?? '/bin/bash', args: [], label: 'shell' }
}

export class TerminalService {
  private terms = new Map<string, Entry>()
  private finished = new Map<string, Screen>()

  constructor(
    private sink: TerminalSink,
    private loadPty: () => PtyModule = loadNodePty,
    private flushMs = 16,
    private killTree: (pid: number) => void = defaultKillTree
  ) {}

  create(opts: CreateOpts = {}): TermCreateResult {
    let pty: PtyModule
    try {
      pty = this.loadPty()
    } catch (e) {
      return {
        ok: false,
        error:
          'node-pty could not be loaded. Run `npm install` again; if it still fails run `npm run setup:win` then `npm run rebuild`.\n' +
          (e instanceof Error ? e.message : String(e))
      }
    }

    const env: Record<string, string> = {}
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v
    env['TERM'] = 'xterm-256color'
    env['COLORTERM'] = 'truecolor'
    env['PHOTON_TERMINAL'] = opts.agent ? 'agent' : 'user'

    // powershell first, cmd as fallback (Windows only)
    const wanted: (Shell | undefined)[] =
      process.platform === 'win32' && opts.shell !== 'cmd' ? ['powershell', 'cmd'] : [opts.shell]
    let lastErr = ''
    for (const sh of wanted) {
      const { file, args, label } = shellCommand(sh)
      try {
        const p = pty.spawn(file, args, {
          name: 'xterm-256color',
          cols: opts.cols ?? 80,
          rows: opts.rows ?? 24,
          cwd: opts.cwd || (opts.agent ? agentCwd() : homedir()),
          env,
          useConpty: true
        })
        const id = randomBytes(6).toString('hex')
        const entry: Entry = {
          pty: p,
          agent: !!opts.agent,
          background: !!opts.background,
          shell: label,
          buf: '',
          timer: null,
          screen: new Screen(opts.cols ?? 80, opts.rows ?? 24, 5000),
          cols: opts.cols ?? 80,
          rows: opts.rows ?? 24,
          dataListeners: new Set(),
          inputListeners: new Set(),
          exitListeners: new Set()
        }
        this.terms.set(id, entry)
        p.onData((d) => this.enqueue(id, entry, d))
        p.onExit(({ exitCode }) => {
          this.flush(id, entry)
          this.terms.delete(id)
          this.retire(id, entry)
          this.sink.exit(id, exitCode)
          entry.exitListeners.forEach((cb) => cb(exitCode))
          entry.exitListeners.clear()
        })
        return { ok: true, id, shell: label, pid: p.pid }
      } catch (e) {
        lastErr = `${file}: ${e instanceof Error ? e.message : String(e)}`
      }
    }
    return { ok: false, error: `Could not start a shell. ${lastErr}` }
  }

  /** Keystrokes from the person using the terminal (the renderer). Flags interleaving for the agent. */
  write(id: string, data: string): void {
    const e = this.terms.get(id)
    if (!e) return
    e.inputListeners.forEach((cb) => cb())
    e.pty.write(data)
  }

  /** Input from the agent: same terminal, but not counted as user typing. */
  agentWrite(id: string, data: string): void {
    this.terms.get(id)?.pty.write(data)
  }

  /** The visible Agent tab's terminal (created by the renderer with agent: true). */
  primaryAgentId(): string | null {
    for (const [id, e] of this.terms) if (e.agent && !e.background) return id
    return null
  }

  has(id: string): boolean {
    return this.terms.has(id)
  }

  shellOf(id: string): Shell {
    return this.terms.get(id)?.shell === 'cmd' ? 'cmd' : 'powershell'
  }

  /** Adapter the command runner uses: agent writes, raw (unbatched) output and user-input events. */
  attach(id: string): PtyLike | null {
    const e = this.terms.get(id)
    if (!e) return null
    return {
      write: (d) => this.agentWrite(id, d),
      onData: (cb) => {
        e.dataListeners.add(cb)
        return () => void e.dataListeners.delete(cb)
      },
      onUserInput: (cb) => {
        e.inputListeners.add(cb)
        return () => void e.inputListeners.delete(cb)
      },
      size: () => ({ cols: e.cols, rows: e.rows })
    }
  }

  onExit(id: string, cb: (code: number) => void): () => void {
    const e = this.terms.get(id)
    if (!e) return () => {}
    e.exitListeners.add(cb)
    return () => void e.exitListeners.delete(cb)
  }

  /** Last `lines` lines of what the terminal shows, as plain text. */
  async readLines(id: string, lines = 50): Promise<string | null> {
    const screen = this.terms.get(id)?.screen ?? this.finished.get(id)
    if (!screen) return null
    await screen.flush()
    return screen.lines().slice(-Math.max(1, lines)).join('\n')
  }

  resize(id: string, cols: number, rows: number): void {
    const e = this.terms.get(id)
    if (e) {
      e.cols = cols
      e.rows = rows
      e.screen.resize(cols, rows)
    }
    try {
      e?.pty.resize(cols, rows)
    } catch {
      // the pty may have just exited
    }
  }

  /**
   * The view was cleared. ConPTY keeps its own copy of the screen and places later output by it,
   * so without this the next line lands far below the prompt.
   */
  clear(id: string): void {
    const e = this.terms.get(id)
    if (!e) return
    e.screen.clear()
    try {
      e.pty.clear()
    } catch {
      // the pty may have just exited
    }
  }

  kill(id: string): void {
    const e = this.terms.get(id)
    if (!e) return
    this.terms.delete(id)
    this.retire(id, e)
    if (e.timer) clearTimeout(e.timer)
    this.killTree(e.pty.pid)
    try {
      e.pty.kill()
    } catch {
      // already gone
    }
  }

  killAll(): void {
    for (const id of [...this.terms.keys()]) this.kill(id)
  }

  /** Keep the last screen of a closed terminal for a while so a finished job can still be read. */
  private retire(id: string, e: Entry): void {
    if (this.finished.has(id)) return
    this.finished.set(id, e.screen)
    while (this.finished.size > 20) {
      const oldest = this.finished.keys().next().value as string
      this.finished.get(oldest)?.dispose()
      this.finished.delete(oldest)
    }
  }

  size(): number {
    return this.terms.size
  }

  // Output batching: coalesce PTY chunks and flush about every 16 ms to avoid flooding IPC.
  private enqueue(id: string, e: Entry, d: string): void {
    e.screen.write(d)
    e.dataListeners.forEach((cb) => cb(d))
    e.buf += d
    if (e.buf.length >= MAX_BATCH) return this.flush(id, e)
    if (!e.timer) e.timer = setTimeout(() => this.flush(id, e), this.flushMs)
  }

  private flush(id: string, e: Entry): void {
    if (e.timer) {
      clearTimeout(e.timer)
      e.timer = null
    }
    if (!e.buf) return
    const data = e.buf
    e.buf = ''
    this.sink.data(id, data)
  }
}
