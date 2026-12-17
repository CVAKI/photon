# WO-016: Checkpoints and one-click rollback

- **Phase:** Upgrades (post-v1)
- **Depends on:** WO-008, WO-013
- **Requirements:** FR-UP-1
- **Estimate:** 2.5 days
- **Status:** [ ] todo

## Objective
Make autonomy safe: every agent action is undoable.

## Scope
- Shadow git repo per workspace (separate GIT_DIR so the user's own .git is untouched); auto-commit before each agent turn and before each file-changing tool call
- Checkpoint timeline in the chat pane: label, time, files changed
- Restore to checkpoint (files only, optionally also conversation), with a confirmation card
- Handle large/binary files and ignore rules (node_modules, build output)
- Auto-prune old checkpoints by age/size

## Acceptance criteria
- [ ] Agent edits 5 files; 'Restore' returns all to the exact prior state
- [ ] User's own git history is unchanged after any checkpoint or restore
- [ ] Checkpoint creation adds < 300 ms on a 5k-file project
- [ ] Restoring does not delete files the user created outside the agent's turn without a warning

## Input artifacts
- `03-flowcharts/10-checkpoint-verify-loop.mmd`

## Output artifacts
- checkpoint-service.ts + tests
- Timeline UI

## Verify first
- Shadow-repo approach with `--git-dir`/`--work-tree` on Windows; isomorphic-git vs system git.

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
