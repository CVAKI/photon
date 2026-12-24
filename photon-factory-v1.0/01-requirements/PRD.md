# Phot(γ)n — Product Requirements

## Personas
- **Builder (primary)**: solo developer who wants an agent that runs and verifies its own work on their Windows machine.
- **Tinkerer**: wants to swap providers/models freely and reuse cheap/free keys.

## Functional requirements

### Shell & layout
- FR-UI-1: Two resizable panes: Terminal (left), Agent Chat (right). Pane sizes persist.
- FR-UI-2: Sidebar/tabs: Chat, Skills, Memory, Providers, Tools, Dashboard, Settings.
- FR-UI-3: Dark theme default; light optional.

### Terminal
- FR-TERM-1: Real PowerShell (fallback cmd) via PTY, full color, resize, copy/paste, scrollback.
- FR-TERM-2: User can type in the terminal at any time.
- FR-TERM-3: Multiple terminal tabs; one marked "agent terminal".
- FR-TERM-4: Agent commands appear in the terminal exactly as typed, visibly.

### Agent <-> terminal loop
- FR-AGENT-1: Agent tool `run_command` sends text to the agent terminal and waits for completion (sentinel) or timeout.
- FR-AGENT-2: Returned result includes stdout/stderr text (ANSI stripped), exit code, duration, truncated flag.
- FR-AGENT-3: Agent can `read_terminal` (last N lines) and `send_keys` (Ctrl+C, Enter, y/n) for interactive programs.
- FR-AGENT-4: Long-running commands (dev servers) become background jobs; agent can poll or stop them.
- FR-AGENT-5: Agent loop continues until task done, user stops it, or step budget is hit.

### Workspace & files
- FR-WS-1: Each session has an allocated workspace folder under app data.
- FR-WS-2: Tools: `read_file`, `write_file`, `edit_file` (exact-string replace), `list_dir`, `search_files`, `delete_file`.
- FR-WS-3: Paths outside the workspace need explicit user approval (or an allowed-folders list).
- FR-WS-4: User can open workspace in Explorer / VS Code; can change workspace per project.

### Skills
- FR-SKILL-1: Skills section lists, creates, edits, imports (drag .md / folder) and deletes skills.
- FR-SKILL-2: Skill = folder with `SKILL.md` having front-matter (`name`, `description`) and instructions.
- FR-SKILL-3: Agent sees only skill name+description by default and loads full content on demand (progressive disclosure).
- FR-SKILL-4: Agent may create/update skills itself (with approval setting).

### Providers & models
- FR-PROV-1: Supported: Anthropic (Claude), OpenAI, OpenRouter, Groq, Venice AI. Adapter interface allows more, plus Ollama.
- FR-PROV-2: Entering an API key triggers model discovery; models are listed, searchable, selectable.
- FR-PROV-3: Per-provider capabilities flagged (tools, vision, streaming, context window) where the API exposes them.
- FR-PROV-4: Streaming responses with tool calls.

### Key rotation (Gateway)
- FR-KEY-1: Multiple keys per provider, with label, priority, optional budget.
- FR-KEY-2: Strategies: failover (default), round-robin, least-used.
- FR-KEY-3: On 401/402/insufficient credit -> mark key `dead`/`exhausted`, switch next key, retry same request transparently.
- FR-KEY-4: On 429 -> cooldown using Retry-After, switch key meanwhile.
- FR-KEY-5: Optional cross-provider fallback chain (e.g. Claude -> OpenRouter -> Groq -> Ollama).
- FR-KEY-6: Keys encrypted at rest (Windows DPAPI via Electron safeStorage); never sent to the renderer after save (masked).
- FR-KEY-7: UI shows key health, last error, usage.

### Memory
- FR-MEM-1: Every session persisted (messages, tool calls, results).
- FR-MEM-2: Long-term memory: facts, decisions, user preferences, project notes, extracted automatically and editable by user.
- FR-MEM-3: Hybrid retrieval (BM25 + vectors + rerank) feeds relevant memory into context.
- FR-MEM-4: Context compaction: older turns summarized when nearing context limit.
- FR-MEM-5: User can view, edit, delete, and export memory. Memory can be turned off.

### Web & tool discovery
- FR-WEB-1: `web_search` via DuckDuckGo; `fetch_url` returns readable text.
- FR-TOOLS-1: `find_tool` searches GitHub, npm, PyPI (and winget) for tools matching a need.
- FR-TOOLS-2: `install_tool` installs via npm / pip / winget / git clone into a Phot(γ)n tools folder or workspace, after approval.
- FR-TOOLS-3: Installed tools are recorded in a registry so the agent can reuse them later.

