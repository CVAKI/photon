import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  MEMORY_KINDS,
  type MemoryItem,
  type MemoryKind,
  type MemorySettings,
  type SessionNote
} from '@shared/memory'
import type { ChatMessage } from '../gateway/adapters'
import type { Embedder } from './embedder'
import { cosine, ftsQuery, fuse } from './retrieval'
import { SCHEMA } from './schema'

const SECRET =
  /\b(sk-[A-Za-z0-9_-]{12,}|gsk_[A-Za-z0-9]{12,}|gh[pousr]_[A-Za-z0-9]{20,}|AIza[A-Za-z0-9_-]{30,}|xai-[A-Za-z0-9]{20,}|Bearer\s+[A-Za-z0-9._~+/=-]{20,})/g
import type { RestoredEntry } from '../../shared/internal-messages'

export const redact = (text: string): string => text.replace(SECRET, '[secret removed]')

/** Below this a vector hit is noise rather than a match. */
const MIN_SIMILARITY = 0.5

const words = (s: string): Set<string> => new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])

/** Same words, or nearly: not worth storing twice. */
function nearSame(a: string, b: string): boolean {
  const x = words(a)
  const y = words(b)
  const shared = [...x].filter((w) => y.has(w)).length
  return shared / (x.size + y.size - shared || 1) > 0.85
}

