# WO-003: Real terminal (node-pty + xterm.js)

- **Phase:** Core loop
- **Depends on:** WO-001, WO-002
- **Requirements:** FR-TERM-1, FR-TERM-2, FR-TERM-3
- **Estimate:** 1.5 days
- **Status:** [ ] todo

## Objective
A real PowerShell session rendered in the left pane, fully interactive for the user.

## Scope
- TerminalService in main: create/write/resize/kill PTYs (powershell.exe default, cmd fallback)
- xterm.js with fit + webgl + search addons; copy/paste; scrollback 10k lines
- Output batching to renderer (flush every ~16ms) to avoid IPC flood
- Terminal tabs; mark one as 'agent terminal'
- Cleanup PTYs on window close

## Acceptance criteria
- [ ] Run `dir`, `node -v`, `python`, vim-style TUI like `less` renders properly
- [ ] Resize works; no garbled text
- [ ] Closing app leaves no orphan processes
- [ ] Heavy output (`dir -Recurse C:\Windows`) keeps UI responsive

## Input artifacts
- `06-artifacts/src/ipc-channels.ts`

## Output artifacts
- terminal-service.ts
- TerminalPane.tsx

## Verify first
- node-pty prebuilt/rebuild status on current Electron; ConPTY usage on Windows.

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
