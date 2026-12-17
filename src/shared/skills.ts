export interface SkillInfo {
  /** "global:entry" or "workspace:entry"; entry is the folder or .md file name. */
  id: string
  scope: 'global' | 'workspace'
  name: string
  description: string
  /** Set when the file cannot be used; such a skill is never offered to the agent. */
  error?: string
}

export type SkillResult = { ok: true } | { ok: false; error: string }
