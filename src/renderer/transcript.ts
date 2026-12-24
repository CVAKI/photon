import { AGENT_LABELS } from '@shared/agents'
import type { ChatItem } from './store/chat'

// Plain-text exports so the user can paste a whole chat or terminal into a conversation for inspection.

function fence(body: string): string {
  const runs = body.match(/`+/g) ?? []
  const ticks = '`'.repeat(Math.max(3, ...runs.map((r) => r.length + 1)))
  return `${ticks}\n${body.replace(/\n+$/, '')}\n${ticks}`
}

function prettyArgs(args: string): string {
  try {
    return JSON.stringify(JSON.parse(args), null, 2)
  } catch {
    return args
  }
}

/** The whole agent chat as markdown: messages, tool calls with their arguments and full output, notices, approvals. */
export function chatToText(items: ChatItem[], now: Date = new Date()): string {
  const out: string[] = [`# Phot(γ)n agent chat (${now.toISOString()})`]
  for (const i of items) {
    switch (i.kind) {
      case 'user':
        out.push(`## You\n${i.text}`)
        break
      case 'assistant':
        out.push(`## Agent\n${i.text}${i.streaming ? '\n[still streaming]' : ''}`)
        break
      case 'tool':
        out.push(
          [
            `## Tool: ${i.agent ? `${AGENT_LABELS[i.agent]} · ` : ''}${i.name} [${i.status}]`,
            'Arguments:',
            fence(prettyArgs(i.args)),
            ...(i.output !== undefined ? ['Output:', fence(i.output)] : [])
          ].join('\n')
        )
        break
      case 'notice':
        out.push(`## Notice (${i.tone})\n${i.text}`)
        break
      case 'plan':
        out.push(`## Plan\n${i.steps.map((s, n) => `${n + 1}. ${s}`).join('\n')}`)
        break
      case 'approval':
        out.push(
          `## Approval requested\nAction: ${i.action}\nReason: ${i.reason}\nDecision: ${i.decision ?? 'pending'}`
        )
        break
      case 'verify':
        out.push(
          `## Checks (round ${i.round})\n` +
            i.results
              .map(
                (r) => `### ${r.ok ? 'PASS' : 'FAIL'} ${r.name}: ${r.command}\n${fence(r.summary)}`
              )
              .join('\n\n')
        )
        break
      default: {
        // exhaustiveness: a new ChatItem kind must be handled above, or the export silently drops it
        const _never: never = i
        void _never
      }
    }
  }
  return out.join('\n\n') + '\n'
}

/** The part of xterm's buffer API that we need (so it can be tested without a real terminal). */
export interface BufferLike {
  length: number
  getLine(
    y: number
  ): { isWrapped: boolean; translateToString(trimRight?: boolean): string } | undefined
}

/** Whole scrollback + screen as text. Wrapped rows are joined back into their original line; trailing blanks are dropped. */
export function bufferToText(buf: BufferLike): string {
  const lines: string[] = []
  for (let y = 0; y < buf.length; y++) {
    const line = buf.getLine(y)
    if (!line) continue
    const text = line.translateToString(true)
    if (line.isWrapped && lines.length > 0) lines[lines.length - 1] += text
    else lines.push(text)
  }
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  return lines.join('\n') + (lines.length ? '\n' : '')
}

// Each mounted terminal view registers a reader here; the Copy button asks for the active tab's text.
const readers = new Map<string, () => string>()

export function registerTerminalText(id: string, read: () => string): () => void {
  readers.set(id, read)
  return () => {
    if (readers.get(id) === read) readers.delete(id)
  }
}

export function getTerminalText(id: string): string | undefined {
  return readers.get(id)?.()
}

// The same for the Clear button.
const clearers = new Map<string, () => void>()

export function registerTerminalClear(id: string, clear: () => void): () => void {
  clearers.set(id, clear)
  return () => {
    if (clearers.get(id) === clear) clearers.delete(id)
  }
}

export function clearTerminal(id: string): void {
  clearers.get(id)?.()
}

/** Copies to the clipboard; falls back to a hidden textarea when the async API is refused. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand('copy')
      ta.remove()
      return ok
    } catch {
      return false
    }
  }
}
