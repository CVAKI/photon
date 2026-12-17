# WO-009: Skills section (.md skills)

- **Phase:** Workspace
- **Depends on:** WO-007, WO-008
- **Requirements:** FR-SKILL-1, FR-SKILL-2, FR-SKILL-3, FR-SKILL-4
- **Estimate:** 2 days
- **Status:** [ ] todo

## Objective
Users add .md skills; the agent loads them on demand and can author new ones.

## Scope
- SkillService: scan global + workspace skills; parse front-matter; hot reload on change
- Skills panel: list, create, edit (markdown editor), import via drag-drop, delete
- Prompt gets index only; `load_skill` tool returns full content
- `create_skill`/update tool with approval
- Ship the two sample skills

## Acceptance criteria
- [ ] Drop a .md with front-matter -> appears in list within 1s
- [ ] Agent given a matching task calls load_skill before acting (observable in tool log)
- [ ] Malformed front-matter shows a validation error, doesn't crash
- [ ] Skill-authoring by agent requires approval in default mode

## Input artifacts
- `06-artifacts/skills/*`
- `03-flowcharts/09-skills-flow.mmd`

## Output artifacts
- skill-service.ts
- Skills panel
- load_skill / create_skill tools

## Verify first
- Decide folder layout: single .md allowed (treated as SKILL.md) plus folder form.

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
