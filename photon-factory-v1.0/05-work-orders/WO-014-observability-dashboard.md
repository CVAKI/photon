# WO-014: Observability, budgets and dashboard

- **Phase:** Ship
- **Depends on:** WO-006
- **Requirements:** FR-OBS-1, FR-OBS-2
- **Estimate:** 2 days
- **Status:** [~] built, waiting for the user's tests in the app

## Objective
Make the gateway visible: usage, cost, latency, errors, key health.

## Scope
- Record every request in `usage` (tokens, latency, ok, cost estimate from a price table)
- Dashboard panel: charts by provider/model/key; error rate; key timeline
- Budget alerts per key/session/day
- Optional OpenTelemetry export (off by default)
- Price table JSON editable by user

## Acceptance criteria
- [x] Dashboard updates live during chat (unit-tested; live check in the app pending)
- [x] Budget cap warns at 80% and blocks at 100% if enabled (unit-tested)
- [x] Metrics queries stay fast with 100k rows (unit-tested)

## Input artifacts
- `06-artifacts/memory.sql (usage, key_events)`

## Output artifacts
- telemetry/metrics.ts
- Dashboard panel

## Verify first
- Current model prices; treat cost as an estimate.

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
