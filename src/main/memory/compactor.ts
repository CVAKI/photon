import type { ChatMessage } from '../gateway/adapters'

const KEEP_TURNS = 10

export const SUMMARY_PROMPT =
  'Summarize this earlier part of a conversation for the agent that continues it: the goal, decisions, files changed, and what is still open. Plain text, at most 250 words.'

/** Rough size: about four characters per token. */
export const estimateTokens = (messages: ChatMessage[]): number =>
  Math.ceil(JSON.stringify(messages).length / 4)

/**
 * Keeps the history under the limit: turns older than the latest ten become a summary, and if that is
 * not enough, long tool results before the latest two turns are shortened. Returns null if unchanged.
 */
export async function compact(
  history: ChatMessage[],
  limit: number,
  summarize: (transcript: string) => Promise<string>
): Promise<ChatMessage[] | null> {
  if (estimateTokens(history) <= limit) return null
  let out = history
  const starts = history.flatMap((m, i) => (m.role === 'user' ? [i] : []))
  if (starts.length > KEEP_TURNS) {
    const cut = starts[starts.length - KEEP_TURNS]!
    const transcript = history
      .slice(0, cut)
      .map((m) => `${m.role}: ${m.content.slice(0, 1000)}`)
      .join('\n')
      .slice(-24_000)
    const summary = (await summarize(transcript)).trim()
    if (summary) {
      const [first, ...rest] = history.slice(cut)
      // joined to the first kept message, so user and assistant still take turns
      out = [
        {
          ...first!,
          content: `[Summary of the earlier conversation]\n${summary}\n\n[Latest messages]\n${first!.content}`
        },
        ...rest
      ]
    }
  }
  if (estimateTokens(out) > limit) {
    const users = out.flatMap((m, i) => (m.role === 'user' ? [i] : []))
    const recent = users[users.length - 2] ?? 0
    out = out.map((m, i) =>
      i < recent && m.role === 'tool' && m.content.length > 600
        ? { ...m, content: `${m.content.slice(0, 500)}\n[… shortened …]` }
        : m
    )
  }
  return out
}
