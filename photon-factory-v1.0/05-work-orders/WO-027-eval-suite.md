# WO-027: Evaluation suite (regression tests for the agent)

- **Phase:** Upgrades (post-v1)
- **Depends on:** WO-017, WO-020
- **Requirements:** FR-UP-12, NFR-7
- **Estimate:** 3 days
- **Status:** [ ] todo

## Objective
Measure whether changes make the agent better or worse.

## Scope
- ~20 benchmark tasks (scaffold a CLI, fix a seeded bug, refactor, install a tool, search + summarize, key-rotation under forced failure)
- Headless runner: runs each task in a fresh workspace with a chosen model; checks success by script
- Metrics: pass rate, steps, tokens, cost, time; results saved and compared run-to-run
- CI job + report (HTML/Markdown)
- Mock provider mode for deterministic tests

## Acceptance criteria
- [ ] One command runs the suite and prints a table
- [ ] Results are stored and diffed against the previous run
- [ ] Forced 429/402 task passes only if rotation works
- [ ] Suite finishes in a reasonable time budget with a cheap model

## Input artifacts
- `04-workflows/build-workflow.md`

## Output artifacts
- evals/ folder
- runner
- report

## Verify first
- Keep tasks small and deterministic; avoid network dependence.

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
