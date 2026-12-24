# WO-028: Linux shell for the agent (WSL)

- **Phase:** Reach (v1.1)
- **Depends on:** WO-004, WO-013, WO-015
- **Requirements:** FR-RE-1, FR-RE-2, FR-RE-3
- **Estimate:** 3 days
- **Status:** [ ] todo

## Objective
The agent can run Linux commands (bash, Kali tools) from the agent terminal, with the same output feedback and safety as PowerShell.

## Scope
- Detect WSL and installed distros (`wsl -l -v`); Settings shows them; default distro is a setting
- `run_command` gets a `shell` argument: powershell (default), cmd, wsl. A WSL tab opens in the terminal pane, labelled with the distro
- Command wrapper for bash: exit code, sentinel and timeout work like WO-004; ANSI cleaned; Ctrl+C reaches the Linux process
- Path mapping: workspace C:\\x becomes /mnt/c/x; commands start in the workspace
- POSIX rules added to the safety classifier: rm -rf on / or ~, dd, mkfs, fork bombs, chmod -R 777 /, curl|sh and wget|bash (approval), sudo (always asks), writes to /etc, /boot, /dev
- WSL interop guard: calls from Linux back into Windows (cmd.exe, powershell.exe, reg.exe) are classified as Windows commands
- No install of WSL or a distro without an approval card showing the exact command (`wsl --install -d kali-linux`); the agent explains and the user decides
- Security tools (nmap, etc.): the agent asks which target it may scan and refuses targets the user has not named; every run is in the audit log

## Acceptance criteria
- [ ] Agent runs `uname -a && ls` in WSL; exit code and output come back
- [ ] `rm -rf /` and `sudo` commands are blocked or ask, in every mode
- [ ] A Windows path in the workspace works as /mnt/c/... in the Linux shell
- [ ] No WSL installed: one clear message, nothing is installed silently
- [ ] Stop sends Ctrl+C to the Linux process; no orphan wsl.exe after quitting

## Input artifacts
- `02-architecture/security.md`
- `04-workflows/runtime-workflows.md (RW-8)`
- `06-artifacts/src (terminal runner)`

## Output artifacts
- terminal/wsl.ts, shell wrapper for bash
- POSIX rows in the classifier table
- Settings: WSL section

## Verify first
- `wsl.exe` argument quoting for non-ASCII paths and exit-code passthrough; node-pty with wsl.exe on Windows 10 and 11.

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
