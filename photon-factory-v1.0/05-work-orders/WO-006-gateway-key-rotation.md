# WO-006: Gateway: key vault, rotation, fallback, rate limits

- **Phase:** Providers
- **Depends on:** WO-005
- **Requirements:** FR-KEY-1, FR-KEY-2, FR-KEY-3, FR-KEY-4, FR-KEY-5, FR-KEY-6, FR-KEY-7
- **Estimate:** 3 days
- **Status:** [~] built; contract-tested against a mock gateway; live rotation check pending

## Objective
Never let a dead/empty/rate-limited key interrupt the user. Reel idea #1 (LLM gateway) applied.

## Scope
- Key vault using Electron safeStorage; keys never sent to renderer
- KeyPool from artifact; strategies failover/round-robin/least-used
- Retry loop: classify error -> report -> next key -> next provider in fallback chain
- Token-bucket rate limiter per key (in-memory, replaces Redis)
- Per-key budgets and warnings
- UI: key list with state badges, revive button, fallback chain editor
- Emit `key_switched` events for toast

## Acceptance criteria
- [ ] Integration test with mock server: 401 -> key dead + switch; 402 -> exhausted + switch; 429 + Retry-After -> cooling then recovers; 5xx -> retry
- [ ] All keys dead -> falls to next provider; all providers fail -> clear error
- [ ] Keys absent from logs, IPC payloads, and DevTools
- [ ] Switch happens in < 2s and agent sees no error

## Input artifacts
- `06-artifacts/src/key-pool.ts`
- `03-flowcharts/04-key-rotation.mmd`
- `06-artifacts/providers.schema.json`

## Output artifacts
- gateway.ts
- key-pool.ts + tests
- rate-limiter.ts
- key vault

## Verify first
- safeStorage availability on Windows; credit-exhausted response shapes per provider.

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
