# Security checklist (WO-015)

Checked against `photon-factory-v1.0/02-architecture/security.md`. Status: **OK** = checked, **Unit** = covered by tests only, **Open** = not done.

| # | Item | How it was checked | Status |
|---|---|---|---|
| 1 | Window: contextIsolation on, nodeIntegration off, sandbox on, webSecurity on | Read `src/main/index.ts` (also the splash window) | OK |
| 2 | Strict CSP on the main window; no remote content | CSP header set for every response | OK |
| 3 | Links and navigation: new windows go to the system browser, in-app navigation blocked | `setWindowOpenHandler`, `will-navigate` | OK |
| 4 | Permission requests (camera, location, ...) denied | `setPermissionRequestHandler` | OK |
| 5 | Only the app window can call agent IPC | Sender check on agent channels | Unit |
| 6 | API keys encrypted with Windows DPAPI (safeStorage), never returned to the renderer | Search of the data folder on the installed app found no key text outside web-cache files of the dev build | OK |
| 7 | Secrets removed from stored messages, memory, audit log and log output | `tests/unit/redact-secrets.test.ts` (sk-, sk-ant, gsk_, ghp_, AIza, xai-, Bearer) | Unit |
| 8 | No keys in the source or in the spec package | Pattern search over `src`, `tests`, `photon-factory-v1.0` | OK |
| 9 | Command classifier: safe / approval / blocked, in every mode | 200+ rule tests; live check: `reg delete HKLM...` blocked in the installed app | OK |
| 10 | Approval cards and audit log | Live check on 21 Dec 2026 (cards, Approve, Deny) | OK |
| 11 | Approval modes Ask always, Auto, and "Always for this session" | `tests/e2e/app.spec.ts` (`npm run e2e`), 9 of 9 passed on Windows on 23 Dec 2026 | OK |
| 12 | Installs and downloads typed by the agent need approval | Live check 19-20 Dec 2026 | OK |
| 13 | File tools stay inside the workspace (path jail, symlink escapes) | WO-008 tests and live check | OK |
| 14 | Single app instance (no two writers on one database) | Live check 23 Dec 2026: after a second launch, only one Photon window existed | OK |
| 15 | Installer is unsigned; SmartScreen will warn | Documented in `docs/USER-GUIDE.md` | Open (needs a certificate) |
| 16 | Auto-update from GitHub Releases over HTTPS; asks before download and install. The installer is unsigned, so anyone who controls the GitHub account can ship an update | `tests/unit/updater.test.ts`; live update run | OK (live update 0.1.0 to 0.1.1 on 23 Dec 2026; 2FA is on) |
| 17 | Commands typed by the user (/run, /bg) are gated and logged like the agent's. /keys can still send Enter or y to the terminal and is not gated | `tests/unit/user-command.test.ts`, `tests/e2e/app.spec.ts` | OK |
| 18 | Keys use the async safeStorage API | Live check 23 Dec 2026: v0.1.3 replied with the already saved key | OK |

## Sign-off
Item 15 is open. Do not ship publicly before 15 (signing) is decided.
