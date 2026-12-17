import type { Shell, TermCreateResult } from '@shared/terminal'
import { KEY_MAP, type KeyName } from '@shared/agent-tools'
import {
  newMarker,
  prepareCommand,
  sentinelRegex,
  trimToCommandOutput,
  type PtyLike
} from './terminal-runner'
import type { CreateOpts } from './terminal-service'

/** What the job manager needs from TerminalService (a small interface so tests can fake it). */
export interface JobHost {
  create(opts: CreateOpts): TermCreateResult
  attach(id: string): PtyLike | null
  readLines(id: string, lines?: number): Promise<string | null> | string | null
  onExit(id: string, cb: (code: number) => void): () => void
  kill(id: string): void
}

export type JobStatus = 'running' | 'exited' | 'stopped'

export interface JobInfo {
  id: string
  command: string
  name: string
  termId: string
  shell: Shell
  status: JobStatus
  exitCode: number | null
  startedAt: number
  endedAt: number | null
}

interface Rec {
  info: JobInfo
  pty: PtyLike
  marker: string
  re: RegExp
  /** Removes the temp file of a long command. */
  dispose: () => void
  offs: (() => void)[]
  waiters: (() => void)[]
}

export interface JobManagerOpts {
  /** Called when a job opens a terminal so the UI can show it as a tab. */
  onSpawn?: (job: JobInfo) => void
  /** How long stop_job waits after Ctrl+C before killing the shell. */
  stopGraceMs?: number
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export class JobManager {
  private jobs = new Map<string, Rec>()
  private seq = 0
  private stopGraceMs: number

  constructor(
    private host: JobHost,
    private opts: JobManagerOpts = {}
  ) {
    this.stopGraceMs = opts.stopGraceMs ?? 1500
  }

  /** Runs `command` in its own visible shell tab so the agent terminal stays free. */
  start(
    command: string,
    o: { cwd?: string; name?: string; shell?: Shell } = {}
  ): { ok: true; job: JobInfo } | { ok: false; error: string } {
    const shell: Shell = o.shell ?? 'powershell'
    const r = this.host.create({ agent: true, background: true, shell, cwd: o.cwd })
    if (!r.ok) return { ok: false, error: r.error }
    const pty = this.host.attach(r.id)
    if (!pty) return { ok: false, error: 'job terminal closed immediately' }

    const id = `job-${++this.seq}`
    const marker = newMarker()
    const re = sentinelRegex(marker)
    const info: JobInfo = {
      id,
      command,
      name: o.name?.trim() || command.slice(0, 40),
      termId: r.id,
      shell: r.shell === 'cmd' ? 'cmd' : 'powershell',
      status: 'running',
      exitCode: null,
      startedAt: Date.now(),
      endedAt: null
    }
    const prepared = prepareCommand(command, marker, info.shell)
    const rec: Rec = { info, pty, marker, re, dispose: prepared.dispose, offs: [], waiters: [] }
    this.jobs.set(id, rec)

    let scan = ''
    rec.offs.push(
      pty.onData((d) => {
        scan = (scan + d).slice(-(d.length + 512))
        // eslint-disable-next-line no-control-regex
        const m = re.exec(scan.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, ''))
        if (m) this.finish(rec, 'exited', parseInt(m[1]!, 10))
      })
    )
    rec.offs.push(this.host.onExit(r.id, (code) => this.finish(rec, 'exited', code)))

    this.opts.onSpawn?.(info)
    pty.write(prepared.line + '\r')
    return { ok: true, job: { ...info } }
  }

  get(id: string): JobInfo | null {
    const r = this.jobs.get(id)
    return r ? { ...r.info } : null
  }

  list(): JobInfo[] {
    return [...this.jobs.values()].map((r) => ({ ...r.info }))
  }

  /** Status plus the last `lines` lines the job printed (echoed command and sentinel removed). */
  async poll(id: string, lines = 50): Promise<{ job: JobInfo; output: string } | null> {
    const r = this.jobs.get(id)
    if (!r) return null
    const raw = (await this.host.readLines(r.info.termId, 2000)) ?? ''
    const output = trimToCommandOutput(raw.split('\n'), r.marker).slice(-lines).join('\n').trim()
    return { job: { ...r.info }, output }
  }

  sendKeys(id: string, keys: KeyName[]): boolean {
    const r = this.jobs.get(id)
    if (!r || r.info.status !== 'running') return false
    r.pty.write(keys.map((k) => KEY_MAP[k]).join(''))
    return true
  }

  /** Ctrl+C first, then (after a short grace) close the shell and everything under it. */
  async stop(id: string): Promise<JobInfo | null> {
    const r = this.jobs.get(id)
    if (!r) return null
    if (r.info.status !== 'running') return { ...r.info }
    r.pty.write(KEY_MAP['ctrl-c'])
    await Promise.race([new Promise<void>((res) => r.waiters.push(res)), sleep(this.stopGraceMs)])
    if (r.info.status === 'running') {
      this.finish(r, 'stopped', null)
      this.host.kill(r.info.termId)
    }
    return { ...r.info }
  }

  private finish(r: Rec, status: JobStatus, code: number | null): void {
    if (r.info.status !== 'running') return
    r.info.status = status
    r.info.exitCode = code
    r.info.endedAt = Date.now()
    r.offs.forEach((off) => off())
    r.offs = []
    r.dispose()
    r.waiters.forEach((w) => w())
    r.waiters = []
  }
}
