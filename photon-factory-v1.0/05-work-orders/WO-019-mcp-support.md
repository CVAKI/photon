# WO-019: MCP (Model Context Protocol) client

- **Phase:** Upgrades (post-v1)
- **Depends on:** WO-007, WO-013
- **Requirements:** FR-UP-4
- **Estimate:** 3 days
- **Status:** [x] done, tested on Windows. Not done: installing MCP servers through Tool-Hunter (optional), OAuth for HTTP servers, MCP tools for sub-agents.

## Objective
Plug in existing tool servers (databases, browsers, GitHub, files) without custom code.

## Scope
- MCP client over stdio and HTTP transports
- Settings UI: add/remove servers, env vars, enable per workspace
- Tools from servers appear in the registry with namespaced names; schema passed to the model
- Every MCP tool call goes through the same risk classifier and approvals
- Server lifecycle: spawn via the app (not the agent terminal), health check, restart, log viewer
- Optional: install an MCP server through Tool-Hunter (approval)

## Acceptance criteria
- [ ] Connect a filesystem or fetch MCP server; agent lists and calls its tools
- [ ] Unapproved destructive MCP tool call triggers an approval card
- [ ] Crashed server is detected and restarted; agent gets a clear error
- [ ] Secrets for servers stored in the key vault

## Input artifacts
- `02-architecture/security.md`

## Output artifacts
- mcp/client.ts
- MCP settings panel

## Verify first
- Current MCP spec version, official TypeScript SDK, transport support.

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