/** A "preference" that names a file or a piece of code is a rule for that project, not for every project. */
const namesCode = (text: string): boolean =>
  /\b[\w-]+\.(js|jsx|ts|tsx|json|py|java|kt|css|html|md|ps1|txt)\b|\w\(|`/i.test(text)

const toNote = (r: Record<string, unknown>): SessionNote => ({
  id: String(r['id']),
  title: String(r['title'] ?? ''),
  summary: String(r['summary'] ?? ''),
  updatedAt: Number(r['updated_at'])
})

export class MemoryService {
  private db: DatabaseSync

  constructor(
    file: string,
    private embed: Embedder = async () => null
  ) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
    this.db = new DatabaseSync(file)
    this.db.exec(SCHEMA)
    this.addProjectColumn()
    this.pinProjectRules()
  }

  /** Each note belongs to the folder it was learned in. Notes from older versions get theirs from their chat. */
  private addProjectColumn(): void {
    const columns = this.db.prepare('PRAGMA table_info(memories)').all()
    if (columns.some((c) => c['name'] === 'workspace')) return
    // null = every project. '' = learned in a chat that no longer exists, so no project gets it.
    this.db.exec(`
      ALTER TABLE memories ADD COLUMN workspace TEXT;
      UPDATE memories SET workspace =
        COALESCE((SELECT workspace FROM sessions WHERE sessions.id = memories.source_session), '')
      WHERE source_session IS NOT NULL AND kind != 'preference';
    `)
  }

  /** Moves such preferences, including ones saved earlier, back into the project they came from. */
  private pinProjectRules(): void {
    const rows = this.db
      .prepare(
        "SELECT id, content, source_session FROM memories WHERE kind = 'preference' AND workspace IS NULL AND source_session IS NOT NULL"
      )
      .all()
    for (const r of rows) {
      if (!namesCode(String(r['content']))) continue
      const chat = this.db
        .prepare('SELECT workspace FROM sessions WHERE id = ?')
        .get(String(r['source_session']))
      this.db
        .prepare('UPDATE memories SET workspace = ? WHERE id = ?')
        .run(String(chat?.['workspace'] ?? ''), Number(r['id']))
    }
  }

  /** The notes this folder may see: its own, preferences and the ones typed into the Memory panel. */
  private visibleIn(workspace: string): Set<number> {
    return new Set(
      this.db
        .prepare('SELECT id FROM memories WHERE workspace IS NULL OR workspace = ? COLLATE NOCASE')
        .all(workspace)
        .map((r) => Number(r['id']))
    )
  }

  close(): void {
    this.db.close()
  }

  settings(): MemorySettings {
    const rows = this.db.prepare('SELECT key, value FROM settings').all()
    const map = new Map(rows.map((r) => [String(r['key']), String(r['value'])]))
    return {
      enabled: map.get('memory.enabled') !== '0',
      autoExtract: map.get('memory.autoExtract') === '1'
    }
  }

  setSettings(s: MemorySettings): void {
    const put = this.db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
    put.run('memory.enabled', s.enabled ? '1' : '0')
    put.run('memory.autoExtract', s.autoExtract ? '1' : '0')
  }

  /** Stores one chat message, and its tool calls and results. */
  persist(sessionId: string, m: ChatMessage, workspace: string): void {
    // something was said in the new chat: from now on that one is restored
    if (m.role === 'user') this.db.prepare("DELETE FROM settings WHERE key = 'fresh_chat'").run()
    if (!this.settings().enabled) return
    const now = Date.now()
    const content = redact(m.content)
    this.db
      .prepare(
        `INSERT INTO sessions (id, title, workspace, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at`
      )
      .run(sessionId, content.slice(0, 80), workspace, now, now)
    this.db
      .prepare('INSERT INTO messages (session_id, role, content, created_at) VALUES (?, ?, ?, ?)')
      .run(sessionId, m.role, content, now)
    for (const c of m.toolCalls ?? [])
      this.db
        .prepare(
          'INSERT OR REPLACE INTO tool_calls (id, session_id, name, args, started_at) VALUES (?, ?, ?, ?, ?)'
        )
        .run(`${sessionId}:${c.id}`, sessionId, c.name, redact(JSON.stringify(c.args) ?? ''), now)
    if (m.role === 'tool' && m.toolCallId)
      this.db
        .prepare('UPDATE tool_calls SET result = ?, duration_ms = ? - started_at WHERE id = ?')
        .run(content, now, `${sessionId}:${m.toolCallId}`)
  }

  /** The running summary of one chat, or ''. */
  summaryOf(sessionId: string): string {
    const r = this.db.prepare('SELECT summary FROM sessions WHERE id = ?').get(sessionId)
    return r?.['summary'] ? String(r['summary']) : ''
  }

  /** The user pressed New chat: a restart must not bring the old one back. */
  startFresh(): void {
    this.db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('fresh_chat', '1')").run()
  }

  /** The newest chat from the last two weeks with its readable messages (what you and the agent said), or null. */
  restorable(): { id: string; messages: { role: 'user' | 'assistant'; content: string }[] } | null {
    if (!this.settings().enabled) return null
    if (this.db.prepare("SELECT 1 FROM settings WHERE key = 'fresh_chat'").get()) return null
    const s = this.db
      .prepare(
        'SELECT id FROM sessions WHERE updated_at > ? ORDER BY updated_at DESC, rowid DESC LIMIT 1'
      )
      .get(Date.now() - 14 * 86_400_000)
    if (!s) return null
    const rows = this.db
      .prepare(
        "SELECT role, content FROM messages WHERE session_id = ? AND role IN ('user','assistant') AND content != '' ORDER BY id"
      )
      .all(String(s['id']))
    if (rows.length === 0) return null
    return {
      id: String(s['id']),
      messages: rows.map((r) => ({
        role: r['role'] as 'user' | 'assistant',
        content: String(r['content'])
      }))
    }
  }

  /** What the chat pane shows for a restored chat: the messages with the tool calls between them. */
  restorableView(sessionId: string): RestoredEntry[] {
    const messages = this.db
      .prepare(
        "SELECT role, content, created_at AS at FROM messages WHERE session_id = ? AND role IN ('user','assistant') AND content != '' ORDER BY id"
      )
      .all(sessionId)
      .map((r) => ({
        at: Number(r['at']),
        order: 0,
        entry: { role: r['role'] as 'user' | 'assistant', content: String(r['content']) }
      }))
    const tools = this.db
      .prepare(
        'SELECT name, args, result, started_at AS at, duration_ms AS ms FROM tool_calls WHERE session_id = ? ORDER BY started_at, rowid'
      )
      .all(sessionId)
      .map((r) => ({
        at: Number(r['at']),
        order: 1,
        entry: {
          role: 'tool' as const,
          name: String(r['name']),
          args: String(r['args'] ?? ''),
          content: r['result'] == null ? null : String(r['result']),
          ms: Number(r['ms'] ?? 0)
        }
      }))
    return [...messages, ...tools]
      .sort((a, b) => a.at - b.at || a.order - b.order)
      .map((x) => x.entry)
  }

  /** True once the chat has stored any message. */
  hasMessages(sessionId: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM messages WHERE session_id = ? LIMIT 1').get(sessionId)
  }

  setSummary(sessionId: string, summary: string): void {
    if (!this.settings().enabled) return
    this.db
      .prepare('UPDATE sessions SET summary = ? WHERE id = ?')
      .run(redact(summary.trim()).slice(0, 1500), sessionId)
  }

  /** The newest other chat in this workspace that has a summary and is under two weeks old. */
  lastSession(sessionId: string, workspace: string): SessionNote | null {
    if (!this.settings().enabled) return null
    const r = this.db
      .prepare(
        `SELECT id, title, summary, updated_at FROM sessions
         WHERE id != ? AND workspace = ? AND summary IS NOT NULL AND summary != '' AND updated_at > ?
         ORDER BY updated_at DESC LIMIT 1`
      )
      .get(sessionId, workspace, Date.now() - 14 * 86_400_000)
    return r ? toNote(r) : null
  }

  recentSessions(limit = 10): SessionNote[] {
    return this.db
      .prepare(
        `SELECT id, title, summary, updated_at FROM sessions
         WHERE summary IS NOT NULL AND summary != '' ORDER BY updated_at DESC LIMIT ?`
      )
      .all(limit)
      .map(toNote)
  }

  removeSession(id: string): void {
    this.db.prepare('DELETE FROM sessions WHERE id = ?').run(id)
  }

  list(query = ''): MemoryItem[] {
    const q = query.trim()
    const rows = this.db
      .prepare(
        `SELECT id, kind, content, updated_at FROM memories
         WHERE ? = '' OR instr(lower(content), lower(?)) > 0 ORDER BY updated_at DESC, id DESC`
      )
      .all(q, q)
    return rows.map((r) => ({
      id: Number(r['id']),
      kind: String(r['kind']) as MemoryKind,
      content: String(r['content']),
      updatedAt: Number(r['updated_at'])
    }))
  }

  private async index(id: number, content: string): Promise<void> {
    const v = await this.embed(content)
    if (v)
      this.db
        .prepare('INSERT OR REPLACE INTO memory_vectors (id, vector) VALUES (?, ?)')
        .run(id, new Uint8Array(v.buffer))
  }

  /** Returns the new id, or null when memory is off, the text is empty or it is already known. */
  async add(
    kind: MemoryKind,
    content: string,
    session: string | null = null
  ): Promise<number | null> {
    const text = redact(content.trim()).slice(0, 2000)
    if (!this.settings().enabled || !text || !MEMORY_KINDS.includes(kind)) return null
    const chat = session
      ? this.db.prepare('SELECT workspace FROM sessions WHERE id = ?').get(session)
      : undefined
    const workspace =
      (kind === 'preference' && !namesCode(text)) || !chat?.['workspace']
        ? null
        : String(chat['workspace'])
    // the same words in another project are a different note
    const seen = workspace === null ? null : this.visibleIn(workspace)
    if (this.list().some((m) => (!seen || seen.has(m.id)) && nearSame(m.content, text))) return null
    const now = Date.now()
    const id = Number(
      this.db
        .prepare(
          'INSERT INTO memories (kind, content, source_session, created_at, updated_at, workspace) VALUES (?, ?, ?, ?, ?, ?)'
        )
        .run(kind, text, session, now, now, workspace).lastInsertRowid
    )
    await this.index(id, text)
    return id
  }

  // the panel may edit and delete even while memory is off
  async update(id: number, content: string): Promise<void> {
    const text = redact(content.trim()).slice(0, 2000)
    if (!text) return
    this.db
      .prepare('UPDATE memories SET content = ?, updated_at = ? WHERE id = ?')
      .run(text, Date.now(), id)
    this.db.prepare('DELETE FROM memory_vectors WHERE id = ?').run(id)
    await this.index(id, text)
  }

  remove(id: number): void {
    this.db.prepare('DELETE FROM memories WHERE id = ?').run(id)
    this.db.prepare('DELETE FROM memory_vectors WHERE id = ?').run(id)
  }

  async semantic(): Promise<boolean> {
    return (await this.embed('test')) !== null
  }

  /** The best matches: keyword ranking, fused with meaning ranking when embeddings work. */
  async search(query: string, limit = 5, workspace?: string): Promise<MemoryItem[]> {
    if (!this.settings().enabled) return []
    const match = ftsQuery(query)
    const keyword = match
      ? this.db
          .prepare(
            'SELECT rowid FROM memory_fts WHERE memory_fts MATCH ? ORDER BY bm25(memory_fts)'
          )
          .all(match)
          .map((r) => Number(r['rowid']))
      : []
    const lists = [keyword]
    const q = await this.embed(query)
    if (q) {
      // items saved while the model was unavailable get their vector now
      const missing = this.db
        .prepare(
          'SELECT id, content FROM memories WHERE id NOT IN (SELECT id FROM memory_vectors) LIMIT 100'
        )
        .all()
      for (const r of missing) await this.index(Number(r['id']), String(r['content']))
      lists.push(
        this.db
          .prepare('SELECT id, vector FROM memory_vectors')
          .all()
          .map((r) => {
            const bytes = (r['vector'] as Uint8Array).slice()
            return { id: Number(r['id']), s: cosine(q, new Float32Array(bytes.buffer)) }
          })
          .filter((x) => x.s >= MIN_SIMILARITY)
          .sort((a, b) => b.s - a.s)
          .map((x) => x.id)
      )
    }
    const visible = workspace === undefined ? null : this.visibleIn(workspace)
    const byId = new Map(
      this.list()
        .filter((m) => !visible || visible.has(m.id))
        .map((m) => [m.id, m])
    )
    return fuse(lists)
      .flatMap((id) => byId.get(id) ?? [])
      .slice(0, limit)
  }

  export(format: 'json' | 'md'): string {
    const items = this.list()
    if (format === 'json') return JSON.stringify(items, null, 2)
    const lines = items.map((m) => `- [mem:${m.id}] (${m.kind}) ${m.content.replace(/\s+/g, ' ')}`)
    return `# Photon memory\n\n${lines.join('\n')}\n`
  }
}
