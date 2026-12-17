# Phot(γ)n — Architecture

## Process model
```
+------------------------- Electron App -------------------------+
| Renderer (React, sandboxed)          Main process (Node.js)    |
|  - Terminal pane (xterm.js)  <--IPC-->  - TerminalService (node-pty)
|  - Chat pane                           - AgentRuntime (loop, tools)
|  - Skills / Memory / Providers UI      - Orchestrator (supervisor + sub-agents)
|  - Dashboard                           - Gateway (providers, key pool, limits)
|                                        - MemoryService (SQLite FTS5 + vectors)
|                                        - SkillService, WorkspaceService
|                                        - ToolHunter (git/npm/pip/winget), WebSearch
|                                        - SafetyService (risk + approvals + audit)
+----------------------------------------------------------------+
```
Preload exposes a **typed, minimal API** (`window.photon.*`) via `contextBridge`. The renderer never touches Node, keys, or the file system directly.

## Modules
| Module | Responsibility | WO |
|---|---|---|
| Shell/UI | Split layout, panels, theming | 001, 002 |
| TerminalService | PTY lifecycle, buffers, sentinel runner, background jobs | 003, 004 |
| Gateway | Provider adapters, model discovery, key pool, rotation, fallback, rate limit, budgets | 005, 006 |
| AgentRuntime | Message loop, tool registry, streaming, step budget | 007 |
| WorkspaceService | Sandbox folder, file tools, path jail | 008 |
| SkillService | Scan/load skills, progressive disclosure | 009 |
| MemoryService | Sessions, long-term memory, hybrid search, compaction | 010 |
| WebSearch | DuckDuckGo search + fetch/readability | 011 |
| ToolHunter | Search/install tools, tool registry | 012 |
| Orchestrator + Safety | Supervisor, sub-agents, approvals, audit | 013 |
| Telemetry | Metrics, dashboard, budgets | 014 |
| Packaging | electron-builder, updater, QA | 015 |

## Agent loop (core)
1. Build context: system prompt + skills index + retrieved memory + conversation.
2. Call Gateway (streaming) with tool definitions.
3. If response has tool calls -> Safety check -> (approval) -> execute -> append results.
4. Repeat until final answer or budget/stop.
5. Persist turn + extract memories.

## Terminal feedback mechanism
- Agent terminal is a real PTY running PowerShell.
- `run_command(cmd)` writes: `<cmd>; Write-Output "__PHOTON_<id>__$LASTEXITCODE"` (cmd.exe variant uses `&& echo` form).
- Output stream is scanned; text between echo of command and sentinel is the result; sentinel carries exit code.
- Output is ANSI-stripped, size-capped (head+tail), and returned to the agent.
- Timeout -> returns partial output + `still_running: true`; agent can `read_terminal`, `send_keys`, or `stop`.
- User keystrokes in the same terminal are still allowed; the runner detects foreign input and tags output as "interleaved".

## Gateway request path
```
Agent -> Gateway.chat(req)
  -> pick target (model + provider) from fallback chain
  -> KeyPool.acquire(provider)         (skip dead/cooling keys)
  -> RateLimiter.take(key)             (token bucket)
  -> Adapter.stream(req, key)
  -> on error: classify -> KeyPool.report(key, kind) -> retry next key -> next provider
  -> Telemetry.record(...)
```
Error classes: `auth` (401/403) -> dead; `credit` (402 / quota messages) -> exhausted; `rate` (429) -> cooldown; `server` (5xx/timeouts) -> short cooldown + retry; `client` (400) -> no rotation, surface to agent.

## Memory design
- `messages`, `sessions`, `memories` tables in SQLite.
- `memory_fts` (FTS5) for BM25; `memory_vec` (sqlite-vec) for embeddings.
- Embeddings: local model (e.g. via Ollama or a small ONNX model) by default; provider embeddings optional.
- Retrieval = BM25 top-k + vector top-k -> reciprocal rank fusion -> optional rerank -> inject with source IDs for citation.

## Orchestration
Supervisor agent decides: answer directly, or delegate.
- **Coder**: file tools + terminal.
- **Terminal Operator**: run/monitor commands, parse failures.
- **Researcher**: web_search, fetch_url, memory.
- **Tool-Hunter**: find_tool, install_tool.
Sub-agents return structured summaries to the supervisor to keep context small. HITL cards surface in the chat pane.

## Data locations (Windows)
- `%APPDATA%/Photon/config.json` settings
- `%APPDATA%/Photon/keys.enc` encrypted keys (safeStorage)
- `%APPDATA%/Photon/photon.db` SQLite
- `%APPDATA%/Photon/skills/` global skills
- `%USERPROFILE%/PhotonWorkspaces/<session-or-project>/` workspaces
- `%APPDATA%/Photon/tools/` installed tools
- `%APPDATA%/Photon/logs/` audit + app logs
