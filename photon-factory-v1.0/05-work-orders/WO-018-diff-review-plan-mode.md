# WO-018: Diff review and plan-first mode

- **Phase:** Upgrades (post-v1)
- **Depends on:** WO-008, WO-013
- **Requirements:** FR-UP-3
- **Estimate:** 3 days
- **Status:** [x] done (2026-12-24, wo018j, tested on Windows)

## Objective
The user stays in control: see exactly what changes and approve the plan before execution.

## Scope
- Diff viewer (Monaco diff or similar) for every file edit: accept / reject per file and per hunk
- Modes: Plan (agent proposes steps, no writes), Review (writes staged, apply on accept), Auto
- Plan card: editable step list the user can reorder/remove before 'Run'
- Integrates with checkpoints (accepting creates a checkpoint)

## Acceptance criteria
- [ ] In Review mode no file on disk changes until accepted
- [ ] Rejecting a hunk tells the agent and it adapts
- [ ] Plan mode produces a plan and performs zero writes or commands
- [ ] Editing the plan changes what the agent does

## Input artifacts
- `06-artifacts/src/tool-registry.ts`

## Output artifacts
- Diff viewer
- Mode switcher
- Plan card

## Verify first
- Staged-write design: virtual overlay vs temp copies.

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
