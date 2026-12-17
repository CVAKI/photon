import {
  AgentToolCallSchema,
  KEY_MAP,
  type KeyName,
  type ParsedAgentToolCall,
  type ToolOutcome
} from '@shared/agent-tools'
import type { Shell } from '@shared/terminal'
import { JobManager, type JobHost, type JobInfo } from '../terminal/job-manager'
import { runInTerminal, type PtyLike, type RunResult } from '../terminal/terminal-runner'

/** What the agent tools need from TerminalService. */
export interface AgentHost extends JobHost {
  primaryAgentId(): string | null
  shellOf(id: string): Shell
}

export interface AgentTerminalOpts {
  /** Wait after starting a background job so its first output can be returned. */
  startWaitMs?: number
  /** Wait after send_keys so the screen can react before we read it back. */
  settleMs?: number
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const MARKER_LINE = /__PHOTON_[0-9a-f]{8}__/
const INTERRUPT: KeyName[] = ['ctrl-c', 'ctrl-d', 'ctrl-z']

/** `powershell -Command "..."` typed inside PowerShell: nested quoting breaks and can hang the terminal. */
const NESTED_POWERSHELL =
  /^\s*(?:&\s*)?(?:powershell|pwsh)(?:\.exe)?\s+(?:-\S+\s+)*-c(?:ommand)?(?:\s|$)/i
const NESTED_HINT =
  'Do not start a nested PowerShell: you are already in PowerShell, and nested quoting breaks. ' +
  'Run the command directly. To write a file use a here-string piped on the SAME line as its closing marker:\n' +
  "@'\n<file content>\n'@ | Set-Content -Path <file> -Encoding UTF8"

const fmtSec = (ms: number): string => `${(ms / 1000).toFixed(1)}s`

/** The terminal tools WO-007's agent loop will call: run_command, read_terminal, send_keys, jobs. */
export class AgentTerminal {
  /** True while a foreground command is still running in the Agent tab (e.g. after a timeout). */
  private busy = false
  private pending: AbortController | null = null
  private startWaitMs: number
  private settleMs: number

  constructor(
    private host: AgentHost,
    readonly jobs: JobManager,
    opts: AgentTerminalOpts = {}
  ) {
    this.startWaitMs = opts.startWaitMs ?? 1500
    this.settleMs = opts.settleMs ?? 400
  }

  /** Stop button: Ctrl+C to the command running in the Agent tab, and stop waiting for it. */
  interrupt(): void {
    if (!this.pending) return
    const id = this.host.primaryAgentId()
    this.host.attach(id ?? '')?.write(KEY_MAP['ctrl-c'])
    this.pending.abort()
    this.pending = null
    this.busy = false
  }

  /** Validates untrusted input (IPC / model output) and runs the tool. Never throws. */
  async call(raw: unknown): Promise<ToolOutcome> {
    const p = AgentToolCallSchema.safeParse(raw)
    if (!p.success)
      return {
        ok: false,
        text: `Invalid tool arguments: ${p.error.issues[0]?.message ?? 'bad input'}`
      }
    try {
      return await this.dispatch(p.data)
    } catch (e) {
      return { ok: false, text: `Tool failed: ${e instanceof Error ? e.message : String(e)}` }
    }
  }

  private dispatch(c: ParsedAgentToolCall): Promise<ToolOutcome> | ToolOutcome {
    switch (c.tool) {
      case 'run_command':
        if (NESTED_POWERSHELL.test(c.command)) return { ok: false, text: NESTED_HINT }
        return c.background ? this.startJob(c) : this.runForeground(c)
      case 'read_terminal':
        return this.readTerminal(c.lines, c.job)
      case 'send_keys':
        return this.sendKeys(c.keys, c.job)
      case 'job_status':
        return this.jobStatus(c.job, c.lines)
      case 'stop_job':
        return this.stopJob(c.job)
      case 'list_jobs':
        return this.listJobs()
    }
  }

  private cwdPrefix(cwd: string | undefined, shell: Shell): string {
    if (!cwd) return ''
    if (shell === 'cmd') return `cd /d "${cwd.replace(/"/g, '')}" && `
    return `Set-Location -LiteralPath '${cwd.replace(/'/g, "''")}'; `
  }

  private async runForeground(
    c: Extract<ParsedAgentToolCall, { tool: 'run_command' }>
  ): Promise<ToolOutcome> {
    const id = this.host.primaryAgentId()
    const pty = id ? this.host.attach(id) : null
    if (!id || !pty)
      return {
        ok: false,
        text: 'The Agent terminal is not open. Open the Agent tab and try again.'
      }
    if (this.busy) {
      return {
        ok: false,
        text:
          'The Agent terminal is still busy with an earlier command. Use read_terminal to look at it, ' +
          'send_keys ["ctrl-c"] to interrupt it, or run the new command with background: true.'
      }
    }
    const shell = this.host.shellOf(id)
    const ac = new AbortController()
    this.busy = true
    this.pending = ac
    const res = await runInTerminal(pty, this.cwdPrefix(c.cwd, shell) + c.command, {
      timeoutMs: c.timeoutSec * 1000,
      shell,
      signal: ac.signal,
      onLate: () => this.release(ac)
    })
    if (!res.stillRunning) this.release(ac)
    return { ok: res.exitCode === 0, text: this.formatRun(res, c.timeoutSec) }
  }

