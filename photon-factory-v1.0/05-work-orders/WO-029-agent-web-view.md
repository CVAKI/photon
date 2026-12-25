# WO-029: Agent web view (switchable left pane) and previews

- **Phase:** Reach (v1.1)
- **Depends on:** WO-007, WO-013, WO-015
- **Requirements:** FR-RE-4, FR-RE-5, FR-RE-6, FR-RE-7, FR-RE-8, FR-RE-12, FR-RE-13, FR-RE-14
- **Estimate:** 4 days
- **Status:** [ ] first part built, awaiting Windows test. Not done: audit log, download quarantine, approve-once, web_forward and web_wait, screenshots to vision models, close on New chat, approval for clicks that submit, DNS names that resolve to private addresses, plain-http preview of other ports.

## Objective
The left pane can switch from the terminal to a web view that only the agent opens, so the user watches the agent browse, test and show the pages it built.

## Scope
- Electron WebContentsView in the left pane; the agent tool `web_open` switches the pane, a button returns to the terminal at any time
- Isolated profile: separate in-memory session partition, no preload, nodeIntegration off, contextIsolation and sandbox on, no access to Photon IPC or the user's browser cookies
- Read-only URL bar, loading state, and a banner 'Agent is controlling this page' with a Stop button (detaches the agent and ends the turn)
- Tools: web_open(url), web_back, web_forward, web_reload, web_read (visible text + a numbered list of links and controls), web_screenshot, web_click(ref), web_type(ref, text), web_scroll, web_wait, web_close
- Preview of created pages: a loopback-only static server (127.0.0.1, random port) for one workspace folder, read-only, stopped when the chat ends; `web_open` accepts a workspace path and shows it
- URL policy from `06-artifacts/web-policy.default.json`: https and the loopback preview only; blocks file:, chrome:, devtools:, about: and private network ranges; new domains ask once (Approve once / Always / Deny)
- Popups open in the same view; downloads go to a quarantine folder inside the workspace and ask first; permission prompts (camera, location, notifications) are denied
- Page text is untrusted data: it is wrapped and labelled for the model; an instruction found in a page never acts by itself, and any action it asks for goes through the normal approval
- Audit log: every web tool call with URL and action; typed text from the agent is stored, text typed by the user never is

## Acceptance criteria
- [ ] Agent opens a site, reads it, clicks a link and the pane switches to the web view by itself
- [ ] Agent builds an HTML file, calls web_open on it and the user sees it rendered
- [ ] Navigating to file:///, a private IP or a blocked scheme is refused with a clear reason
- [ ] A new domain shows an approval card; Deny leaves the page unchanged and the agent replans
- [ ] Page cannot reach Photon APIs or the user's cookies (test page tries window.photon, require, fetch to localhost app ports)
- [ ] Closing the app or the chat leaves no preview server or web process running

## Input artifacts
- `02-architecture/security.md (Web view)`
- `06-artifacts/web-tools.schema.json`
- `06-artifacts/web-policy.default.json`

## Output artifacts
- web/web-view.ts, web/url-policy.ts, web/preview-server.ts
- Left pane switcher, WebPane component
- web_* tools in the registry

## Verify first
- WebContentsView inside the split layout (resize, focus, dark mode) and keyboard focus returning to the chat.

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
