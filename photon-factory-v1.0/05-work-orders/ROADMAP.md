# Roadmap

| WO | Title | Phase | Depends | Est | Status |
|---|---|---|---|---|---|
| WO-001 | Project scaffold (Electron + React + TypeScript) | Foundation | - | 0.5 day | [x] |
| WO-002 | App shell and split layout | Foundation | WO-001 | 1 day | [x] (native rebuild moved to WO-003) |
| WO-003 | Real terminal (node-pty + xterm.js) | Core loop | WO-001, WO-002 | 1.5 days | [x] real PowerShell verified on Windows (ipconfig); remaining checks (less, big output, no orphan shells) still worth a pass |
| WO-004 | Agent command runner with output feedback | Core loop | WO-003 | 2 days | [x] verified on Windows (exit codes, prompts, timeout, Ctrl+C, truncation, clean output); |
| WO-005 | Provider adapters and model discovery | Providers | WO-001 | 3 days | [~] built; contract-tested against mock servers; live check with real keys pending |
| WO-006 | Gateway: key vault, rotation, fallback, rate limits | Providers | WO-005 | 3 days | [~] complete in code: pool, strategies, budgets, priority order, rate limiter, fallback chain, key health UI, toast; 20 new tests pass; live rotation check on Windows pending |
| WO-007 | Agent runtime, tool registry and streaming loop | Core loop | WO-004, WO-006 | 3 days | [~] AgentRuntime, tool registry (6 terminal tools), prompt, Stop, step budget, live chat built; 25 new tests pass; live demo on Windows pending (file tools come with WO-008) |
| WO-008 | Workspace sandbox and file tools | Workspace | WO-007 | 2 days | [x] checked on Windows |
| WO-009 | Skills section (.md skills) | Workspace | WO-007, WO-008 | 2 days | [x] checked on Windows; folder drag-drop not built |
| WO-010 | Memory: sessions, long-term, hybrid retrieval | Intelligence | WO-007 | 4 days | [~] built with node:sqlite and in-process cosine (no sqlite-vec); paraphrase search needs Ollama; rerank, provider embeddings and code indexing not built; live check pending |
| WO-011 | Web search (DuckDuckGo) and page fetch | Intelligence | WO-007 | 1.5 days | [ ] |
| WO-012 | Tool discovery and install (git / npm / pip / winget) | Intelligence | WO-004, WO-008, WO-011 | 3 days | [x] find_tool, install_tool, list_tools, approval with evidence, verify, registry, Tools panel (list, update, uninstall) built in TypeScript; searches checked live against npm, PyPI and GitHub; checked live on Windows 19 Dec 2026: npm, pip and git installs, verify, approval cards (incl. SYSTEM-WIDE winget dialog and Cancel), Tools panel Update and Uninstall, nested-PowerShell guard, untrusted-web-content guard, git uninstall with read-only files. FIX ROUND built and unit-tested (359 tests): one clear 'winget is not installed' message plus a stop-retrying rule; no web-page answers for a 'winget only' request; installs and removals typed into run_command are blocked (npm -g, pip, winget, choco, Install-Script, iex downloads), so the agent can never install a substitute without the approval card; find_tool retries 5xx, says 'search failed, not proof', looks up exact npm names, folds winget release branches, reads the real license/publisher with winget show, and marks wrong-direction or other-OS hits; install results and the Tools list say how to use each tool (command / library / source only); install dialog shows description, license, publisher and that the agent chose it; memory step repairs a cut-off reply, retries once and keeps a short summary; agent gets read-only access to the tools folder and an uninstall_tool that asks first; git uninstall clears read-only flags. The `$_` loss was the model wrapping commands in a nested powershell -Command (the outer quotes swallow `$_`), not an app bug: the guard and the prompt now say so. ROUND 2 (from the live retest on 19 Dec 2026, which confirmed: install block, folded winget list with license, OS warning, agent uninstall incl. git, read-only tools folder): fixed a junk winget row ('<additional entries truncated...>' became a fake package), the agent installing after a find-only request, no PATH refresh after a winget install, no usage hint for tools installed before the fix, and the memory notice now shows what the model answered. ROUND 3 (live retest 19 Dec 2026, 3 checks): find-only stops and shows the list (passed), install result says SOURCE CODE ONLY (passed); failed: ffmpeg not found after 'already installed' because PATH was refreshed only after a fresh winget install, and an older entry kept stale usage text. Fixed: PATH is refreshed (additive, with the WinGet Links folder) also when a winget tool is already installed, usage text is worked out again each time, curl/wget/Invoke-WebRequest downloads of programs and archives are blocked, memory extraction prompt skips errors and app limits and logs output tokens for an empty reply (cause of the empty replies still unknown). ROUND 3 live retest passed on 20 Dec 2026: ffmpeg runs by name right after an 'already installed' answer, and curl/zip downloads by hand are blocked. Agent uninstall confirmed live earlier (git and pip). Uninstall box confirmed live 20 Dec 2026 (Uninstall removes, Cancel keeps and the agent does not retry). The memory 'empty reply' cause is still unknown (logged for later). Terminal-install gap (test 9) is closed by the guard; full risk tiers stay in WO-013. The 'winget not installed' message is unit-tested only (winget works on the test PC). PyPI has no search API (exact-name lookups only) |
| WO-013 | Orchestrator, sub-agents, safety and human-in-the-loop | Autonomy | WO-007, WO-008, WO-012 | 4 days | [ ] PART A (safety) built and unit-tested, not yet checked live: rule-based command classifier (safe / approval / blocked, 200+ table rows incl. obfuscation: encoded and nested PowerShell, computed names, variables, here-strings, pipes into Remove-Item, inline node/python code), approval modes (Ask always, Ask for risky = default, Auto; Auto still asks for installs, downloaded or hidden code, system changes and anything outside the allowed folders), blocked list that never runs in any mode, approval cards (Approve once / Always for this session / Deny; a denial goes back to the agent so it replans; Stop closes open cards), audit log in memory.db (every tool call with tier, mode and decision) with viewer in Settings; replaces install-guard.ts (kept only for setups without the safety service). Part A changes: installs typed into run_command now show a card (they were refused outright). PART B (delegation: supervisor, delegate(agent, task), Coder / Terminal Operator / Researcher / Tool-Hunter with own tool sets and step budgets, agent labels in the chat, sequential) NOT built yet. Live check 21 Dec 2026 (partial): cards, Approve and Deny, safe commands without a card, download card denied and the agent did not retry. Not seen live yet: Always for this session, Ask always, Auto, Stop on an open card, audit viewer, and a blocked command (the model refused it before the app saw it). git clean, reset --hard, checkout/restore and rebase now ask in every mode (the test workspace sits inside a git repo rooted at the home folder). Gaps: slash commands typed by the user in the chat (/run) go straight to the terminal and are not gated or logged; no LLM second opinion for ambiguous commands; code inside scripts the agent wrote and then runs (node x.js) is not read; `cmd` syntax is only approximated; running tools (ffmpeg etc.) are 'unknown program' unless installed through install_tool |
| WO-014 | Observability, budgets and dashboard | Ship | WO-006 | 2 days | [ ] |
| WO-015 | Packaging, auto-update, QA and release | Ship | WO-013, WO-014 | 3 days | [~] installer, icons, single instance, CI file, user guide, last-chat restore built and checked on Windows; onboarding in progress; auto-update, e2e, security checklist, clean-PC test pending |

