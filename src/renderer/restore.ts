import { NUDGE, PLAN_NUDGE, WEB_NUDGE, type RestoredEntry } from '../shared/internal-messages'
import type { ChatItem } from './store/chat'

const HEADER = /^\[Verification, round (\d+) of \d+\]\n/
const RESULT = /^(PASS|FAIL) — (.+?): (.+)$/gm

/** A saved verification report, turned back into the checks card it was shown as. */
function checksCard(text: string, id: string): ChatItem | null {
  const head = HEADER.exec(text)
  if (!head) return null
  // the last paragraph is the instruction to the model
  const body = text.slice(head[0].length, text.lastIndexOf('\n\n'))
  const marks = [...body.matchAll(RESULT)]
  if (!marks.length) return null
  const results = marks.map((m, n) => ({
    ok: m[1] === 'PASS',
    name: m[2] ?? '',
    command: m[3] ?? '',
    summary: body.slice(m.index + m[0].length, marks[n + 1]?.index ?? body.length).trim()
  }))
  return { kind: 'verify', id, round: Number(head[1]), results }
}

export function restoredItems(msgs: RestoredEntry[], nextId: () => string): ChatItem[] {
  return msgs.flatMap((m): ChatItem[] => {
    if (m.role === 'tool') {
      // success is not saved, so it is read from the result text
      const failed =
        m.content === null ||
        /^(Error|Cancelled|Not run|Blocked|Denied|\[exit code [1-9])/.test(m.content)
      return [
        {
          kind: 'tool',
          id: nextId(),
          name: m.name,
          args: m.args,
          status: failed ? 'error' : 'ok',
          output: m.content ?? 'The app closed before this finished.',
          startedAt: 0,
          endedAt: m.ms
        }
      ]
    }
    if (m.role === 'assistant')
      return [{ kind: 'assistant', id: nextId(), text: m.content, streaming: false }]
    if (m.content.startsWith('[Loop review')) return []
    if (m.content === NUDGE || m.content === PLAN_NUDGE || m.content === WEB_NUDGE) return []
    return [checksCard(m.content, nextId()) ?? { kind: 'user', id: nextId(), text: m.content }]
  })
}
