import { randomBytes } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import stripAnsi from 'strip-ansi'
import type { Shell } from '@shared/terminal'
import { OutputRecorder, type Recorded } from './screen'

export interface RunResult {
  output: string
  exitCode: number | null
  durationMs: number
  /** True when we gave up waiting (timeout or abort); the command may still be running. */
  stillRunning: boolean
  truncated: boolean
  /** True when the user typed into the terminal while the command ran, so output may be mixed. */
  interleaved: boolean
}

/** Minimal contract the PTY service must satisfy (see TerminalService.attach). */
export interface PtyLike {
  write(data: string): void
  onData(cb: (d: string) => void): () => void
  onUserInput?(cb: () => void): () => void
  /** Terminal size, so the hidden screen wraps lines the same way the real one does. */
  size?(): { cols: number; rows: number }
}

export interface RunOptions {
  timeoutMs?: number
  shell?: Shell
  maxChars?: number
  /** Abort = stop waiting (the command is NOT killed). */
  signal?: AbortSignal
  /** Called if the sentinel shows up after a timeout (the command finished late). */
  onLate?: (exitCode: number) => void
}

export const DEFAULT_MAX_CHARS = 20_000
const SCAN_KEEP = 512 // overlap so a sentinel split across two chunks is still found

export function newMarker(): string {
  return `__PHOTON_${randomBytes(4).toString('hex')}__`
}

/** The real sentinel ends with this letter, so it is complete the moment it is seen (no newline needed). */
const END = 'E'

/**
 * Matches the REAL sentinel: marker + digits + END. The echoed command never has digits there.
 * It must not depend on a line break after the sentinel: in a mostly empty terminal Windows draws the next
 * line with cursor movement instead of a newline, so no newline ever arrives.
 */
export function sentinelRegex(marker: string): RegExp {
  return new RegExp(`${marker}(-?\\d+)${END}`)
}

const realLine = (marker: string): RegExp => new RegExp(`${marker}-?\\d+${END}`)

/** Multi-line input is joined into one line so the shell reads a single command + sentinel. */
export function normalizeCommand(cmd: string, shell: Shell): string {
  return cmd
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join(shell === 'cmd' ? ' & ' : '; ')
}

