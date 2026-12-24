# Tech Stack (starting choices)
| Area | Choice | Notes |
|---|---|---|
| Shell | Electron (current stable) | verify version at WO-001 |
| Build | Vite + electron-vite or electron-forge | pick one in WO-001 |
| UI | React + TypeScript | state: Zustand |
| Styling | CSS modules or Tailwind | dark-first |
| Terminal UI | xterm.js (+ fit, webgl, search addons) | |
| PTY | node-pty | native module: needs rebuild for Electron (electron-rebuild) |
| Panes | allotment or react-resizable-panels | |
| DB | better-sqlite3 + FTS5 | native module |
| Vectors | sqlite-vec (fallback: LanceDB) | |
| Secrets | Electron safeStorage (DPAPI) | |
| LLM HTTP | native fetch + SSE parsing; official SDKs optional | one adapter per provider |
| Web search | `duck-duck-scrape` npm or DDG HTML endpoint | verify maintenance status |
| HTML->text | @mozilla/readability + jsdom | |
| Validation | zod | IPC + tool args |
| Tests | Vitest, Playwright (Electron) | |
| Packaging | electron-builder (NSIS), electron-updater | |
| Logging | pino | |

Language: TypeScript everywhere (main, preload, renderer). The user may start in plain JS; types are recommended for the IPC contracts.


## Decision: web view (v1.1)
Electron WebContentsView + Chrome DevTools Protocol (`webContents.debugger`), not Playwright. Reason: the user must see the page, take over for handoffs and use the same inspector. Playwright would open a separate browser, add about 150 MB to the installer and cannot hand control to the user in the same pane. Linux shell: `wsl.exe` through node-pty, not a bundled Linux.
