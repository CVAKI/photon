# WO-001: Project scaffold (Electron + React + TypeScript)

- **Phase:** Foundation
- **Depends on:** none
- **Requirements:** NFR-3, NFR-5
- **Estimate:** 0.5 day
- **Status:** [ ] todo

## Objective
Create the runnable Electron app skeleton with secure defaults, build tooling and Windows packaging stub.

## Scope
- Naming: package name `photon`; `productName` and window title `Phot(γ)n` (UTF-8 safe); see `00-overview/branding.md`
- Init repo with electron-vite (or forge) + React + TS; pin exact versions in package.json
- BrowserWindow with contextIsolation true, nodeIntegration false, sandbox true, strict CSP
- Preload with empty typed `window.photon` bridge
- Set up electron-rebuild for native modules (node-pty, better-sqlite3)
- ESLint, Prettier, Vitest, folder layout from project-structure.txt

## Acceptance criteria
- [ ] `npm run dev` opens a window showing 'Phot(γ)n'
- [ ] `npm run build` succeeds
- [ ] Renderer cannot access `require` or `process`
- [ ] CSP blocks inline remote scripts
- [ ] `npm run rebuild` succeeds on Windows

## Input artifacts
- `06-artifacts/package.json`
- `06-artifacts/project-structure.txt`

## Output artifacts
- Repo skeleton
- electron-builder.yml (stub)

## Verify first
- Current Electron/electron-vite versions and Node ABI compatibility with node-pty.

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
