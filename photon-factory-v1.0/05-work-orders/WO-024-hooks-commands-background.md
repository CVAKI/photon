# WO-024: Hooks, slash commands and background tasks

- **Phase:** Upgrades (post-v1)
- **Depends on:** WO-007, WO-013
- **Requirements:** FR-UP-9
- **Estimate:** 3 days
- **Status:** [ ] todo

## Objective
Let the user customize behavior and run long jobs without blocking.

## Scope
- Hooks (config file): before/after tool call, on session start/end, on verify failure; run a script, can block or modify the action
- Slash commands: user-defined prompts in `.md` files (e.g. `/review`, `/release-notes`), with arguments
- Background tasks: long commands and agent runs continue while the user chats; notifications when finished (Windows toast)
- Task list panel with status, logs, stop

## Acceptance criteria
- [ ] A pre-commit style hook can block a `git commit` and the agent sees the reason
- [ ] `/review src/` expands a command file and runs it
- [ ] Start a dev server and a test run in background, both visible in the task panel
- [ ] Toast appears when a background task finishes

## Input artifacts
- `06-artifacts/skills/*`

## Output artifacts
- hooks.ts
- commands loader
- Tasks panel

## Verify first
- Hook security: hooks run user scripts, so require explicit enable per workspace.

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