## Phase 6b: Reach (v1.1, after WO-015)
| WO | Title | Depends | Est | Status |
|---|---|---|---|---|
| WO-028 | Linux shell for the agent (WSL) | WO-004, WO-013, WO-015 | 3 days | [~] one-click setup and run_linux built, unit-tested; not run against real WSL yet |
| WO-029 | Agent web view and previews | WO-007, WO-013, WO-015 | 4 days | [ ] |
| WO-030 | Inspector for agent and user (console, DOM, network) | WO-029 | 3 days | [x] |
| WO-031 | Human handoff in the web view | WO-029, WO-030 | 2 days | [ ] |

WO-022 (Playwright browser tool) is superseded by WO-029..031: the user must see the page and take over, so the browser is Electron's own web view, not a separate Playwright window. Keep WO-022 only for headless test runs, if ever.

## Dependency graph
```mermaid
flowchart LR
  W1["WO-001 project-scaffold"]
  W2["WO-002 app-shell-split-layout"]
  W3["WO-003 terminal-service"]
  W4["WO-004 terminal-runner-feedback"]
  W5["WO-005 provider-adapters-model-discovery"]
  W6["WO-006 gateway-key-rotation"]
  W7["WO-007 agent-core-loop"]
  W8["WO-008 workspace-file-tools"]
  W9["WO-009 skills-system"]
  W10["WO-010 memory-hybrid-search"]
  W11["WO-011 web-search-duckduckgo"]
  W12["WO-012 tool-hunter"]
  W13["WO-013 orchestrator-safety-hitl"]
  W14["WO-014 observability-dashboard"]
  W15["WO-015 packaging-qa-release"]
  W1 --> W2
  W1 --> W3
  W2 --> W3
  W3 --> W4
  W1 --> W5
  W5 --> W6
  W4 --> W7
  W6 --> W7
  W7 --> W8
  W7 --> W9
  W8 --> W9
  W7 --> W10
  W7 --> W11
  W4 --> W12
  W8 --> W12
  W11 --> W12
  W7 --> W13
  W8 --> W13
  W12 --> W13
  W6 --> W14
  W13 --> W15
  W14 --> W15
```

## Suggested order
001 -> 002 -> 003 -> 004 -> 005 -> 006 -> 007 (MVP core) -> 008 -> 009 (MVP done) -> 010 -> 011 -> 012 -> 013 -> 014 -> 015 -> 028 -> 029 -> 030 -> 031 (then the Upgrades below)

