# Phot(γ)n — Vision

## One-liner
A Claude-Code-style desktop agent for Windows, with a real terminal the agent can drive and see.

## Problem
CLI coding agents live inside one terminal; chat apps can't touch your machine. Phot(γ)n puts both side by side: you watch a real PowerShell session while the agent types into it, reads results, and corrects itself.

## Core ideas
1. **Split screen**: Terminal (left) + Agent chat (right).
2. **Closed feedback loop**: agent command -> real terminal -> output + exit code -> back to agent.
3. **Own workspace**: each session gets an allocated folder (like Claude's sandbox) where the agent creates and edits files.
4. **Skills**: drop `.md` files into a Skills section; the agent loads them on demand.
5. **Many providers**: Claude, OpenAI, OpenRouter, Groq, Venice AI. Paste a key -> models auto-fetched -> pick one.
6. **Key rotation**: multiple keys per provider; automatic switch on failure or exhausted credit.
7. **Memory**: remembers past sessions and facts, retrieved with hybrid search.
8. **Self-extending**: searches git/npm/pip for tools and installs them (with approval).
9. **Web search**: DuckDuckGo tool for fresh information.

## Non-goals (v1)
- No cloud backend, accounts, or sync. Everything local.
- No macOS/Linux builds (kept possible, not tested).
- No mobile.

## Success metrics
- Agent completes a "create project, install deps, run tests, fix failure" task with zero manual terminal typing.
- Key rotation recovers from a forced 429/402 in under 2 seconds with no user-visible error.
- Cold start under 3 seconds; terminal keystroke latency indistinguishable from native.

## The 3 reel ideas, mapped into Phot(γ)n
| Reel idea | Phot(γ)n component |
|---|---|
| 1. LLM Gateway with fallback routing (budgets, rate limits, failover, OpenTelemetry, Grafana, Ollama) | **Phot(γ)n Gateway**: in-process gateway between agent and providers. Key pool, rotation, fallback chain across providers, token-bucket rate limits, per-key budgets, local metrics dashboard (OTel-compatible export optional), Ollama as offline fallback. WO-005, WO-006, WO-014 |
| 2. RAG pipeline with hybrid search (dense + BM25 + rerank, citations) | **Phot(γ)n Memory**: SQLite FTS5 (BM25) + vector index + rerank, used for long-term memory, workspace code search, and skills retrieval. Answers cite memory/file sources. WO-010 |
| 3. Agent orchestration (supervisor, tools, persistent memory, human-in-the-loop) | **Phot(γ)n Orchestrator**: supervisor agent delegating to Coder, Terminal Operator, Researcher, Tool-Hunter sub-agents; risky actions escalate to the user for approval. WO-007, WO-013 |

### Desktop adaptations of the reel stacks
Reels use server tech. Phot(γ)n is a local app, so: Redis -> in-memory token bucket; Celery -> in-process job queue; PostgreSQL -> SQLite; ChromaDB/Qdrant -> sqlite-vec (or LanceDB); Grafana -> built-in dashboard pane; FastAPI -> Electron main-process services.
