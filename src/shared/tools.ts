/** WO-012: finding and installing tools. Shared by the agent tools, the IPC layer and the Tools panel. */

export const TOOL_SOURCES = ['github', 'npm', 'pypi', 'winget'] as const
export type ToolSource = (typeof TOOL_SOURCES)[number]

/** One thing find_tool found, with the evidence the user (and the agent) judge it by. */
export interface Candidate {
  source: ToolSource
  /** What install_tool takes: npm/pypi package name, winget Id, GitHub "owner/repo". */
  name: string
  version?: string
  description: string
  url: string
  stars?: number
  /** npm: last month. PyPI does not publish counts here. */
  downloads?: number
  license?: string
  /** ISO date of the last release or push. */
  updated?: string
  sizeKb?: number
  archived?: boolean
  deprecated?: boolean
  /** winget: the other release branches of the same package, folded into this one. */
  alsoIds?: string[]
  /** Plain-words warnings about fit (wrong direction, other operating system). */
  notes?: string[]
  /** 0-100, only meaningful against the other candidates of the same search. */
  score: number
}

export interface InstalledTool {
  id: string
  source: ToolSource
  name: string
  version: string
  installedAt: number
  /** The folder Photon made for it (inside the tools folder), or the winget Id's own location is unknown. */
  dir: string
  /** How to start it, when known (a .cmd/.exe path, or the folder for a library / repo). */
  run?: string
  /** One sentence on how to use it: a command, a library to import, source code to build, or a program. */
  usage?: string
  verified: boolean
  verifyNote: string
  url?: string
  license?: string
  /** winget installs live outside Photon's folder; uninstalling goes through winget. */
  systemWide?: boolean
}

export interface ToolsState {
  folder: string
  tools: InstalledTool[]
  githubToken: boolean
}

export type ToolsResult = { ok: true; note?: string } | { ok: false; error: string }
