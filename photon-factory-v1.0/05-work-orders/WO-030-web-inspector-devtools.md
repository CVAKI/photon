# WO-030: Inspector for the agent and the user (console, DOM, network)

- **Phase:** Reach (v1.1)
- **Depends on:** WO-029
- **Requirements:** FR-RE-9, FR-RE-10, FR-RE-14
- **Estimate:** 3 days
- **Status:** [ ] agent tools built, awaiting Windows test. Not done: Inspector panel, live element highlight, response bodies, automatic fix loop.

## Objective
Full inspector access to the web view for the agent, and the same panels for the user: console that can run commands, elements, network and storage.

## Scope
- Use the Chrome DevTools Protocol through `webContents.debugger`, attached only to the web view, detached when it closes
- Agent tools: web_console (read logs, filter by level), web_eval(expression) runs JavaScript in the page and returns the result, web_dom(selector) returns outer HTML and computed styles, web_network (requests, status, timing, failures, bodies capped in size), web_storage (read cookies, localStorage, sessionStorage of the page's own profile), web_perf (load timing, errors count)
- User Inspector panel under the web view: Console with an input line (history, Ctrl+L clears), Elements tree with live highlight, Network table, Storage
- The agent's console and eval calls appear in the same Console, marked as agent, so the user sees what it ran
- Limits: eval results and bodies are size-capped; secrets-looking values (tokens, passwords) are masked in what goes to the model and the audit log; eval runs only in the page, never in the app
- Console error detected by the agent starts a fix loop with the dev server (replaces the Playwright idea in WO-022)

## Acceptance criteria
- [ ] Agent reads a console error from its own page, fixes the file, reloads and the error is gone
- [ ] `web_eval('document.title')` returns the title; the same line typed by the user in the Console works
- [ ] Network tab shows a failed request that the agent then reports with status code
- [ ] Eval and DOM calls cannot reach outside the web view
- [ ] Password fields and Authorization headers are masked in model input and logs

## Input artifacts
- `06-artifacts/web-tools.schema.json`
- `02-architecture/security.md (Web view)`

## Output artifacts
- web/inspector.ts (CDP wrapper)
- Inspector panel (Console, Elements, Network, Storage)
- web_console / web_eval / web_dom / web_network / web_storage / web_perf tools

## Verify first
- CDP domains that work for a WebContentsView session (Runtime, DOM, CSS, Network, Page, Storage) and the cost of keeping the debugger attached.

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
