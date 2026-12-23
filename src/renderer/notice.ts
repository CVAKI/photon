export type NoticeView =
  /** "Memory used: [mem:1] text · Last chat: title" as a short label with details to open. */
  | { kind: 'memory-used'; label: string; items: string[] }
  | { kind: 'memory'; text: string }
  | { kind: 'web'; text: string }
  | { kind: 'info'; text: string }

/** Reads the plain notice lines of the agent into something the chat can draw with care. */
export function describeNotice(text: string): NoticeView {
  if (/^Memory used:/.test(text) || /^Last chat:/.test(text)) {
    const parts = text.split(' · ').map((p) => p.trim())
    const notes = parts
      .filter((p) => /^Memory used:/.test(p) || /^\[mem:\d+\]/.test(p))
      .map((p) =>
        p
          .replace(/^Memory used:\s*/, '')
          .replace(/^\[mem:\d+\]\s*/, '')
          .replace(/\.{2,}$/, '…')
      )
    const last = parts.find((p) => /^Last chat:/.test(p))?.replace(/^Last chat:\s*/, '')
    const label: string[] = []
    if (notes.length)
      label.push(notes.length === 1 ? 'Used 1 memory' : `Used ${notes.length} memories`)
    if (last) label.push('continued from last chat')
    const items = [...notes, ...(last ? [`Last chat: ${last}`] : [])]
    const joined = label.join(' · ')
    return { kind: 'memory-used', label: joined.charAt(0).toUpperCase() + joined.slice(1), items }
  }
  if (/^Memory\b/.test(text))
    return {
      kind: 'memory',
      text: text.replace(/^Memory:?\s*/, '').replace(/^./, (c) => c.toUpperCase())
    }
  if (/web/i.test(text) && /search/i.test(text)) return { kind: 'web', text }
  return { kind: 'info', text }
}
