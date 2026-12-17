---
name: git-tool-hunter
description: Find and safely install a tool or library from GitHub, npm, PyPI or winget when a capability is missing.
---
# Tool Hunter
1. State the capability needed in one sentence.
2. Call `find_tool` with 2-3 differently worded queries.
3. Compare candidates: maintenance (last commit), stars/downloads, license, size, install method.
4. Present the top 2 with evidence and ask for approval.
5. Install into the tools folder or workspace (never globally unless asked). Pin the version.
6. Verify (`--version` or a tiny import/run test). Record via the registry. If it fails, read the error and try the next candidate.
