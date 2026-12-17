# WO-026: Optional sandbox and secret scanner

- **Phase:** Upgrades (post-v1)
- **Depends on:** WO-013, WO-006
- **Requirements:** FR-UP-11
- **Estimate:** 4 days
- **Status:** [ ] todo

## Objective
Contain untrusted code and stop secrets from leaking.

## Scope
- Sandbox mode: run agent commands inside WSL2 or Docker with the workspace mounted; toggle per workspace
- Network policy in sandbox (off / allow-list)
- Secret scanner on file writes, tool outputs and prompts: API keys, tokens, private keys, .env values; block or redact and warn
- Known-key detection using the user's own stored keys
- Report view of blocked/redacted events

## Acceptance criteria
- [ ] Command run in sandbox cannot see files outside the workspace
- [ ] Agent writing a string matching an API key pattern is blocked with a clear reason
- [ ] Stored API keys never appear in prompts, logs, or tool results (test with canary key)
- [ ] Sandbox unavailable (no WSL/Docker) is detected and explained

## Input artifacts
- `02-architecture/security.md`

## Output artifacts
- sandbox runner
- scanner.ts + tests

## Verify first
- WSL2/Docker detection and mount performance on Windows.

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
