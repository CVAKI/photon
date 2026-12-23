import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { InstalledTool } from '@shared/tools'

interface Doc {
  version: 1
  tools: InstalledTool[]
  githubTokenEnc?: string
}

/** The tool registry (FR-TOOLS-3): a small JSON file, written atomically. */
export class ToolRegistry {
  private doc: Doc = { version: 1, tools: [] }

  constructor(private file: string) {
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8')) as Doc
      if (raw && Array.isArray(raw.tools)) this.doc = { ...raw, version: 1 }
    } catch {
      // first run, or an unreadable file: start empty
    }
  }

  private save(): void {
    mkdirSync(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify(this.doc, null, 2), 'utf8')
    renameSync(tmp, this.file)
  }

  list(): InstalledTool[] {
    return [...this.doc.tools].sort((a, b) => b.installedAt - a.installedAt)
  }

  find(source: string, name: string): InstalledTool | undefined {
    return this.doc.tools.find(
      (t) => t.source === source && t.name.toLowerCase() === name.toLowerCase()
    )
  }

  get(id: string): InstalledTool | undefined {
    return this.doc.tools.find((t) => t.id === id)
  }

  /** Adds, or replaces the entry for the same source and name. */
  put(tool: InstalledTool): void {
    this.doc.tools = [
      ...this.doc.tools.filter(
        (t) => !(t.source === tool.source && t.name.toLowerCase() === tool.name.toLowerCase())
      ),
      tool
    ]
    this.save()
  }

  remove(id: string): boolean {
    const n = this.doc.tools.length
    this.doc.tools = this.doc.tools.filter((t) => t.id !== id)
    if (this.doc.tools.length === n) return false
    this.save()
    return true
  }

  githubTokenEnc(): string | undefined {
    return this.doc.githubTokenEnc
  }

  setGithubTokenEnc(enc: string | undefined): void {
    if (enc) this.doc.githubTokenEnc = enc
    else delete this.doc.githubTokenEnc
    this.save()
  }

  exists(): boolean {
    return existsSync(this.file)
  }
}