  private release(ac: AbortController): void {
    if (this.pending === ac) {
      this.busy = false
      this.pending = null
    }
  }

  private formatRun(r: RunResult, timeoutSec: number): string {
    const head = r.stillRunning
      ? `[STILL RUNNING after ${timeoutSec}s — not stopped. Use read_terminal to check progress, send_keys ["ctrl-c"] to interrupt, or answer a prompt with send_keys.]`
      : `[exit code ${r.exitCode} · ${fmtSec(r.durationMs)}]`
    const notes: string[] = []
    if (r.truncated) notes.push('[output truncated: showing the start and the end]')
    if (r.interleaved)
      notes.push('[the user typed in this terminal while the command ran; output may be mixed]')
    if (/The token '(?:&&|\|\|)' is not a valid statement separator/.test(r.output))
      notes.push(
        '[hint: Windows PowerShell 5.1 has no `&&` or `||`. Put `;` between commands, or use the `cwd` argument instead of `cd ... &&`. Do not run this command again unchanged.]'
      )
    if (/Remove-Item\s*:\s*A positional parameter cannot be found/.test(r.output))
      notes.push(
        '[hint: to delete several files, separate the paths with commas: `Remove-Item a.js, b.js`.]'
      )
    return [head, ...notes, r.output || '(no output)'].join('\n')
  }

  private async startJob(
    c: Extract<ParsedAgentToolCall, { tool: 'run_command' }>
  ): Promise<ToolOutcome> {
    const r = this.jobs.start(c.command, { cwd: c.cwd, name: c.name })
    if (!r.ok) return { ok: false, text: r.error }
    if (this.startWaitMs > 0) await sleep(this.startWaitMs)
    const p = await this.jobs.poll(r.job.id, 30)
    return {
      ok: true,
      text:
        `Started background job ${r.job.id} ("${r.job.name}") in its own terminal tab. ` +
        `Use job_status to poll it and stop_job to stop it.\n` +
        this.describeJob(p?.job ?? r.job) +
        (p?.output ? `\n--- output so far ---\n${p.output}` : '')
    }
  }

  private describeJob(j: JobInfo): string {
    const age = fmtSec((j.endedAt ?? Date.now()) - j.startedAt)
    const state =
      j.status === 'running'
        ? `running (${age})`
        : j.status === 'stopped'
          ? `stopped by agent (${age})`
          : `exited with code ${j.exitCode} (${age})`
    return `${j.id}: ${state} — ${j.name}`
  }

  private async jobStatus(job: string, lines: number): Promise<ToolOutcome> {
    const p = await this.jobs.poll(job, lines)
    if (!p) return { ok: false, text: `No job named ${job}. Use list_jobs.` }
    return {
      ok: true,
      text: `${this.describeJob(p.job)}\n--- last output ---\n${p.output || '(no output yet)'}`
    }
  }

  private async stopJob(job: string): Promise<ToolOutcome> {
    const j = await this.jobs.stop(job)
    if (!j) return { ok: false, text: `No job named ${job}. Use list_jobs.` }
    return { ok: true, text: this.describeJob(j) }
  }

  private listJobs(): ToolOutcome {
    const all = this.jobs.list()
    return {
      ok: true,
      text: all.length ? all.map((j) => this.describeJob(j)).join('\n') : 'No background jobs.'
    }
  }

  private target(job: string | undefined): { termId: string; pty: PtyLike } | { error: string } {
    const termId = job ? (this.jobs.get(job)?.termId ?? null) : this.host.primaryAgentId()
    if (!termId)
      return {
        error: job ? `No job named ${job}. Use list_jobs.` : 'The Agent terminal is not open.'
      }
    const pty = this.host.attach(termId)
    return pty ? { termId, pty } : { error: 'That terminal has closed.' }
  }

  private async readTerminal(lines: number, job: string | undefined): Promise<ToolOutcome> {
    const t = this.target(job)
    if ('error' in t) return { ok: false, text: t.error }
    const raw = (await this.host.readLines(t.termId, lines + 5)) ?? ''
    const text = raw
      .split('\n')
      .filter((l) => !MARKER_LINE.test(l))
      .slice(-lines)
      .join('\n')
      .trim()
    return { ok: true, text: text || '(terminal is empty)' }
  }

  private async sendKeys(keys: KeyName[], job: string | undefined): Promise<ToolOutcome> {
    const t = this.target(job)
    if ('error' in t) return { ok: false, text: t.error }
    t.pty.write(keys.map((k) => KEY_MAP[k]).join(''))
    // Interrupting the Agent tab's command frees it for the next run_command.
    if (!job && keys.some((k) => INTERRUPT.includes(k)) && this.pending) {
      this.pending.abort()
      this.busy = false
      this.pending = null
    }
    await sleep(this.settleMs)
    const screen = await this.readTerminal(12, job)
    return { ok: true, text: `Sent: ${keys.join(' ')}\n--- terminal now ---\n${screen.text}` }
  }
}
