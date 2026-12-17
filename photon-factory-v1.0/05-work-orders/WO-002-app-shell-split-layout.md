# WO-002: App shell and split layout

- **Phase:** Foundation
- **Depends on:** WO-001
- **Requirements:** FR-UI-1, FR-UI-2, FR-UI-3
- **Estimate:** 1 day
- **Status:** [ ] todo

## Objective
Build the two-pane UI: terminal (left) and chat (right) with resizable divider and side navigation.

## Scope
- Apply brand palette and wordmark from `00-overview/branding.md` in the title area
- Resizable panes (allotment / react-resizable-panels), sizes persisted
- Left nav: Chat, Skills, Memory, Providers, Tools, Dashboard, Settings (placeholders)
- Zustand store, dark theme tokens
- Chat pane UI: message list, streaming text area, tool-call cards, approval card component, input box

## Acceptance criteria
- [ ] Drag divider; sizes restored after restart
- [ ] Chat shows mock streaming tokens and a mock tool card
- [ ] Keyboard shortcuts: focus terminal / focus chat
- [ ] Layout is usable at 1100x700

## Input artifacts
- `03-flowcharts/01-system-context.mmd`

## Output artifacts
- TerminalPane placeholder
- ChatPane components

## Verify first
- Pane library works with xterm resize events.

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
