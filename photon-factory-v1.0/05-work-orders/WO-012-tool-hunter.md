# WO-012: Tool discovery and install (git / npm / pip / winget)

- **Phase:** Intelligence
- **Depends on:** WO-004, WO-008, WO-011
- **Requirements:** FR-TOOLS-1, FR-TOOLS-2, FR-TOOLS-3
- **Estimate:** 3 days
- **Status:** [ ] todo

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
- [ ] Ask for 'HEIC to JPG tool' -> candidates shown with evidence
- [ ] Approve -> installed, verified, listed in registry
- [ ] Deny -> agent tries alternative
- [ ] Install never touches system-wide locations unless user confirms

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