### Orchestration & safety
- FR-ORCH-1: Supervisor delegates to sub-agents (Coder, Terminal Operator, Researcher, Tool-Hunter).
- FR-SAFE-1: Risk classifier labels each action: safe / needs-approval / blocked.
- FR-SAFE-2: Approval modes: Ask always / Ask for risky (default) / Auto (user accepts risk).
- FR-SAFE-3: Always-blocked list (format disk, recursive delete of system folders, etc.).
- FR-SAFE-4: Every action logged to an audit trail.

### Observability
- FR-OBS-1: Dashboard: tokens, cost estimate, latency, error rate per provider/key/model.
- FR-OBS-2: Per-key and per-session budgets with warnings.

## Non-functional requirements
- NFR-1 Performance: UI stays 60fps while streaming; terminal output batched.
- NFR-2 Reliability: no data loss on crash; sessions autosave.
- NFR-3 Security: renderer sandboxed, contextIsolation on, nodeIntegration off, strict CSP, typed IPC only.
- NFR-4 Privacy: all data local; no telemetry by default.
- NFR-5 Installability: signed Windows installer (NSIS), auto-update.
- NFR-6 Accessibility: keyboard navigable, resizable fonts.
- NFR-7 Testability: unit tests for gateway/rotation/sentinel parser; e2e with Playwright for Electron.

## Release slices
- **MVP (WO-001..009)**: shell, terminal, loop, providers, rotation, workspace, skills.
- **v1 (WO-010..013)**: memory, web, tool discovery, orchestration.
- **v1.0 (WO-014..015)**: dashboard, packaging, QA.

## Upgrade requirements (post-v1, WO-016..WO-027)
- FR-UP-1: Automatic checkpoints before agent changes; one-click restore without touching the user's own git history.
- FR-UP-2: Verify-before-done: run tests/lint/type-check after edits; completion requires evidence.
- FR-UP-3: Diff review (accept/reject per hunk) and Plan-first mode.
- FR-UP-4: MCP client; all MCP tools pass through the same safety layer.
- FR-UP-5: Prompt-cache-friendly prompts and role-based model routing (planner / coder / fast / embedder).
- FR-UP-6: Code map (symbol index) and compiler/linter diagnostics tools.
- FR-UP-7: Browser tool with screenshots and domain allow-list.
- FR-UP-8: Parallel agents in separate git worktrees with a safe merge flow.
- FR-UP-9: Hooks, user-defined slash commands, background tasks with notifications.
- FR-UP-10: Context meter, budgets, loop detector; heavy work off the UI thread.
- FR-UP-11: Optional WSL2/Docker sandbox and secret scanner.
- FR-UP-12: Evaluation suite with run-to-run comparison.


## Reach requirements (v1.1, WO-028..WO-031)
Added after WO-015. The agent gets a Linux shell and a visible, inspectable web view, and can hand a step to the user.

### Linux shell
- FR-RE-1: The agent can run Linux commands in a WSL distro (`run_command` with `shell: wsl`). Output, exit code, timeout and Stop work as for PowerShell.
- FR-RE-2: Linux commands pass the same safety tiers; POSIX rules are added; `sudo` always asks; WSL and distros are never installed without an approval card.
- FR-RE-3: Workspace paths map to /mnt/<drive>/..., and commands start in the workspace.

### Web view
- FR-RE-4: The left pane switches between Terminal and Web view. Only an agent tool opens the web view; the user can return to the terminal at any time.
- FR-RE-5: The agent can open URLs, read, click, type, scroll, wait and take screenshots in the web view.
- FR-RE-6: The agent can show pages it created: a read-only loopback preview server for one workspace folder.
- FR-RE-7: The web view uses an isolated profile: no user cookies, no Node, no Photon APIs.
- FR-RE-8: URL policy: https and the loopback preview only; private network ranges and local schemes blocked; new domains ask once.
- FR-RE-12: The user always sees what is happening: URL bar, an "Agent is controlling this page" banner and a Stop button.
- FR-RE-13: Page content is untrusted data. Instructions found in a page never act by themselves.

### Inspector
- FR-RE-9: The agent has inspector access to the web view: console (read), JavaScript evaluation in the page, DOM and styles, network, page storage, basic performance.
- FR-RE-10: The user gets the same panels (Console with an input line, Elements, Network, Storage) and sees what the agent ran.

### Human handoff
- FR-RE-11: `ask_user_to_act` pauses the agent and shows the instruction. The agent never solves CAPTCHAs or bot checks and never enters passwords, codes or payment data. What the user types or sees during a handoff is not sent to the model or logs.

### Audit
- FR-RE-14: Every web and Linux tool call is in the audit log (action, URL or command), without typed secrets.
