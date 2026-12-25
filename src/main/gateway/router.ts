import { RolesSchema, type ModelRole, type Roles } from '../../shared/roles'
import type { ChainStep } from '../../shared/providers'
import type { DocStore } from './key-store'

/** Picks the models for a call. Read on every call, so a change in Settings applies at once. */
export class Router {
  private roles: Roles = { escalateAfter: 0 }

  constructor(private file: DocStore) {}

  async load(): Promise<void> {
    try {
      const raw = await this.file.read()
      if (raw) this.roles = RolesSchema.parse(JSON.parse(raw))
    } catch {
      // unreadable file: every role uses the default model
    }
  }

  get(): Roles {
    return this.roles
  }

  async set(input: unknown): Promise<Roles> {
    this.roles = RolesSchema.parse(input)
    await this.file.write(JSON.stringify(this.roles, null, 2))
    return this.roles
  }

  /** The role's model first, then the usual chain as its fallback. */
  chain(role: ModelRole, base: ChainStep[]): ChainStep[] {
    const step = this.roles[role]
    if (!step) return base
    return [step, ...base.filter((b) => b.provider !== step.provider || b.model !== step.model)]
  }

  /** Whether the strong model should take over after this many failed rounds. */
  escalate(failedRounds: number): boolean {
    const after = this.roles.escalateAfter
    return !!this.roles.strong && after > 0 && failedRounds >= after
  }
}
