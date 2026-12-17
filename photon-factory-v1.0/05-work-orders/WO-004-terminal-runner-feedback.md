# WO-004: Agent command runner with output feedback

- **Phase:** Core loop
- **Depends on:** WO-003
- **Requirements:** FR-AGENT-1, FR-AGENT-2, FR-AGENT-3, FR-AGENT-4, FR-TERM-4
- **Estimate:** 2 days
- **Status:** [~] built + unit-tested; Windows verification pending

## Objective
Let code (the agent) run a command in the visible terminal and get back clean output + exit code.

## Scope
- Implement runner from the artifact: sentinel, ANSI strip, head+tail truncation, timeout
- Handle PowerShell and cmd variants
- Background jobs: long-running commands tracked, `read_terminal`, `send_keys` (Ctrl+C, Enter, y/n), `stop_job`
- Detect user keystrokes during agent command and flag output as interleaved
- Command text is visibly typed in the terminal

## Acceptance criteria
- [ ] Unit tests: exit codes 0/1/5, multi-line output, ANSI colors, timeout returns stillRunning, 1MB output truncated, command echoing the marker text
- [ ] `npm test` fixture returns failure output and exit code 1
- [ ] Dev server started as background job can be polled and stopped

## Input artifacts
- `06-artifacts/src/terminal-runner.ts`
- `03-flowcharts/03-terminal-bridge.mmd`

## Output artifacts
- terminal-runner.ts + tests
- job-manager.ts

## Verify first
- PowerShell `$LASTEXITCODE` behavior for cmdlets vs native commands.

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
