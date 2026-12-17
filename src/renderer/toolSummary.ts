import type { ChatItem } from './store/chat'

export type ToolItem = Extract<ChatItem, { kind: 'tool' }>

/** [what it did once, singular noun, plural noun] */
const WORDS: Record<string, [string, string, string]> = {
  run_command: ['Ran', 'command', 'commands'],
  read_file: ['Read', 'file', 'files'],
  write_file: ['Wrote', 'file', 'files'],
  edit_file: ['Edited', 'file', 'files'],
  delete_file: ['Deleted', 'file', 'files'],
  list_dir: ['Listed', 'folder', 'folders'],
  search_files: ['Searched', 'folder', 'folders'],
  load_skill: ['Loaded', 'skill', 'skills'],
  create_skill: ['Created', 'skill', 'skills']
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

/** "Ran a command", "Read a file": the label of one tool call. */
export function rowLabel(name: string): string {
  const w = WORDS[name]
  return w ? `${w[0]} a ${w[1]}` : name
}

/** "Ran 2 commands, read 3 files": what a group of tool calls did. */
export function summarize(items: { name: string }[]): string {
  const counts = new Map<string, number>()
  for (const i of items) counts.set(i.name, (counts.get(i.name) ?? 0) + 1)
  const parts = [...counts].map(([name, n]) => {
    const w = WORDS[name]
    if (!w) return n === 1 ? `used ${name}` : `used ${name} ×${n}`
    return n === 1 ? `${w[0].toLowerCase()} a ${w[1]}` : `${w[0].toLowerCase()} ${n} ${w[2]}`
  })
  const shown = parts.slice(0, 3).join(', ')
  return cap(parts.length > 3 ? `${shown} +${parts.length - 3} more` : shown)
}

/** The part of the arguments worth showing in a collapsed row: the command, path, query or name. */
export function preview(args: string): string {
  try {
    const a: unknown = JSON.parse(args)
    if (!a || typeof a !== 'object') return ''
    const o = a as Record<string, unknown>
    const v = o['command'] ?? o['path'] ?? o['query'] ?? o['name'] ?? o['tool']
    if (typeof v !== 'string') return ''
    const one = v.split('\n')[0]!.trim()
    // long paths: keep the end, it is the part that tells files apart
    const short = /[\\/]/.test(one) && one.length > 56 ? `…${one.slice(-54)}` : one
    return short.length > 80 ? `${short.slice(0, 78)}…` : short
  } catch {
    return ''
  }
}

/** The chat items, with each run of consecutive tool calls turned into one array. */
export function groupTools(items: ChatItem[]): (ChatItem | ToolItem[])[] {
  const out: (ChatItem | ToolItem[])[] = []
  for (const i of items) {
    const last = out[out.length - 1]
    if (i.kind !== 'tool') out.push(i)
    else if (Array.isArray(last)) last.push(i)
    else out.push([i])
  }
  return out
}
