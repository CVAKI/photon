# Build Workflow (how to develop Phot(γ)n)

## Phases
```
Phase 0 Foundation   WO-001 -> WO-002
Phase 1 Core loop    WO-003 -> WO-004 -> WO-007 (needs 005/006)
Phase 2 Providers    WO-005 -> WO-006
Phase 3 Workspace    WO-008 -> WO-009
Phase 4 Intelligence WO-010 -> WO-011 -> WO-012
Phase 5 Autonomy     WO-013
Phase 6 Ship         WO-014 -> WO-015
Phase 7 Upgrades     WO-016 .. WO-027 (see ROADMAP.md for recommended order)
```
Dependency graph: see `ROADMAP.md` in `05-work-orders/`.

## Per-WO loop
1. **Read** the WO + linked requirement IDs + input artifacts.
2. **Verify first**: confirm package versions / provider endpoints in current docs.
3. **Branch**: `wo-XXX-short-name`.
4. **Build** the smallest vertical slice satisfying acceptance criteria.
5. **Test**: unit tests + the manual script in the WO.
6. **Self-review** against the Definition of Done.
7. **Merge** and tick the WO in ROADMAP.md.

## Definition of Done (all WOs)
- All acceptance criteria pass.
- No keys/secrets in logs or renderer.
- IPC inputs validated (zod).
- Types compile with no errors; lint clean.
- Docs updated: WO status + any changed contract.

## Branch / commit convention
`wo-005-provider-adapters`; commits `feat(gateway): add Groq adapter (WO-005)`.

## Testing pyramid
- Unit: sentinel parser, risk classifier, key pool state machine, RRF fusion, skill front-matter parser.
- Integration: Gateway with mock HTTP server simulating 401/402/429/5xx.
- E2E: Playwright-Electron — launch, send message with mock provider, verify terminal received command and agent saw result.
