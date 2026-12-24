import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { ChainStep, ModelInfo, ProviderId, Strategy } from '@shared/providers'

/** Encrypts secrets at rest. The real one wraps Electron's safeStorage (Windows DPAPI). */
export interface Secrets {
  available(): Promise<boolean>
  encrypt(plain: string): Promise<string>
  decrypt(enc: string): Promise<string>
}

/** One JSON document on disk (or in memory for tests). */
export interface DocStore {
  read(): Promise<string | null>
  write(data: string): Promise<void>
}

export interface StoredKey {
  id: string
  provider: ProviderId
  label: string
  /** Encrypted key, base64. The plain key is never written to disk. */
  enc: string
  last4: string
  createdAt: number
  /** Optional token budget (WO-006). */
  budget?: number
}

export interface StoreData {
  version: 1
  keys: StoredKey[]
  models: Partial<Record<ProviderId, { fetchedAt: number; models: ModelInfo[] }>>
  defaults: Partial<Record<ProviderId, string>>
  /** Fallback chain (WO-006): who answers when the first choice cannot. */
  chain: ChainStep[]
  strategy: Strategy
  /** The provider whose default model was chosen last: who answers when the fallback chain is empty. */
  active?: ProviderId
}

const EMPTY: StoreData = {
  version: 1,
  keys: [],
  models: {},
  defaults: {},
  chain: [],
  strategy: 'failover'
}

export class KeyStore {
  private data: StoreData = structuredClone(EMPTY)
  private loaded = false
  private writing: Promise<void> = Promise.resolve()

  constructor(
    private file: DocStore,
    readonly secrets: Secrets
  ) {}

  async load(): Promise<StoreData> {
    if (this.loaded) return this.data
    try {
      const raw = await this.file.read()
      if (raw) {
        const j = JSON.parse(raw) as Partial<StoreData>
        this.data = { ...structuredClone(EMPTY), ...j, version: 1 }
      }
    } catch {
      // unreadable file: start empty rather than crash; the next save rewrites it
      this.data = structuredClone(EMPTY)
    }
    this.loaded = true
    return this.data
  }

  /** Writes are queued so two quick changes cannot overwrite each other. */
  async save(): Promise<void> {
    const snapshot = JSON.stringify(this.data, null, 2)
    this.writing = this.writing.then(() => this.file.write(snapshot))
    await this.writing
  }

  get state(): StoreData {
    return this.data
  }
}

/** JSON file with an atomic replace (write a temp file, then rename over the real one). */
export class JsonFile implements DocStore {
  constructor(private path: string) {}

  async read(): Promise<string | null> {
    try {
      return await readFile(this.path, 'utf8')
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw e
    }
  }

  async write(data: string): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true })
    const tmp = `${this.path}.${randomBytes(4).toString('hex')}.tmp`
    await writeFile(tmp, data, { encoding: 'utf8', mode: 0o600 })
    await rename(tmp, this.path)
  }
}
