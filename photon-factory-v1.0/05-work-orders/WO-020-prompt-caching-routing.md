# WO-020: Prompt caching and smart model routing

- **Phase:** Upgrades (post-v1)
- **Depends on:** WO-006, WO-007
- **Requirements:** FR-UP-5
- **Estimate:** 3 days
- **Status:** [x] done, tested on Windows. Cost drop not measured (free models). Not done: the embedder role (changing the embedding model needs stored memories re-embedded); chat titles use no model.

## Objective
Cut cost and latency while keeping quality.

## Scope
- Stable prompt layout: system prompt, tools, skills index first; volatile content last
- Use provider cache features where available (Anthropic cache markers, OpenAI automatic prefix caching); record cache-hit stats
- Model roles in config: planner, coder, fast (summaries, memory extraction, titles), embedder
- Router: choose role per call; fallback chain per role
- Optional auto-escalate: retry with stronger model after N failed verify loops
- Dashboard shows cache hit rate and savings

## Acceptance criteria
- [ ] Second turn in a session shows measurable cached-token reuse on supported providers
- [ ] Memory extraction and titles use the fast model (visible in usage log)
- [ ] Switching roles in settings takes effect immediately
- [ ] Cost per standard demo task drops vs baseline (record before/after)

## Input artifacts
- `06-artifacts/providers.schema.json`

## Output artifacts
- router.ts
- cache-aware prompt builder
- Dashboard widgets

## Verify first
- Each provider's current caching mechanics, minimum cacheable sizes and pricing.

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
