import stripAnsi from 'strip-ansi';
import { randomBytes } from 'node:crypto';

export interface RunResult { output: string; exitCode: number | null; durationMs: number; stillRunning: boolean; truncated: boolean }

/** Minimal contract the PTY service must satisfy. */
export interface PtyLike { write(data: string): void; onData(cb: (d: string) => void): () => void }

const MAX_CHARS = 20_000; // head+tail truncation keeps both the start and the failure at the end

export function runInTerminal(pty: PtyLike, cmd: string, timeoutMs = 120_000, shell: 'powershell' | 'cmd' = 'powershell'): Promise<RunResult> {
  const id = randomBytes(4).toString('hex');
  const marker = `__PHOTON_${id}__`;
  const re = new RegExp(`${marker}(-?\\d+|null)`);
  const started = Date.now();
  let buf = '';

  // PowerShell: $LASTEXITCODE is null if no native command ran; print $? fallback.
  const suffix = shell === 'powershell'
    ? `; Write-Output ("${marker}" + $(if ($LASTEXITCODE -ne $null) { $LASTEXITCODE } elseif ($?) { 0 } else { 1 }))`
    : ` & echo ${marker}%ERRORLEVEL%`;

  return new Promise(resolve => {
    const finish = (exitCode: number | null, stillRunning: boolean) => {
      off(); clearTimeout(timer);
      let out = stripAnsi(buf).replace(re, '').replace(/\r/g, '');
      // drop the echoed command line(s) that contain the marker prefix
      out = out.split('\n').filter(l => !l.includes(marker)).join('\n').trim();
      let truncated = false;
      if (out.length > MAX_CHARS) { truncated = true; out = out.slice(0, MAX_CHARS / 2) + '\n...[truncated]...\n' + out.slice(-MAX_CHARS / 2); }
      resolve({ output: out, exitCode, durationMs: Date.now() - started, stillRunning, truncated });
    };
    const off = pty.onData(d => {
      buf += d;
      // marker appears twice: once in the echoed command, once as real output. Real one has a digit right after.
      const m = stripAnsi(buf).match(re);
      if (m) finish(m[1] === 'null' ? null : parseInt(m[1], 10), false);
    });
    const timer = setTimeout(() => finish(null, true), timeoutMs);
    pty.write(cmd + suffix + '\r');
  });
}
// TESTS REQUIRED (WO-004): multi-line output, ANSI colors, exit code 0/1/nonzero, timeout, huge output, command that prints the marker text itself.
