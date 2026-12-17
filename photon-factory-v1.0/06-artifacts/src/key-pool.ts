import type { ErrorKind } from './provider-adapter';

export type KeyState = 'healthy' | 'cooling' | 'exhausted' | 'dead';
export interface PoolKey { id: string; label: string; secret: string; priority: number; state: KeyState; coolUntil: number; lastError?: string; used: number }
export type Strategy = 'failover' | 'round-robin' | 'least-used';

export class KeyPool {
  private rr = 0;
  constructor(private keys: PoolKey[], private strategy: Strategy = 'failover', private now = () => Date.now()) {}

  private refresh() {
    const t = this.now();
    for (const k of this.keys) if (k.state === 'cooling' && k.coolUntil <= t) k.state = 'healthy';
  }

  /** Returns a usable key, skipping any ids in `exclude` (already tried for this request). */
  acquire(exclude: Set<string> = new Set()): PoolKey | null {
    this.refresh();
    const ok = this.keys.filter(k => k.state === 'healthy' && !exclude.has(k.id));
    if (!ok.length) return null;
    switch (this.strategy) {
      case 'round-robin': return ok[this.rr++ % ok.length];
      case 'least-used': return [...ok].sort((a, b) => a.used - b.used)[0];
      default: return [...ok].sort((a, b) => a.priority - b.priority)[0];
    }
  }

  report(id: string, kind: ErrorKind | 'ok', info?: { retryAfterMs?: number; message?: string; tokens?: number }) {
    const k = this.keys.find(x => x.id === id); if (!k) return;
    if (kind === 'ok') { k.used += info?.tokens ?? 0; return; }
    k.lastError = info?.message;
    if (kind === 'auth') k.state = 'dead';
    else if (kind === 'credit') k.state = 'exhausted';
    else if (kind === 'rate') { k.state = 'cooling'; k.coolUntil = this.now() + (info?.retryAfterMs ?? 30_000); }
    else if (kind === 'server') { k.state = 'cooling'; k.coolUntil = this.now() + 5_000; }
    // 'client' errors do not change key state
  }

  /** User re-enables an exhausted/dead key (e.g. after topping up). */
  revive(id: string) { const k = this.keys.find(x => x.id === id); if (k) { k.state = 'healthy'; k.lastError = undefined; } }
  snapshot() { return this.keys.map(({ secret, ...rest }) => rest); } // never expose secrets
}
