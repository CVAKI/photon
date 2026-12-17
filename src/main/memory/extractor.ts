import { MEMORY_KINDS, type MemoryKind } from '@shared/memory'

export interface Learned {
  summary: string
  memories: { kind: MemoryKind; content: string }[]
}

export const EXTRACT_PROMPT = `You keep a long-term memory for the user and notes on this chat so it can be continued later. Reply with only JSON: {"summary": "...", "memories": [...]}.
"summary": the notes on this chat so far, so that a new chat could continue the work: the goal, decisions made, files changed, and what is still open. Plain text, at most 120 words. Start from the PREVIOUS SUMMARY, if there is one, and add this exchange.
"memories": at most 5 items, each {"kind": "fact" | "decision" | "preference" | "project" | "note", "content": "one short sentence about the user"}. List anything the USER stated that is worth remembering in later chats: facts about them or their setup, preferences, tools or services they use or avoid, decisions, and project details. A plain statement such as "I deploy to Railway" or "my database is Postgres" counts. Skip only one-off requests, the assistant's own advice, and secrets such as keys or passwords. Use [] if the user stated nothing lasting.`

const goodMemories = (list: unknown): Learned['memories'] =>
  Array.isArray(list)
    ? list
        .filter(
          (x): x is { kind: MemoryKind; content: string } =>
            !!x && typeof x.content === 'string' && MEMORY_KINDS.includes(x.kind)
        )
        .slice(0, 5)
    : []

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
  if (start < 0 || end < start) return null
  try {
    return { summary: '', memories: goodMemories(JSON.parse(reply.slice(start, end + 1))) }
  } catch {
    return null
  }
}

export const parseExtraction = (reply: string): Learned['memories'] =>
  parseLearning(reply)?.memories ?? []
