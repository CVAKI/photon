# IPC Contracts
All channels are namespaced and validated with zod in main. Renderer calls `window.photon.<ns>.<fn>()`.

| Channel | Direction | Payload | Purpose |
|---|---|---|---|
| `term:create` | R->M | `{shell?, cwd?, agent?:boolean}` -> `{id}` | open terminal |
| `term:write` | R->M | `{id, data}` | user keystrokes |
| `term:resize` | R->M | `{id, cols, rows}` | |
| `term:data` | M->R | `{id, data}` | PTY output stream |
| `term:exit` | M->R | `{id, code}` | |
| `agent:send` | R->M | `{sessionId, text, attachments?}` | user message |
| `agent:stop` | R->M | `{sessionId}` | abort |
| `agent:event` | M->R | `AgentEvent` | token, tool_call, tool_result, approval_request, done, error |
| `approval:respond` | R->M | `{requestId, decision}` | approve / deny / always |
| `provider:saveKey` | R->M | `{provider, label, key}` -> `{keyId, models}` | store + discover |
| `provider:listKeys` | R->M | -> masked keys + health | |
| `provider:models` | R->M | `{provider}` -> `Model[]` | |
| `gateway:setChain` | R->M | `Target[]` | fallback chain |
| `skills:list/get/save/delete/import` | R->M | | |
| `memory:search/list/edit/delete/export` | R->M | | |
| `workspace:get/set/open` | R->M | | |
| `tools:registry` | R->M | | installed tools |
| `metrics:summary` | R->M | `{range}` | dashboard data |

See `06-artifacts/src/ipc-channels.ts` for the typed version.


## Reach channels (v1.1)
| Channel | Direction | Payload |
|---|---|---|
| `web:state` | main -> renderer | `{ visible, url, loading, controlledByAgent, handoff?: { id, instruction } }` |
| `web:show` | renderer -> main | `{ visible }` (user returns to the terminal) |
| `web:stop` | renderer -> main | detach the agent and end the turn |
| `web:handoff-done` | renderer -> main | `{ id, result: 'done' | 'cannot' }` |
| `inspector:event` | main -> renderer | console line, network entry, DOM change |
| `inspector:eval` | renderer -> main | `{ expression }` (user Console; runs in the page only) |
| `shell:list` | renderer -> main | installed WSL distros and default |
