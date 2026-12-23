/** WO-013 Part B: the specialists the main agent can hand work to. */
export const AGENT_IDS = ['coder', 'terminal', 'researcher', 'hunter'] as const
export type AgentId = (typeof AGENT_IDS)[number]

export const AGENT_LABELS: Record<AgentId, string> = {
  coder: 'Coder',
  terminal: 'Terminal Operator',
  researcher: 'Researcher',
  hunter: 'Tool-Hunter'
}
