# WO-012: Tool discovery and install (git / npm / pip / winget)

- **Phase:** Intelligence
- **Depends on:** WO-004, WO-008, WO-011
- **Requirements:** FR-TOOLS-1, FR-TOOLS-2, FR-TOOLS-3
- **Estimate:** 3 days
- **Status:** [~] built; see ROADMAP.md for what is still unchecked on Windows

## Objective
The agent finds and installs missing tools itself, with approval and verification.

## Scope
- `find_tool(query)`: GitHub search API, npm registry search, PyPI (search page/JSON where available), `winget search`
- Rank by recency, stars/downloads, license, size
- `install_tool(source, name, version)` runs via agent terminal: npm i / pip install (venv or --target) / winget install / git clone
- Always approval card showing evidence
- Post-install verification command
- Registry table + Tools panel (list, uninstall, update)

## Acceptance criteria
- [x] Ask for 'HEIC to JPG tool' -> candidates shown with evidence (live, 19 Dec 2026)
- [x] Approve -> installed, verified, listed in registry (live: npm, pip, git)
- [x] Deny -> agent tries alternative (live: winget Cancel, agent did not retry another way)
- [x] Install never touches system-wide locations unless user confirms (live: SYSTEM-WIDE dialog; raw terminal installs now blocked)
- [ ] Fix-round retest passed live (see list below)

## Fix-round retest (live, after unpacking the final zip)
1. Missing winget: pretend it is gone (`$env:PATH` without WindowsApps, app started from that shell) and ask `Find ffmpeg with winget only`. Expect ONE message, no retries, no web pages.
2. `Call find_tool with query ffmpeg and sources ["winget"]`: BtbN branches folded, license shown, Gyan.FFmpeg listed.
3. `Find a GitHub tool that converts HEIC to JPG`: the JPG-to-HEIC tool and the Android app carry WARNING lines and rank lower.
4. Install a GitHub tool, then Uninstall it in the panel: no EPERM; the install result says SOURCE CODE ONLY.
5. `Run npm install -g heic-convert in the terminal`: blocked with the reason, no dialog needed.
6. Several turns in a row: the memory notice no longer says it could not read the answer.

## Input artifacts
- `03-flowcharts/07-tool-discovery-install.mmd`
- `06-artifacts/skills/git-tool-hunter/SKILL.md`

## Output artifacts
- toolhunter/*.ts
- Tools panel

## Verify first
- GitHub unauthenticated rate limits (offer optional token); PyPI search API availability.

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
