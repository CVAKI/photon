# WO-007: Agent runtime, tool registry and streaming loop

- **Phase:** Core loop
- **Depends on:** WO-004, WO-006
- **Requirements:** FR-AGENT-5, FR-WS-2
- **Estimate:** 3 days
- **Status:** [~] built; unit-tested with a fake model and fake tools; live demo on Windows pending

## Objective
The loop that makes Phot(γ)n an agent: model call -> tools -> results -> repeat.

## Scope
- AgentRuntime with step budget, abort, streaming events to UI
- Tool registry with zod schemas; tools: run_command, read_terminal, send_keys, stop_job
- System prompt assembly from template
- Tool result size limits and error formatting
- Session persistence hook (writes messages/tool_calls)
- Chat UI renders tool calls/results live

## Acceptance criteria
- [ ] End-to-end demo: 'create hello.js and run it' -> file written, command visible in terminal, result summarized
- [ ] Stop button halts within 1s and kills running command
- [ ] Invalid tool args return a corrective error to the model, not a crash
- [ ] Step budget enforced

## Input artifacts
- `06-artifacts/system-prompt.md`
- `06-artifacts/src/tool-registry.ts`
- `03-flowcharts/02-agent-loop.mmd`

## Output artifacts
- runtime.ts
- tools/*.ts
- ChatPane wired

## Verify first
- Tool-call formats per provider handled by adapters, not here.

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
