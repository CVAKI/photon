/** WO-018: how far a turn may go. normal: as the safety mode says. plan: read only. review: every change waits. */
export type WorkMode = 'normal' | 'plan' | 'review' | 'loop'

export const PLAN_TOOLS = [
  'read_file',
  'list_dir',
  'search_files',
  'find_symbol',
  'list_symbols',
  'find_references',
  'read_terminal',
  'web_search',
  'fetch_url',
  'load_skill'
]

export const PLAN_NOTE =
  'PLAN MODE. Do not change anything and do not run commands; you only have tools that read. Look at what you need, then answer with a short numbered list of the steps you would take, one step per line, starting at column one. Do not say any step is done.'

/** The top-level numbered lines of a plan, each with the indented lines under it. */
// wo-21 test
export function planSteps(text: string): string[] {
  const steps: string[] = []
  let open = false
  for (const line of text.split(/\r?\n/)) {
    const top = /^\d+[.)]\s+(.+)$/.exec(line)
    if (top) {
      steps.push(top[1]!)
      open = true
    } else if (open && /^\s+(?!\d+[.)])\S/.test(line)) {
      steps[steps.length - 1] += ' ' + line.trim()
    } else if (line.trim()) open = false
  }
  return steps.map((t) => t.replace(/\*\*/g, '').trim())
}

export function planPrompt(steps: string[]): string {
  return `Carry out this approved plan, in order, and nothing else:\n${steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`
}

/** A small line diff: what is common at the start and end is trimmed to two lines of context. */
export function lineDiff(before: string, after: string, max = 200): string {
  const a = before ? before.split(/\r?\n/) : []
  const b = after ? after.split(/\r?\n/) : []
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let end = 0
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end++
  const out = [
    ...a.slice(Math.max(0, start - 2), start).map((l) => '  ' + l),
    ...a.slice(start, a.length - end).map((l) => '- ' + l),
    ...b.slice(start, b.length - end).map((l) => '+ ' + l),
    ...a.slice(a.length - end, a.length - end + 2).map((l) => '  ' + l)
  ]
  const more = out.length - max
  return (more > 0 ? [...out.slice(0, max), `… ${more} more lines not shown`] : out).join('\n')
}
