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