// PowerShell treats these four curly quotes like a plain single quote, so all of them must be doubled inside '...'.
const SINGLE_QUOTES = /['\u2018\u2019\u201A\u201B]/g
const psQuote = (t: string): string => `'${t.replace(SINGLE_QUOTES, (q) => q + q)}'`

/** Last characters of every PowerShell command line we type (see buildCommandLine). */
const LINE_TAIL = `+ "${END}")`

/**
 * The line typed into the terminal: the command, then something that prints `<marker><exit code>E`.
 *
 * PowerShell: the command is NOT pasted into the line as live syntax. It is handed to [scriptblock]::Create
 * as a string and dot-sourced (so `cd` and variables stay in the session). That way a syntax error in the
 * command (`&&`, an unbalanced quote, ...) is a catchable runtime error instead of a parse error that kills
 * the whole line, and the sentinel still prints (exit code 1). The string is a quoted literal (line breaks
 * become `+ [char]10 +`), or, for long commands, the text of a temp file read at run time (`scriptFile`):
 * PowerShell's line editor repaints the whole line for every chunk it is given, so very long lines are
 * painfully slow and block everything behind them.
 *
 * $LASTEXITCODE only describes native programs and survives from earlier commands, so it is reset first.
 * "$global:__pe = $?" is appended INSIDE the script so it reads the success flag of the user's last
 * command (after a dot-sourced script block the outer $? is always true).
 * cmd: `call echo %^ERRORLEVEL%` forces the code to be read after the command ran.
 */
export function buildCommandLine(
  cmd: string,
  marker: string,
  shell: Shell,
  scriptFile?: string
): string {
  if (shell === 'cmd') {
    const body = scriptFile ? `call "${scriptFile}"` : normalizeCommand(cmd, shell)
    return `${body} & call echo ${marker}%^ERRORLEVEL%${END}`
  }
  const text = cmd.replace(/\r\n?/g, '\n').trim()
  const user = scriptFile
    ? `[IO.File]::ReadAllText(${psQuote(scriptFile)})`
    : text.split('\n').map(psQuote).join(' + [char]10 + ')
  return (
    `$global:LASTEXITCODE = $null; $global:__pe = $false; ` +
    `try { . ([scriptblock]::Create(${user} + [char]10 + '$global:__pe = $?')) } ` +
    `catch { Write-Host $(if ($_.Exception.InnerException) { $_.Exception.InnerException.Message } else { $_ | Out-String }); $global:__pe = $false }; ` +
    `Write-Output ("${marker}" + $(if ($null -ne $LASTEXITCODE) { $LASTEXITCODE } elseif ($__pe) { 0 } else { 1 }) ${LINE_TAIL}`
  )
}

/** Commands up to this long are typed into the terminal as they are; longer ones go through a temp file. */
export const INLINE_MAX = 240

export interface PreparedCommand {
  /** The line to type (without the final Enter). */
  line: string
  /** Deletes the temp file, if any. Safe to call more than once. */
  dispose(): void
}

/** Last characters of the short loader line typed for PowerShell (see prepareCommand). */
const LOADER_TAIL = '.w")))'

/**
 * PowerShell: the whole wrapper (command, exit-code logic, sentinel) goes into a temp file and the terminal
 * only shows ONE short line that loads it, so the user never sees the long `$global:LASTEXITCODE ...` script.
 * The file is read as text and run through [scriptblock]::Create (not run as a .ps1), so the execution
 * policy does not matter and `cd` / variables still stay in the session.
 * cmd: short commands are typed as they are; long ones go through a .cmd file.
 */
export function prepareCommand(cmd: string, marker: string, shell: Shell): PreparedCommand {
  const text = cmd.replace(/\r\n?/g, '\n').trim()
  const inline: PreparedCommand = { line: buildCommandLine(text, marker, shell), dispose: () => {} }
  if (shell !== 'cmd') {
    try {
      const dir = join(tmpdir(), 'photon-cmd')
      mkdirSync(dir, { recursive: true })
      const file = join(dir, `${marker}.w`)
      // BOM so Windows PowerShell 5.1 reads non-ASCII text as UTF-8
      writeFileSync(file, '\ufeff' + buildCommandLine(text, marker, shell), 'utf8')
      const where =
        process.env.TEMP && process.env.TEMP === tmpdir()
          ? `$env:TEMP\\photon-cmd\\${marker}.w`
          : file.replace(/[`"$]/g, '`$&')
      return {
        line: `. ([scriptblock]::Create((gc -Raw "${where}")))`,
        dispose: () => {
          try {
            rmSync(file, { force: true })
          } catch {
            // best effort
          }
        }
      }
    } catch {
      return inline // temp folder not writable: type the long line after all
    }
  }
  if (text.length <= INLINE_MAX) return inline
  try {
    const dir = join(tmpdir(), 'photon-cmd')
    mkdirSync(dir, { recursive: true })
    const file = join(dir, `${marker}.cmd`)
    writeFileSync(file, text.replace(/\n/g, '\r\n') + '\r\n', 'utf8')
    return {
      line: buildCommandLine(text, marker, shell, file),
      dispose: () => {
        try {
          rmSync(file, { force: true })
        } catch {
          // best effort
        }
      }
    }
  } catch {
    return inline
  }
}

/**
 * PowerShell error records point at our wrapper ("At line:1 char:37 / + $global:LASTEXITCODE = ... / + ~~~~").
 * That location is meaningless to the reader, so drop those three lines and keep the message.
 */
export function dropWrapperTrace(lines: string[]): string[] {
  const out: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!
    if (/^At line:\d+ char:\d+/.test(l) && /^\+ .*\$global:LASTEXITCODE/.test(lines[i + 1] ?? '')) {
      i += 1
      if (/^\+\s+~+/.test(lines[i + 1] ?? '')) i += 1
      continue
    }
    out.push(l)
  }
  return out
}

const squeeze = (t: string): string => t.replace(/\s/g, '')

/**
 * Index of the last line of the echoed command, or -1. The terminal can wrap the long echoed line anywhere,
 * even inside the marker or the closing text, so lines are compared joined and without whitespace.
 */
function echoEnd(lines: string[], marker: string): number {
  // PowerShell short loader line: `... <marker>.w")))`
  const loader = `${marker}${squeeze(LOADER_TAIL)}`
  let seenL = ''
  for (let i = 0; i < lines.length; i++) {
    seenL += squeeze(lines[i]!)
    if (seenL.includes(loader)) return i
  }
  // PowerShell (long inline line): the echo has `<marker>"` and later the end of our line. Real output never has that quote.
  const tail = squeeze(LINE_TAIL)
  let seen = ''
  for (let i = 0; i < lines.length; i++) {
    seen += squeeze(lines[i]!)
    const at = seen.indexOf(`${marker}"`)
    if (at >= 0 && seen.includes(tail, at)) return i
  }
  // cmd, or an echo that is only partly on screen
  const realRe = realLine(marker)
  return lines.findIndex((l) => l.includes(marker) && !realRe.test(l))
}

/** Drops the echoed command line (everything up to it) and stops at the real sentinel line. */
export function trimToCommandOutput(lines: string[], marker: string): string[] {
  const realRe = realLine(marker)
  const echo = echoEnd(lines, marker)
  let out = echo >= 0 ? lines.slice(echo + 1) : lines
  const real = out.findIndex((l) => realRe.test(l))
  if (real >= 0) {
    const prefix = out[real]!.slice(0, out[real]!.indexOf(marker))
    out = out.slice(0, real)
    if (prefix.trim()) out.push(prefix)
  }
  return out
}

function buildOutput(
  r: Recorded,
  marker: string,
  maxChars: number
): { text: string; truncated: boolean } {
  let lines: string[]
  let truncated = false
  if (r.head) {
    // the middle scrolled away: keep the start (minus the echoed command) and the end (minus the sentinel)
    truncated = true
    const echo = echoEnd(r.head, marker)
    const head = echo >= 0 ? r.head.slice(echo + 1) : r.head
    lines = [
      ...head,
      '...[part of the output was dropped]...',
      ...trimToCommandOutput(r.tail, marker)
    ]
  } else {
    lines = trimToCommandOutput(r.tail, marker)
  }
  lines = dropWrapperTrace(lines)
  let text = lines.join('\n').replace(/^\n+/, '').trimEnd()
  if (text.length > maxChars) {
    truncated = true
    const half = Math.floor(maxChars / 2)
    const cut = text.length - maxChars
    text = text.slice(0, half) + `\n...[${cut} chars truncated]...\n` + text.slice(-half)
  }
  return { text, truncated }
}

/** Types `cmd` into the terminal (visibly) and resolves when the sentinel appears or the timeout hits. */
export function runInTerminal(
  pty: PtyLike,
  cmd: string,
  opts: RunOptions = {}
): Promise<RunResult> {
  const {
    timeoutMs = 120_000,
    shell = 'powershell',
    maxChars = DEFAULT_MAX_CHARS,
    signal,
    onLate
  } = opts
  const marker = newMarker()
  const re = sentinelRegex(marker)
  const started = Date.now()
  const size = pty.size?.() ?? { cols: 120, rows: 30 }
  const rec = new OutputRecorder(size.cols, size.rows)
  const prepared = prepareCommand(cmd, marker, shell)
  let scan = ''
  let interleaved = false
  let resolved = false
  let cleaned = false

  return new Promise<RunResult>((resolve) => {
    const finish = (exitCode: number | null, stillRunning: boolean): void => {
      if (resolved) return
      resolved = true
      prepared.dispose()
      const durationMs = Date.now() - started
      void rec.result().then((r) => {
        rec.dispose()
        const { text, truncated } = buildOutput(r, marker, maxChars)
        resolve({ output: text, exitCode, durationMs, stillRunning, truncated, interleaved })
      })
    }
    const cleanup = (): void => {
      if (cleaned) return
      cleaned = true
      offData()
      offInput?.()
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
    const onAbort = (): void => {
      finish(null, true)
      cleanup()
    }

    const offData = pty.onData((d) => {
      if (!resolved) rec.push(d)
      scan = (scan + d).slice(-(d.length + SCAN_KEEP))
      const m = re.exec(stripAnsi(scan))
      if (!m) return
      const code = parseInt(m[1]!, 10)
      if (!resolved) finish(code, false)
      else onLate?.(code)
      cleanup()
    })
    const offInput = pty.onUserInput?.(() => {
      if (!resolved) interleaved = true
    })
    const timer = setTimeout(() => {
      finish(null, true)
      if (!onLate) cleanup() // with onLate we keep watching for a late sentinel
    }, timeoutMs)
    signal?.addEventListener('abort', onAbort, { once: true })
    if (signal?.aborted) return onAbort()

    pty.write(prepared.line + '\r')
  })
}
