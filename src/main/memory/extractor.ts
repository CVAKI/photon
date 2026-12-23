import { MEMORY_KINDS, type MemoryKind } from '@shared/memory'

export interface Learned {
  summary: string
  memories: { kind: MemoryKind; content: string }[]
}

export const EXTRACT_PROMPT = `You keep a long-term memory for the user and notes on this chat so it can be continued later. Reply with only JSON: {"summary": "...", "memories": [...]}.
"summary": the notes on this chat so far, so that a new chat could continue the work: the goal, decisions made, files changed, and what is still open. Plain text, at most 120 words. Start from the PREVIOUS SUMMARY, if there is one, and add this exchange.
"memories": at most 5 items, each {"kind": "fact" | "decision" | "preference" | "project" | "note", "content": "one short sentence about the user"}. List anything the USER stated that is worth remembering in later chats: facts about them or their setup, preferences, tools or services they use or avoid, decisions, and project details. A plain statement such as "I deploy to Railway" or "my database is Postgres" counts. Skip one-off requests, the assistant's own advice, errors, blocked commands, what the assistant or the app can or cannot do, and secrets such as keys or passwords. Every memory must come from something the USER said about themselves or their work. Use [] if the user stated nothing lasting.`

const goodMemories = (list: unknown): Learned['memories'] =>
  Array.isArray(list)
    ? list
        .filter(
          (x): x is { kind: MemoryKind; content: string } =>
            !!x && typeof x.content === 'string' && MEMORY_KINDS.includes(x.kind)
        )
        .slice(0, 5)
    : []

/** A short extra instruction for the second try: a small reply is less likely to be cut off. */
export const EXTRACT_RETRY_NOTE =
  'IMPORTANT: your last reply was cut off or unreadable. Reply again with ONLY the JSON object, a "summary" of at most 60 words and at most 3 memories.'

/**
 * A reply cut off in the middle ({"summary": "Goal: Generate a ...) cannot be parsed. Salvage what is complete:
 * a summary that ends before the cut is kept as it is, a cut one is trimmed to its last whole sentence or word,
 * and every memory object that was closed is kept.
 */
export function salvageLearning(reply: string): Learned | null {
  const sm = /"summary"\s*:\s*"((?:[^"\\]|\\.)*)("?)/.exec(reply)
  let summary = ''
  if (sm) {
    const raw = sm[1]!
    let text = raw
    try {
      text = JSON.parse(`"${raw.replace(/\\$/, '')}"`) as string
    } catch {
      // keep the raw text
    }
    if (!sm[2]) {
      // cut off inside the string: end at the last sentence, else the last whole word
      const sentence = text.slice(0, Math.max(text.lastIndexOf('. '), text.lastIndexOf('.')) + 1)
      text = sentence.length > 40 ? sentence : text.replace(/\s+\S*$/, '')
    }
    summary = text.trim()
  }
  const memories: Learned['memories'] = []
  for (const m of reply.matchAll(
    /\{\s*"kind"\s*:\s*"([a-z]+)"\s*,\s*"content"\s*:\s*"((?:[^"\\]|\\.)*)"\s*\}/g
  )) {
    try {
      const content = JSON.parse(`"${m[2]}"`) as string
      const kind = m[1] as MemoryKind
      if (MEMORY_KINDS.includes(kind) && content.trim()) memories.push({ kind, content })
    } catch {
      // skip a broken one
    }
  }
  if (!summary && !memories.length) return null
  return { summary, memories: memories.slice(0, 5) }
}

/** Reads the model's reply: the {summary, memories} object, or a bare list of memories. */
export function parseLearning(reply: string): Learned | null {
  const open = reply.indexOf('{')
  const close = reply.lastIndexOf('}')
  if (open >= 0 && close > open) {
    try {
      const o: unknown = JSON.parse(reply.slice(open, close + 1))
      if (o && typeof o === 'object' && ('summary' in o || 'memories' in o)) {
        const x = o as { summary?: unknown; memories?: unknown }
        return {
          summary: typeof x.summary === 'string' ? x.summary.trim() : '',
          memories: goodMemories(x.memories)
        }
      }
    } catch {
      // maybe a bare list instead
    }
  }
  const start = reply.indexOf('[')
  const end = reply.lastIndexOf(']')
  if (start >= 0 && end > start && !(open >= 0 && start > open)) {
    try {
      return { summary: '', memories: goodMemories(JSON.parse(reply.slice(start, end + 1))) }
    } catch {
      // fall through to the salvage below
    }
  }
  return salvageLearning(reply)
}

export const parseExtraction = (reply: string): Learned['memories'] =>
  parseLearning(reply)?.memories ?? []