Total estimate: roughly 35 working days for one developer, less with an AI coding agent doing the first pass of each WO.

## Phase 7: Upgrades (post-v1)
| WO | Title | Depends | Est | Status |
|---|---|---|---|---|
| WO-016 | Checkpoints and one-click rollback | WO-008, WO-013 | 2.5 days | [ ] |
| WO-017 | Verification loop (tests, lint, type-check before 'done') | WO-004, WO-007, WO-008 | 3 days | [ ] |
| WO-018 | Diff review and plan-first mode | WO-008, WO-013 | 3 days | [x] |
| WO-019 | MCP (Model Context Protocol) client | WO-007, WO-013 | 3 days | [x] |
| WO-020 | Prompt caching and smart model routing | WO-006, WO-007 | 3 days | [x] |
| WO-021 | Code map and language diagnostics | WO-008, WO-010 | 4 days | [x] |
| WO-022 | Browser tool (Playwright) with screenshots | WO-007, WO-013 | 3 days | [ ] |
| WO-023 | Parallel agents with git worktrees | WO-013, WO-016 | 4 days | [ ] |
| WO-024 | Hooks, slash commands and background tasks | WO-007, WO-013 | 3 days | [ ] |
| WO-025 | Context control, cost guard and UI performance | WO-010, WO-014, WO-020 | 3 days | [ ] |
| WO-026 | Optional sandbox and secret scanner | WO-013, WO-006 | 4 days | [ ] |
| WO-027 | Evaluation suite (regression tests for the agent) | WO-017, WO-020 | 3 days | [ ] |

### Upgrade dependency graph
```mermaid
flowchart LR
  U16["WO-016 checkpoints-undo"]
  U17["WO-017 verify-before-done"]
  U18["WO-018 diff-review-plan-mode"]
  U19["WO-019 mcp-support"]
  U20["WO-020 prompt-caching-routing"]
  U21["WO-021 code-map-diagnostics"]
  U22["WO-022 browser-tool"]
  U23["WO-023 parallel-agents-worktrees"]
  U24["WO-024 hooks-commands-background"]
  U25["WO-025 context-cost-performance"]
  U26["WO-026 sandbox-secret-scanner"]
  U27["WO-027 eval-suite"]
  W8 --> U16
  W13 --> U16
  W4 --> U17
  W7 --> U17
  W8 --> U17
  W8 --> U18
  W13 --> U18
  W7 --> U19
  W13 --> U19
  W6 --> U20
  W7 --> U20
  W8 --> U21
  W10 --> U21
  W7 --> U22
  W13 --> U22
  W13 --> U23
  U16 --> U23
  W7 --> U24
  W13 --> U24
  W10 --> U25
  W14 --> U25
  U20 --> U25
  W13 --> U26
  W6 --> U26
  U17 --> U27
  U20 --> U27
```

### Recommended upgrade order
1. **WO-016 checkpoints** and **WO-017 verify-before-done** (biggest safety/quality gain)
2. **WO-020 caching + routing** (cost/latency), **WO-018 diff/plan mode**
3. **WO-019 MCP**, **WO-021 code map**, **WO-024 hooks/commands**
4. **WO-022 browser**, **WO-025 cost guard + performance**, **WO-026 sandbox + scanner**
5. **WO-023 parallel agents**, **WO-027 eval suite** (start the eval suite early if you can; it guards every other change)

Added effort: roughly 40 working days for one developer.

## Notes from WO-005 (gaps and decisions)
- Endpoints, headers and stream formats were checked against the live docs in Dec 2026; the findings are in the comments at the top of each adapter (`src/main/gateway/adapters/`).
- OpenRouter's model list is public, so keys are checked with `GET /api/v1/key` instead.
- OpenAI, Groq and Ollama do not always report tool support in their model lists; those models show no tools badge. Use "Test tool calling" in the Providers panel to check a model for real.
- Anthropic: `temperature` is only sent when asked for, because the newest models reject it.
- The main process uses Node's `fetch`, which ignores the Windows system proxy. If a user is behind a corporate proxy this needs a proxy setting (not built).
- Keys are stored by `src/main/gateway/key-store.ts` (encrypted with Windows DPAPI via Electron safeStorage). Rotation, fallback, budgets and rate limits are WO-006; the saved keys are exposed to it through `ProviderService.keysFor`.
- The chat pane still uses the mock reply. Wiring it to a real model is WO-007.


## WO-014 notes (gaps, not built)
- Prices: only Anthropic models are in the built-in table (checked 2026-12-21). OpenAI, Groq, Venice and OpenRouter models count as "no price" (cost 0) until the user adds lines. Cache reads/writes, batch rates and long-context tiers are not modelled.
- A key's USD cap is per day and separate from the older token budget in the Providers panel.
- A running request is never cut off at the cap, so one call can overshoot. Providers that do not report token usage show 0 tokens.
- Latency is the time to the full answer, not time to first token.
