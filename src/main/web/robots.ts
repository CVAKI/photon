const AGENT = 'photon'

interface Rule {
  allow: boolean
  pattern: string
}

const toRegex = (pattern: string): RegExp => {
  const end = pattern.endsWith('$')
  const body = (end ? pattern.slice(0, -1) : pattern)
    .split('*')
    .map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*')
  return new RegExp(`^${body}${end ? '$' : ''}`)
}

/** Whether robots.txt lets this agent read a path. The longest matching rule wins, Allow beats Disallow. */
export function robotsAllows(robots: string, path: string): boolean {
  const groups: { agents: string[]; rules: Rule[] }[] = []
  let cur: { agents: string[]; rules: Rule[] } | null = null
  let lastWasAgent = false
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim()
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line)
    if (!m) continue
    const key = m[1]!.toLowerCase()
    const value = m[2]!.trim()
    if (key === 'user-agent') {
      if (!cur || !lastWasAgent) {
        cur = { agents: [], rules: [] }
        groups.push(cur)
      }
      cur.agents.push(value.toLowerCase())
      lastWasAgent = true
      continue
    }
    lastWasAgent = false
    if (cur && (key === 'allow' || key === 'disallow') && value)
      cur.rules.push({ allow: key === 'allow', pattern: value })
  }
  const group =
    groups.find((g) => g.agents.some((a) => a !== '*' && AGENT.includes(a))) ??
    groups.find((g) => g.agents.includes('*'))
  if (!group) return true
  let best: { len: number; allow: boolean } | null = null
  for (const r of group.rules)
    if (toRegex(r.pattern).test(path)) {
      const len = r.pattern.length
      if (!best || len > best.len || (len === best.len && r.allow)) best = { len, allow: r.allow }
    }
  return best ? best.allow : true
}
