---
name: code-review
description: Review code in the workspace for bugs, security issues and style; produce a prioritized list. Use when the user asks for a review or "check my code".
---
# Code Review
1. `list_dir` and `search_files` to find changed or relevant files.
2. Read each file fully before commenting.
3. Report in this order: Bugs, Security, Performance, Readability. Each item: file:line, problem, fix.
4. If tests exist, run them with `run_command` and include results.
5. Offer to apply fixes; use `edit_file` only after the user agrees.
