import { WEB_NUDGE } from '../../shared/internal-messages'
/**
 * Does a plain answer admit that the model does not know, is not sure, or cannot check something
 * current? Then the app sends it to the web once. Deliberately narrow: a wrong match only costs
 * one extra search, but a model that sounds sure while guessing cannot be caught by words anyway,
 * so the system prompt also tells it to search first for anything it is not certain about.
 */
const UNSURE = [
  /\bi\s+(?:do\s*n[o']t|don[’']?t|cannot|can[’']?t|can\s*not)\s+(?:really\s+)?(?:know|have\s+(?:any\s+|reliable\s+|specific\s+|enough\s+)?(?:information|info|data|details|knowledge)|verify|confirm|be\s+sure|say\s+for\s+sure)/i,
  /\bi(?:[’']m|\s+am)\s+(?:not\s+(?:sure|certain|aware)|unsure|unable\s+to\s+(?:verify|confirm|find))/i,
  /\bi\s+(?:do\s*n[o']t|don[’']?t|cannot|can[’']?t)\s+(?:browse|access\s+the\s+(?:internet|web)|look\s+(?:that|it)\s+up|search\s+the\s+web)/i,
  /\b(?:knowledge|training)\s+(?:cut-?off|cut\s+off)\b/i,
  /\bas\s+of\s+my\s+(?:last\s+)?(?:knowledge|training|update)/i,
  /\bno\s+(?:real-?time|current|up-to-date|live)\s+(?:data|information|access)/i,
  /\bnot\s+(?:familiar\s+with|aware\s+of)\b/i
]

export function soundsUnsure(answer: string): boolean {
  return UNSURE.some((re) => re.test(answer))
}

export { WEB_NUDGE }
