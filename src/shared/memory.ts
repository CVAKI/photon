export const MEMORY_KINDS = ['fact', 'decision', 'preference', 'project', 'note'] as const
export type MemoryKind = (typeof MEMORY_KINDS)[number]

export interface MemoryItem {
  id: number
  kind: MemoryKind
  content: string
  updatedAt: number
}

export interface MemorySettings {
  /** Off = nothing is read from or written to memory. */
  enabled: boolean
  /** Learn from each finished turn. Costs one extra model request per turn. */
  autoExtract: boolean
}

/** A past chat with its running summary, so a new chat can continue where it stopped. */
export interface SessionNote {
  id: string
  title: string
  summary: string
  updatedAt: number
}

export interface MemoryState {
  settings: MemorySettings
  items: MemoryItem[]
  /** Recent chats that have a summary, newest first. */
  sessions: SessionNote[]
  /** True when a local Ollama embedding model answers, so search also matches by meaning. */
  semantic: boolean
}
