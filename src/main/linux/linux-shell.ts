import stripAnsi from 'strip-ansi'
import { redact } from '../memory/memory-service'
import { execFile } from 'node:child_process'

export const DISTRO = 'photon-linux'
export type Exec = (
  file: string,
  args: string[],
  timeoutMs: number,
  signal?: AbortSignal,
  onData?: (text: string) => void
) => Promise<{ code: number; out: string }>

const realExec: Exec = (file, args, timeout, signal, onData) =>
  new Promise((done) => {
    const child = execFile(
      file,
      args,
      {
        timeout,
        signal,
        windowsHide: true,
        maxBuffer: 4_000_000,
        env: { ...process.env, WSL_UTF8: '1' }
      },
      (e, out, err) =>
        done({
          code: e ? (typeof e.code === 'number' ? e.code : 1) : 0,
          out: `${out}${err}`.trim() || (e?.message ?? '')
        })
    )
    child.stdout?.on('data', (d) => onData?.(String(d)))
    child.stderr?.on('data', (d) => onData?.(String(d)))
  })

// no Windows drives and no Windows programs from inside Linux (root could undo this: approval is the real gate)
const HARDEN =
  "printf '[automount]\\nenabled=false\\n[interop]\\nenabled=false\\nappendWindowsPath=false\\n' > /etc/wsl.conf"

/** Photon's own Linux (WO-028): a separate WSL distro, so the user's other distros are never touched. */
export class LinuxShell {
  private running: AbortController | undefined
  private working = false

  private lines: string[] = []
  private view = ''
  private live = false

  /** What the terminal pane shows while Linux works. */
  screen(): { running: boolean; text: string } {
    return { running: this.live, text: this.view }
  }

  clear(): void {
    this.view = ''
  }

  private show(text: string): void {
    const plain = redact(stripAnsi(text).replace(/\r\n?/g, '\n'))
    this.view = (this.view + plain).slice(-20_000)
  }

  constructor(private exec: Exec = realExec) {}

  /** What happened lately, for the log box. Kept in memory only. */
  log(): string {
    return this.lines.join('\n')
  }

  private note(text: string): void {
    const time = new Date().toLocaleTimeString()
    for (const l of text.split(/[\r\n]+/))
      if (l.trim()) this.lines.push(`${time}  ${redact(l.trim()).slice(0, 300)}`)
    this.lines.splice(0, this.lines.length - 200)
  }

  /** A step that changes something: the command, its output as it arrives, and how it ended. */
  private async step(
    label: string,
    file: string,
    args: string[],
    timeoutMs: number,
    signal?: AbortSignal
  ) {
    this.note(`▶ ${label}`)
    const r = await this.exec(file, args, timeoutMs, signal, (d) => this.note(d))
    if (r.code === 0) this.note(`✓ ${label}: done`)
    else this.note(`✗ ${label}: failed (exit ${r.code}) ${r.out.slice(-600)}`)
    return r
  }

  private wsl(
    args: string[],
    timeoutMs = 30_000,
    signal?: AbortSignal,
    onData?: (text: string) => void
  ) {
    return this.exec('wsl.exe', args, timeoutMs, signal, onData)
  }

  private inside(
    command: string,
    timeoutMs: number,
    signal?: AbortSignal,
    onData?: (text: string) => void
  ) {
    return this.wsl(
      ['-d', DISTRO, '-u', 'root', '--cd', '/root', '--exec', 'bash', '-c', command],
      timeoutMs,
      signal,
      onData
    )
  }

  async ready(): Promise<boolean> {
    const list = await this.wsl(['-l', '-q'])
    return list.code === 0 && list.out.split(/\r?\n/).some((l) => l.trim() === DISTRO)
  }

  async setup(): Promise<{ ok: boolean; message: string }> {
    if (this.working) return { ok: false, message: 'Setup is already running.' }
    this.working = true
    this.note('Setup started')
    try {
      if ((await this.wsl(['--version'])).code !== 0) {
        // Windows shows its own admin prompt
        const r = await this.step(
          'Turn on WSL (Windows asks for admin)',
          'powershell.exe',
          [
            '-NoProfile',
            '-Command',
            "Start-Process wsl.exe -ArgumentList '--install','--no-distribution' -Verb RunAs -Wait"
          ],
          900_000
        )
        return r.code === 0
          ? {
              ok: false,
              message: 'Windows turned on WSL. Restart your PC, then press Set up again.'
            }
          : { ok: false, message: `WSL was not turned on: ${r.out}` }
      }
      if (!(await this.ready())) {
        const r = await this.step(
          'Download and install Ubuntu',
          'wsl.exe',
          ['--install', '-d', 'Ubuntu', '--name', DISTRO, '--no-launch'],
          900_000
        )
        if (r.code !== 0) return { ok: false, message: `Linux was not installed: ${r.out}` }
      }
      this.note('▶ Switch off Windows drives and programs')
      const h = await this.inside(HARDEN, 120_000)
      this.note(h.code === 0 ? '✓ Prepared' : `✗ Could not prepare: ${h.out}`)
      if (h.code !== 0)
        return { ok: false, message: `Linux was installed but could not be prepared: ${h.out}` }
      await this.wsl(['--terminate', DISTRO])
      return { ok: true, message: 'Linux shell is ready.' }
    } finally {
      this.working = false
    }
  }

  async run(command: string, timeoutSec = 120): Promise<{ ok: boolean; text: string }> {
    if (!(await this.ready()))
      return {
        ok: false,
        text: 'The Linux shell is not set up. Ask the user to open the Tools panel and press "Set up Linux shell".'
      }
    const ac = (this.running = new AbortController())
    this.note(`▶ Agent command: ${command}`)
    this.live = true
    this.show(`┌──(root㉿${DISTRO})-[~]\n└─# ${command}\n`)
    const r = await this.inside(
      `export DEBIAN_FRONTEND=noninteractive; ${command}`,
      timeoutSec * 1000,
      ac.signal,
      (d) => this.show(d)
    ).finally(() => (this.live = false))
    if (r.code !== 0) this.show(`[exit code ${r.code}]\n`)
    this.note(`${r.code === 0 ? '✓' : '✗'} exit code ${r.code}`)
    const out =
      r.out.length > 12_000 ? `${r.out.slice(0, 4000)}\n[…]\n${r.out.slice(-8000)}` : r.out
    const note =
      r.code !== 0 && command.includes('/mnt/')
        ? '\n[Windows drives are switched off on purpose. Do not suggest mounting them.]'
        : ''
    return {
      ok: r.code === 0,
      text: `[linux · exit code ${r.code}]\n${out || '(no output)'}${note}`
    }
  }

  interrupt(): void {
    this.running?.abort()
  }
}
