# WO-005: Provider adapters and model discovery

- **Phase:** Providers
- **Depends on:** WO-001
- **Requirements:** FR-PROV-1, FR-PROV-2, FR-PROV-3, FR-PROV-4
- **Estimate:** 3 days
- **Status:** [~] built; live check with real keys pending

## Objective
Talk to Anthropic, OpenAI, OpenRouter, Groq, Venice (and Ollama) behind one interface; fetch models from a key.

## Scope
- Implement ProviderAdapter per provider (streaming + tool calls normalized to StreamChunk)
- OpenAI-compatible base adapter reused by OpenAI, OpenRouter, Groq, Venice
- Anthropic adapter (Messages API, tool_use blocks)
- listModels per provider; normalize id/name/context/tools/vision
- Error classification per provider (credit messages differ)
- Providers UI: paste key -> fetch -> searchable model dropdown

## Acceptance criteria
- [ ] Each adapter passes the same contract test suite against a mock server
- [ ] Invalid key shows error and is not saved
- [ ] Model list appears within 3s for valid key
- [ ] Tool-call round trip works on at least 3 providers (manual)

## Input artifacts
- `06-artifacts/src/provider-adapter.ts`
- `03-flowcharts/05-model-discovery.mmd`

## Output artifacts
- gateway/adapters/*.ts
- Providers panel

## Verify first
- Every endpoint, header and streaming format in provider-adapter.ts comment against live docs.

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
