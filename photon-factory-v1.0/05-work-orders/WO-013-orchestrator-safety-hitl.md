# WO-013: Orchestrator, sub-agents, safety and human-in-the-loop

- **Phase:** Autonomy
- **Depends on:** WO-007, WO-008, WO-012
- **Requirements:** FR-ORCH-1, FR-SAFE-1, FR-SAFE-2, FR-SAFE-3, FR-SAFE-4
- **Estimate:** 4 days
- **Status:** [ ] todo

## Objective
Reel idea #3 (agent orchestration with escalation) applied: supervisor + specialists + approvals.

## Scope
- Supervisor prompt and delegation tool `delegate(agent, task)`
- Sub-agents: Coder, Terminal Operator, Researcher, Tool-Hunter with restricted tool sets and own step budgets
- Sub-agents return structured summaries to protect supervisor context
- SafetyService: rule-based risk classifier for commands/paths/installs, blocked list, approval modes
- Approval cards: exact action, reason, 'approve once / always for this session / deny'
- Audit log table + viewer
- Optional parallel sub-agents (stretch)
- From WO-012: a basic block on installs typed into run_command already exists (agent/install-guard.ts, pattern based). WO-013 replaces it with real risk tiers and approval modes, and covers what patterns cannot: obfuscated or downloaded scripts

## Acceptance criteria
- [ ] Task needing code + research + install completes via delegation with visible agent labels
- [ ] Classifier test table: 60+ commands correctly tiered
- [ ] Blocked commands can never run even in Auto mode
- [ ] Denied action is reported to agent and it replans
- [ ] Audit log shows every tool call with decision

## Input artifacts
- `03-flowcharts/08-orchestration.mmd`
- `02-architecture/security.md`

## Output artifacts
- orchestrator.ts
- classifier.ts + tests
- approvals UI
- audit viewer

## Verify first
- Decide parallel vs sequential sub-agents for v1 (recommend sequential).

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
