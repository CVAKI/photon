# Runtime Workflows (how Phot(γ)n behaves)

## RW-1 First run
1. Welcome -> choose workspace root.
2. Add provider key -> models fetched -> pick default.
3. Terminal opens PowerShell in workspace; chat ready.

## RW-2 Agent task ("create and test a CLI")
1. User sends task.
2. Supervisor plans; Coder writes files via `write_file`.
3. Terminal Operator runs `npm init -y`, `npm i`, `node test.js` in the visible terminal.
4. Output + exit code return; failure -> agent edits file -> reruns.
5. Done -> summary; memory extracts decisions.

## RW-3 Key failure
1. Request fails 402 on key A.
2. Gateway marks A `exhausted`, retries on key B instantly.
3. UI toast: "Key A out of credit, switched to B". Agent never sees the error.

## RW-4 Needs a tool
1. Agent: "No HEIC converter available".
2. `find_tool` -> candidates; approval card; install; verify; registry updated.

## RW-5 Session resume
1. User opens app next day -> sessions list.
2. New message references earlier work -> memory retrieval injects relevant notes with citations.

## RW-6 Safety escalation
1. Agent proposes `Remove-Item C:\Users\... -Recurse`.
2. Classifier: needs-approval (outside workspace). Card shows exact command + reason.
3. User denies -> agent receives denial and chooses another path.
