export type HandoffResult = 'done' | 'cannot' | 'timeout' | 'stopped'

const REPLY: Record<HandoffResult, string> = {
  done: 'The user finished. Call web_read to see the page now.',
  cannot: 'The user cannot do this. Find another way or stop.',
  timeout: 'The user did not answer in time. Stop and say what is still needed.',
  stopped: 'Cancelled: the user pressed Stop or closed the view.'
}

/** WO-031: one wait for the user at a time. */
export class Handoff {
  instruction = ''
  private finish?: (r: HandoffResult) => void

  get active(): boolean {
    return !!this.finish
  }

  start(instruction: string, changed: () => void, ms = 10 * 60_000): Promise<string> {
    this.end('stopped')
    this.instruction = instruction
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.end('timeout'), ms)
      this.finish = (r) => {
        clearTimeout(timer)
        this.finish = undefined
        this.instruction = ''
        changed()
        resolve(REPLY[r])
      }
      changed()
    })
  }

  end(result: HandoffResult): void {
    this.finish?.(result)
  }
}

/** Query values from an address, as written and decoded: what a GET form puts there stays private. */
export function typedValues(url: string): string[] {
  const { search, hash, searchParams } = new URL(url)
  const raw = `${search.slice(1)}&${hash.slice(1)}`.split('&').map((p) => p.split('=')[1] ?? '')
  return [...new Set([...raw, ...searchParams.values()])].filter((v) => v.length > 2)
}

/** Hides what was typed, and any address field that is named like a secret. */
export function hidePrivate(text: string, typed: string[]): string {
  return typed
    .reduce((out, v) => out.split(v).join('[private]'), text)
    .replace(
      /([?&#][\w.-]*(?:pass|pwd|otp|pin|cvv|card|token|secret|code)[\w.-]*=)[^&#\s"'[\]:]+/gi,
      '$1[private]'
    )
}
