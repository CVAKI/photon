/** The agent's name, shown in the chat header and the welcome screen. */
export const AGENT_NAME = 'Photon'

/** "Good morning" / "Good afternoon" / "Good evening", from the local hour. */
export function greeting(now: Date = new Date()): string {
  const h = now.getHours()
  if (h >= 5 && h < 12) return 'Good morning'
  if (h >= 12 && h < 17) return 'Good afternoon'
  return 'Good evening'
}

export const WELCOME_LINE = `I'm ${AGENT_NAME}. What are we building today?`

export const SUGGESTIONS = [
  'Review the code in this workspace.',
  'Create hello.js that prints hi, then run it.',
  'Find why the tests fail and fix it.'
]
