# Security Model
## Threats
1. Prompt injection from web pages / repo files making the agent run harmful commands.
2. Key leakage (logs, renderer, crash dumps).
3. Malicious packages installed by Tool-Hunter.
4. Agent escaping the workspace.
5. Renderer compromise -> Node access.

## Controls
| Threat | Control |
|---|---|
| 1 | Treat fetched/file content as untrusted data in prompt; risk classifier on every command; approval for network installs, deletes, anything outside workspace |
| 2 | safeStorage encryption; keys never returned to renderer; redact `sk-...`-style patterns in logs; no keys in prompts |
| 3 | Show package name, publisher, download count, age before install; prefer pinned versions; install into `tools/` or workspace only; log it |
| 4 | Path jail (resolve + realpath, reject symlink escapes); allowed-folders list |
| 5 | `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict CSP, no remote content in main window, validated IPC |

## Command risk tiers
- **Safe**: read-only (`dir`, `ls`, `git status`, `node -v`, `type`), writes inside workspace.
- **Approval**: installs (`npm i`, `pip install`, `winget`), network downloads, git push, deletes, anything outside workspace, registry/service changes.
- **Blocked**: `format`, `diskpart`, `Remove-Item -Recurse` on drive roots or system dirs, `reg delete HKLM`, credential dumping, disabling Defender.

The classifier is rules-first (regex/AST of PowerShell tokens); optional LLM second opinion for ambiguous cases.

## As built (WO-013 Part A)
- `src/main/safety/classifier.ts` cuts a command into pieces (`;`, `&&`, `|`, new lines, `$( )`, `( )`, `{ }`), follows `$var = 'literal'`, decodes `-EncodedCommand`, reads nested `powershell -c` / `cmd /c`, and the worst piece decides. Anything it cannot read (a computed command name, a path built at run time) asks.
- Tiers: **safe** (reads, work inside the allowed folders), **approval** (installs, downloads, deletes, outside the allowed folders, system changes, unknown programs), **blocked** (never runs). Each approval verdict says whether Auto mode may skip the card.
- `src/main/safety/safety-service.ts` is the gate in front of every tool call: modes **Ask always**, **Ask for risky** (default), **Auto**; "Always for this session" rules (only for actions Auto may skip, cleared on a new chat or a mode change); files a command downloads are remembered, running one asks.
- `audit_log` in `memory.db`: one row per tool call (tier, category, mode, decision, result), newest 5000 kept, viewer in Settings. Delete, skill and install dialogs stay as they are and are logged with the user's answer.


## Web view and Linux shell (v1.1)
| Threat | Control |
|---|---|
| A page tells the agent what to do (prompt injection) | Page text is wrapped and labelled as untrusted data; requested actions go through normal approval; handoff and payments never auto-run |
| Page reaches Photon or the user's accounts | Separate in-memory session, no preload, nodeIntegration off, sandbox and contextIsolation on, no shared cookies |
| Agent is sent to internal services (SSRF) | URL policy blocks private ranges, file:, chrome:, devtools:, about:; only the loopback preview is allowed |
| Password, code or card data reaches the model | Handoff suppresses screenshots, DOM reads and network logs; typed text is never stored; values that look like secrets are masked |
| Inspector reaches outside the page | Debugger attached only to the web view; eval runs in the page; results size-capped |
| Malicious download | Downloads go to a quarantine folder and ask first; never run automatically |
| Dangerous Linux command | POSIX rows in the classifier; sudo always asks; interop calls to Windows tools are classified as Windows commands |
| Unwanted scanning of other people's systems | The agent must be told which target it may scan; refused otherwise; all runs are audited |
| Runaway control | Stop button detaches the agent and ends the turn; web process closed on exit |
