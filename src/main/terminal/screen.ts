import xt from '@xterm/headless'
import type { Terminal as XTerm } from '@xterm/headless'

// CJS package: take the class from the default export so it works both bundled and under Vitest.
const { Terminal } = xt as unknown as {
  Terminal: new (opts: {
    cols: number
    rows: number
    scrollback: number
    allowProposedApi: boolean
  }) => XTerm
}

/**
 * A hidden terminal that "draws" what the PTY sends, so we read the screen as a person would see it:
 * cursor moves, line wraps, overwritten text and progress bars all come out right. (Reading the raw byte
 * stream does not work on Windows: ConPTY repaints and repeats parts of the screen.)
 */
export class Screen {
  private term: XTerm

  constructor(
    cols = 120,
    rows = 30,
    readonly scrollback = 5000
  ) {
    this.term = new Terminal({ cols, rows, scrollback, allowProposedApi: true })
  }

  write(data: string): void {
    this.term.write(data)
  }

  /** Resolves once everything written so far has been drawn. */
  flush(): Promise<void> {
    return new Promise((resolve) => this.term.write('', resolve))
  }

  resize(cols: number, rows: number): void {
    this.term.resize(cols, rows)
  }

  clear(): void {
    // queued after pending writes, so earlier output cannot reappear
    this.term.write('', () => this.term.clear())
  }

  /** True once old lines have scrolled out of the scrollback and are gone. */
  get overflowed(): boolean {
    return this.term.buffer.active.baseY >= this.scrollback
  }

  /** Logical lines (wrapped rows joined), trailing spaces and trailing blank lines removed. */
  lines(): string[] {
    const buf = this.term.buffer.active
    const out: string[] = []
    for (let i = 0; i < buf.length; i++) {
      const line = buf.getLine(i)
      if (!line) continue
      const text = line.translateToString(true)
      if (line.isWrapped && out.length) out[out.length - 1] += text
      else out.push(text)
    }
    while (out.length && out[out.length - 1]!.trim() === '') out.pop()
    return out
  }

  dispose(): void {
    this.term.dispose()
  }
}

const HEAD_RAW = 100_000 // characters fed to the "head" screen
const TAIL_SCROLLBACK = 10_000 // lines kept by the "tail" screen

export interface Recorded {
  /** Everything, when it all fit. */
  tail: string[]
  /** Start of the output, only when the middle was lost. */
  head: string[] | null
}

/** Records one command's output: all of it if it fits, else the start and the end. */
export class OutputRecorder {
  private head: Screen | null
  private tail: Screen
  private fed = 0

  constructor(cols: number, rows: number) {
    this.head = new Screen(cols, rows, 5000)
    this.tail = new Screen(cols, rows, TAIL_SCROLLBACK)
  }

  push(data: string): void {
    if (this.head && this.fed < HEAD_RAW) this.head.write(data)
    this.fed += data.length
    this.tail.write(data)
  }

  async result(): Promise<Recorded> {
    await this.tail.flush()
    if (!this.tail.overflowed) return { tail: this.tail.lines(), head: null }
    await this.head!.flush()
    return { tail: this.tail.lines(), head: this.head!.lines() }
  }

  dispose(): void {
    this.head?.dispose()
    this.tail.dispose()
    this.head = null
  }
}
