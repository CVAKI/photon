# WO-015: Packaging, auto-update, QA and release

- **Phase:** Ship
- **Depends on:** WO-013, WO-014
- **Requirements:** NFR-1, NFR-2, NFR-5, NFR-7
- **Estimate:** 3 days
- **Status:** [ ] todo

## Objective
Ship a trustworthy Windows installer.

## Scope
- Use `07-brand-assets/icon/photon.ico` for app, installer and uninstaller (wiring in `07-brand-assets/README.md`)
- Branding assets from `00-overview/branding.md`: icon set + `.ico`; verify γ renders in installer, Start menu, taskbar, title bar
- electron-builder NSIS config, icons, app id
- Code signing plan (certificate or documented unsigned caveat)
- electron-updater with release channel
- Crash recovery: sessions autosave, restore on relaunch
- Playwright e2e suite with mock provider
- Security review checklist from security.md
- First-run onboarding (RW-1)
- README + user guide + known limitations

## Acceptance criteria
- [ ] Clean-VM install, run, update, uninstall all work
- [ ] E2E suite green in CI
- [ ] No secrets in logs after a full test run
- [ ] Security checklist signed off
- [ ] Cold start < 3s on a mid-range laptop

## Input artifacts
- `02-architecture/security.md`
- `04-workflows/runtime-workflows.md`

## Output artifacts
- Installer .exe
- CI pipeline
- User guide

## Verify first
- Native module packaging (asarUnpack for node-pty/better-sqlite3).

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
