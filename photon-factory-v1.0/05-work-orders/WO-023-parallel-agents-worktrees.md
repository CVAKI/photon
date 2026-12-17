# WO-023: Parallel agents with git worktrees

- **Phase:** Upgrades (post-v1)
- **Depends on:** WO-013, WO-016
- **Requirements:** FR-UP-8
- **Estimate:** 4 days
- **Status:** [ ] todo

## Objective
Run independent tasks at once without agents overwriting each other.

## Scope
- Task queue with concurrency limit
- Each parallel agent gets its own git worktree + terminal tab
- Supervisor assigns, monitors, and collects results
- Merge flow: show combined diff, resolve conflicts (agent-assisted), apply via checkpoint
- Resource guard (CPU/RAM, API rate limits shared through Gateway)

## Acceptance criteria
- [ ] Two tasks on different files finish in parallel and merge cleanly
- [ ] Conflicting edits are surfaced, not silently overwritten
- [ ] Cancelling one agent does not affect the other
- [ ] Rate limits are shared and respected

## Input artifacts
- `03-flowcharts/08-orchestration.mmd`

## Output artifacts
- scheduler.ts
- worktree-manager.ts
- Parallel tasks UI

## Verify first
- Worktree behavior on Windows paths and long path support.

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
