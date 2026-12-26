# WO-031: Human handoff: the agent asks the user to act in the web view

- **Phase:** Reach (v1.1)
- **Depends on:** WO-029, WO-030
- **Requirements:** FR-RE-11, FR-RE-12, FR-RE-13
- **Estimate:** 2 days
- **Status:** [ ] built, awaiting Windows test. Not done: automatic bot-check detection, secret-leak grep test.

## Objective
When a step needs a person (I am not a robot, login, 2FA, payment, consent), the agent pauses, asks the user to do it in the view, and continues when told.

## Scope
- Tool `ask_user_to_act(instruction)`: switches to the web view, shows a banner with the instruction and buttons Done and Can't do this; the agent turn is paused, not ended
- While the user acts, agent input to the page is blocked and the view is fully interactive for the user
- The agent never solves CAPTCHAs or bot checks, and never enters passwords, 2FA codes or payment data itself; when it meets one it must call the handoff
- Privacy: nothing the user types or sees during a handoff is sent to the model; screenshots, DOM reads and network logs are suppressed until Done; the audit log records only that a handoff happened
- After Done the agent re-reads the page and continues; Can't do this returns a message so the agent picks another way or stops
- Timeout (default 10 minutes) ends the handoff with a message; Stop works at any time
- Detection hint: the agent prompt lists typical blockers; the banner also appears if the page shows a known bot-check frame

## Acceptance criteria
- [ ] Agent hits a bot check, the banner shows, the user ticks the box, presses Done and the agent continues
- [ ] During the handoff, no web_read or screenshot call returns page content
- [ ] A typed password never appears in logs, the audit log or any model request (checked by a test that greps them)
- [ ] Can't do this and the timeout both give the agent a clear result
- [ ] Stop during a handoff closes the banner and ends the turn

## Input artifacts
- `04-workflows/runtime-workflows.md (RW-7)`
- `03-flowcharts/11-web-handoff.mmd`
- `06-artifacts/system-prompt-reach.md`

## Output artifacts
- web/handoff.ts
- Banner UI
- ask_user_to_act tool
- Secret-leak test

## Verify first
- How to pause the agent loop on a tool call that waits for the user (same mechanism as approval cards).

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
