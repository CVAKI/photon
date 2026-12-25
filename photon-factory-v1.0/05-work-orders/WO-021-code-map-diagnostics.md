# WO-021: Code map and language diagnostics

- **Phase:** Upgrades (post-v1)
- **Depends on:** WO-008, WO-010
- **Requirements:** FR-UP-6
- **Estimate:** 4 days
- **Status:** [x] done, tested on Windows. Not done: eslint and pyright in get_diagnostics, the LSP client, the verify-before-done hook. find_references is a text match.

## Objective
The agent navigates large codebases cheaply and sees real compiler errors.

## Scope
- tree-sitter symbol index (functions, classes, exports) updated on file change
- Tools: `find_symbol`, `list_symbols(file)`, `find_references` (best effort)
- Repo map summary injected into context (size-capped)
- Diagnostics: run tsc/eslint/pyright/ruff when present and expose `get_diagnostics`; optional LSP client
- Hook into verify-before-done

## Acceptance criteria
- [ ] On a 2k-file repo, `find_symbol` answers in < 200 ms
- [ ] Agent locates a function and edits it without reading unrelated files (check tool log)
- [ ] Diagnostics tool returns structured errors with file/line
- [ ] Index survives restart and updates incrementally

## Input artifacts
- `01-requirements/PRD.md`

## Output artifacts
- codemap/*.ts
- diagnostics tool

## Verify first
- tree-sitter Node bindings on Electron/Windows (native vs WASM).

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
