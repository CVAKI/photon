# WO-010: Memory: sessions, long-term, hybrid retrieval

- **Phase:** Intelligence
- **Depends on:** WO-007
- **Requirements:** FR-MEM-1, FR-MEM-2, FR-MEM-3, FR-MEM-4, FR-MEM-5
- **Estimate:** 4 days
- **Status:** [ ] todo

## Objective
Remember past work and retrieve it well. Reel idea #2 (hybrid RAG with citations) applied.

## Scope
- SQLite schema from artifact; migrations
- Memory extraction at end of turn (LLM call, small model, dedupe)
- Embeddings: local model default; provider optional
- Hybrid retrieval: FTS5 BM25 + sqlite-vec + RRF + optional rerank
- Citations: injected hits carry [mem:ID]; UI shows sources
- Context compaction: summarize old turns near limit
- Memory panel: browse/search/edit/delete/export, on/off toggle
- Also index workspace code chunks for `search_files` semantic mode (stretch)

## Acceptance criteria
- [ ] Seed 50 memories; query returns the right one in top 3 for exact-term AND paraphrased queries
- [ ] Disabling memory stops reads and writes
- [ ] Compaction keeps conversation under limit without losing the latest 10 turns
- [ ] Export produces readable JSON/MD

## Input artifacts
- `06-artifacts/memory.sql`
- `03-flowcharts/06-memory-hybrid-retrieval.mmd`

## Output artifacts
- memory-service.ts
- retrieval.ts + tests
- compactor.ts
- Memory panel

## Verify first
- sqlite-vec Windows binary availability for Electron; else use LanceDB.

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
