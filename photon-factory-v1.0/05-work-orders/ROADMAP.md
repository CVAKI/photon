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
| WO-012 | Tool discovery and install (git / npm / pip / winget) | Intelligence | WO-004, WO-008, WO-011 | 3 days | [ ] |
| WO-013 | Orchestrator, sub-agents, safety and human-in-the-loop | Autonomy | WO-007, WO-008, WO-012 | 4 days | [ ] |
| WO-014 | Observability, budgets and dashboard | Ship | WO-006 | 2 days | [ ] |
| WO-015 | Packaging, auto-update, QA and release | Ship | WO-013, WO-014 | 3 days | [ ] |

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
001 -> 002 -> 003 -> 004 -> 005 -> 006 -> 007 (MVP core) -> 008 -> 009 (MVP done) -> 010 -> 011 -> 012 -> 013 -> 014 -> 015

Total estimate: roughly 35 working days for one developer, less with an AI coding agent doing the first pass of each WO.

## Phase 7: Upgrades (post-v1)
| WO | Title | Depends | Est | Status |
|---|---|---|---|---|
| WO-016 | Checkpoints and one-click rollback | WO-008, WO-013 | 2.5 days | [ ] |
| WO-017 | Verification loop (tests, lint, type-check before 'done') | WO-004, WO-007, WO-008 | 3 days | [ ] |
| WO-018 | Diff review and plan-first mode | WO-008, WO-013 | 3 days | [ ] |
| WO-019 | MCP (Model Context Protocol) client | WO-007, WO-013 | 3 days | [ ] |
| WO-020 | Prompt caching and smart model routing | WO-006, WO-007 | 3 days | [ ] |
| WO-021 | Code map and language diagnostics | WO-008, WO-010 | 4 days | [ ] |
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

