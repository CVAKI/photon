import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { ApprovalMode, AuditDecision, AuditEntry, Tier } from '@shared/safety'
import { redact } from '../memory/memory-service'

const KEEP = 5000

export interface AuditQuery {
  limit?: number
  decision?: AuditDecision
  text?: string
}

/**
 * The audit log: every tool call with the risk tier and what was decided. It lives in the same SQLite file as the
 * memory (table audit_log, made in WO-010) and only ever grows by one row per call; the newest 5000 are kept.
 */
export class AuditLog {
  private db: DatabaseSync

  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
    this.db = new DatabaseSync(file)
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000;')
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, session_id TEXT, action TEXT, risk TEXT, decision TEXT, detail TEXT)'
    )
    const have = new Set(
      this.db
        .prepare('PRAGMA table_info(audit_log)')
        .all()
        .map((c) => String(c['name']))
    )
    for (const [col, type] of [
      ['tool', 'TEXT'],
      ['category', 'TEXT'],
      ['mode', 'TEXT'],
      ['ok', 'INTEGER']
    ] as const)
      if (!have.has(col)) this.db.exec(`ALTER TABLE audit_log ADD COLUMN ${col} ${type}`)
  }

  close(): void {
    this.db.close()
  }

  record(e: Omit<AuditEntry, 'id'>): number {
    const r = this.db
      .prepare(
        'INSERT INTO audit_log (at, action, risk, decision, detail, tool, category, mode, ok) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        e.at,
        redact(e.action).slice(0, 4000),
        e.tier,
        e.decision,
        redact(e.detail).slice(0, 1000),
        e.tool,
        e.category,
        e.mode,
        e.ok === null ? null : e.ok ? 1 : 0
      )
    const id = Number(r.lastInsertRowid)
    if (id % 200 === 0) this.prune()
    return id
  }

  /** Fills in what happened after the call, and the decision when it was made outside the gate (a dialog). */
  finish(id: number, patch: { ok: boolean; decision?: AuditDecision; detail?: string }): void {
    this.db
      .prepare(
        'UPDATE audit_log SET ok = ?, decision = COALESCE(?, decision), detail = COALESCE(?, detail) WHERE id = ?'
      )
      .run(
        patch.ok ? 1 : 0,
        patch.decision ?? null,
        patch.detail ? redact(patch.detail).slice(0, 1000) : null,
        id
      )
  }

  list(q: AuditQuery = {}): AuditEntry[] {
    const where: string[] = []
    const args: (string | number)[] = []
    if (q.decision) {
      where.push('decision = ?')
      args.push(q.decision)
    }
    if (q.text?.trim()) {
      where.push('(action LIKE ? OR tool LIKE ? OR detail LIKE ?)')
      const like = `%${q.text.trim().replace(/[%_]/g, '')}%`
      args.push(like, like, like)
    }
    const sql = `SELECT * FROM audit_log ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`
    args.push(Math.max(1, Math.min(q.limit ?? 200, 1000)))
    return this.db
      .prepare(sql)
      .all(...args)
      .map((r) => ({
        id: Number(r['id']),
        at: Number(r['at']),
        tool: String(r['tool'] ?? ''),
        action: String(r['action'] ?? ''),
        tier: String(r['risk'] ?? 'safe') as Tier,
        category: String(r['category'] ?? ''),
        mode: String(r['mode'] ?? 'ask-risky') as ApprovalMode,
        decision: String(r['decision'] ?? 'safe') as AuditDecision,
        detail: String(r['detail'] ?? ''),
        ok: r['ok'] === null || r['ok'] === undefined ? null : Number(r['ok']) === 1
      }))
  }

  count(): number {
    return Number(this.db.prepare('SELECT COUNT(*) AS n FROM audit_log').get()?.['n'] ?? 0)
  }

  clear(): void {
    this.db.exec('DELETE FROM audit_log')
  }

  private prune(): void {
    this.db
      .prepare('DELETE FROM audit_log WHERE id <= (SELECT MAX(id) FROM audit_log) - ?')
      .run(KEEP)
  }
}
