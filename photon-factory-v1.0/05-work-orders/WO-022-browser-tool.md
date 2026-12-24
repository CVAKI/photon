# WO-022: Browser tool (Playwright) with screenshots

- **Phase:** Upgrades (post-v1)
- **Depends on:** WO-007, WO-013
- **Requirements:** FR-UP-7
- **Estimate:** 3 days
- **Status:** [ ] todo (superseded by WO-029, WO-030, WO-031 for the visible browser; see ROADMAP)

## Objective
The agent can open, test and see the web apps it builds.

## Scope
- Playwright-driven browser (isolated profile) with tools: open, click, type, read text, screenshot, console logs, network errors
- Screenshots returned to vision-capable models; text fallback for others
- Live preview panel inside the app
- Domain allow-list and approval for new domains; no access to the user's real browser profile
- Download/ upload restricted to workspace

## Acceptance criteria
- [ ] Agent starts a dev server, opens it, clicks a button, and reports the result with a screenshot
- [ ] Console error is detected and fixed in a loop
- [ ] Non-allowed domain triggers approval
- [ ] Browser process is cleaned up on exit

## Input artifacts
- `02-architecture/security.md`

## Output artifacts
- browser/*.ts
- Preview panel

## Verify first
- Playwright bundling size and browser download strategy in a packaged Electron app.

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
