// Messages the app itself adds to the chat with the "user" role. The person never typed them.

export const NUDGE =
  'You stopped without a reply or a tool call. If the task is not finished, continue now with the next tool call. If it is finished, give your final answer.'

export const WEB_NUDGE =
  "You said you do not know or are not sure. Do not guess. If this is about a public fact, something recent, or a tool, library or product, call web_search now with a short query, read the best page with fetch_url if the snippets are not enough, then answer from what you read and list the URLs you used. If the question is about the user's own files, project or preferences, do not search the web: say what you checked and what is missing. If web_search fails, say so plainly."

/** One line of a restored chat. A tool call has a null content when the app closed before it finished. */
export type RestoredEntry =
  | { role: 'user' | 'assistant'; content: string }
  | { role: 'tool'; name: string; args: string; content: string | null; ms: number }

export const PLAN_NUDGE =
  'Do not call any tool. Reply now with only the numbered plan, one step per line.'
