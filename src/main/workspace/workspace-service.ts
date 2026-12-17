import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, parse, resolve } from 'node:path'
import type { WorkspaceInfo } from '@shared/workspace'
import { resolveInside } from './path-jail'

function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/** The agent's working folder and the extra folders its file tools may use. Saved between sessions. */
export class WorkspaceService {
  private current: string
  private extra: string[] = []

  constructor(
    private settingsFile: string,
    defaultFolder: string,
    private override?: string
  ) {
    let saved: { workspace?: unknown; allowed?: unknown } = {}
    try {
      saved = JSON.parse(readFileSync(settingsFile, 'utf8')) as typeof saved
    } catch {
      // first run, or a damaged file: start from the default
    }
    if (Array.isArray(saved.allowed))
      this.extra = saved.allowed.filter((p): p is string => typeof p === 'string')
    const wanted = override || (typeof saved.workspace === 'string' ? saved.workspace : '')
    this.current = wanted && isFolder(wanted) ? resolve(wanted) : resolve(defaultFolder)
    mkdirSync(this.current, { recursive: true })
  }

  root(): string {
    return this.current
  }

  roots(): string[] {
    return [this.current, ...this.extra.filter(isFolder)]
  }

  info(): WorkspaceInfo {
    return { root: this.current, allowed: [...this.extra], locked: !!this.override }
  }

  resolve(path: string): string {
    return resolveInside(this.roots(), path, this.current)
  }

  setRoot(folder: string): void {
    this.current = this.check(folder)
    this.save()
  }

  addAllowed(folder: string): void {
    const full = this.check(folder)
    if (!this.extra.includes(full)) this.extra.push(full)
    this.save()
  }

  removeAllowed(folder: string): void {
    this.extra = this.extra.filter((p) => p !== folder)
    this.save()
  }

  private check(folder: string): string {
    const full = resolve(folder)
    if (!isFolder(full)) throw new Error('That folder does not exist.')
    if (parse(full).root === full) throw new Error('A whole drive cannot be used. Pick a folder.')
    return full
  }

  private save(): void {
    mkdirSync(dirname(this.settingsFile), { recursive: true })
    writeFileSync(
      this.settingsFile,
      JSON.stringify({ workspace: this.current, allowed: this.extra }, null, 2)
    )
  }
}
