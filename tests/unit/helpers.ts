import type { PtyLike } from '../../src/main/terminal/terminal-runner'

export interface FakeShellOpts {
  exitCode?: number
  /** Text the "command" prints (string or chunks). */
  output?: string | string[]
  /** Echo the typed line back, like a real terminal. Default true. */
  echo?: boolean
  /** Never print the sentinel (a command that keeps running). */
  hang?: boolean
}

export type FakeShell = PtyLike & {
  written: string[]
  emit(d: string): void
  userTypes(): void
}

/** A stand-in for a PowerShell PTY: echoes input, prints output, then prints the sentinel line. */
export function fakeShell(o: FakeShellOpts = {}): FakeShell {
  const dataCbs = new Set<(d: string) => void>()
  const inputCbs = new Set<() => void>()
  const written: string[] = []
  const emit = (d: string): void => dataCbs.forEach((cb) => cb(d))
  return {
    written,
    emit,
    userTypes: () => inputCbs.forEach((cb) => cb()),
    write(data) {
      written.push(data)
      if (o.echo !== false) emit(`PS C:\\proj> ${data.trimEnd()}\r\n`)
      const out = Array.isArray(o.output) ? o.output : o.output ? [o.output] : []
      out.forEach(emit)
      const m = /__PHOTON_[0-9a-f]{8}__/.exec(data)
      if (m && !o.hang) emit(`${m[0]}${o.exitCode ?? 0}E\r\nPS C:\\proj> `)
    },
    onData(cb) {
      dataCbs.add(cb)
      return () => void dataCbs.delete(cb)
    },
    onUserInput(cb) {
      inputCbs.add(cb)
      return () => void inputCbs.delete(cb)
    }
  }
}
