# WO-017: Verification loop (tests, lint, type-check before 'done')

- **Phase:** Upgrades (post-v1)
- **Depends on:** WO-004, WO-007, WO-008
- **Requirements:** FR-UP-2
- **Estimate:** 3 days
- **Status:** [x] done: checked on Windows; projects without tests get a syntax check.

## Objective
The agent proves its work: it cannot finish until checks pass or it explains why they can't.

## Scope
- Project detector: find test/lint/typecheck/build commands (package.json scripts, pytest, cargo, etc.), allow override in a project file
- Runtime rule: after file edits, run applicable checks via the terminal runner; feed failures back; loop up to N attempts
- Final answer must include evidence (command, exit code, summary)
- 'Verification' card in the chat showing each check and result
- Skip/disable per project; never loop forever (attempt + time budget)

## Acceptance criteria
- [x] Seeded bug in a Node project: agent edits, tests fail, agent fixes, tests pass, then reports done
- [x] Agent cannot claim completion with failing checks unless it states the failure
- [x] Projects without tests: agent says so and runs a smoke command instead
- [x] Attempt budget enforced

## Input artifacts
- `06-artifacts/system-prompt.md`
- `03-flowcharts/10-checkpoint-verify-loop.mmd`

## Output artifacts
- verifier.ts + tests
- Verification card

## Verify first
- Detection heuristics per ecosystem; keep the list small and extensible.

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
