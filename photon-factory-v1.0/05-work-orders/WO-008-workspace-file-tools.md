# WO-008: Workspace sandbox and file tools

- **Phase:** Workspace
- **Depends on:** WO-007
- **Requirements:** FR-WS-1, FR-WS-2, FR-WS-3, FR-WS-4
- **Estimate:** 2 days
- **Status:** [ ] todo

## Objective
Give the agent its own allocated space to create and edit code safely.

## Scope
- WorkspaceService: create per-session/project folder, set cwd of agent terminal
- Path jail: resolve, realpath, reject `..` and symlink escapes, case-insensitive on Windows
- Tools: read_file (line ranges), write_file, edit_file (unique-match replace), list_dir, search_files (ripgrep or JS), delete_file (approval)
- Allowed-folders list in settings
- 'Open in Explorer / VS Code' buttons, file tree panel

## Acceptance criteria
- [ ] Attempts to write `..\..\x` or via symlink are rejected
- [ ] edit_file fails clearly on 0 or >1 matches
- [ ] Agent can scaffold and edit a multi-file project
- [ ] Workspace persists between sessions

## Input artifacts
- `01-requirements/PRD.md#Workspace`

## Output artifacts
- workspace-service.ts
- path-jail.ts + tests
- file tools
- file tree UI

## Verify first
- Windows path edge cases: UNC paths, 8.3 names, reserved names.

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
