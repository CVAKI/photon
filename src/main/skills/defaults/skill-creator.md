---
name: skill-creator
description: Use this skill when the user wants to create a new skill, improve an existing SKILL.md, or turn a repeated workflow into a reusable skill for an agent. Triggers include "make a skill for", "write a SKILL.md", "turn this process into a skill".
---

> **In Photon (Windows PowerShell 5.1, no bash):** create files with `write_file`, then run Python with `python path\file.py` (not `python3`, not heredocs). Save deliverables in `outputs\` and scratch files in `scratch\` inside the workspace (first: `New-Item -ItemType Directory -Force outputs, scratch`). Linux tools (`apt-get`, `ls`, `grep`, `sed`, `head`) do not exist: use `pip install` for Python packages and `find_tool` for programs. Say a file exists only after you have listed it.

# Skill Creator

A skill is a folder with a `SKILL.md` file (and optional scripts and reference files) that teaches an agent how to do one kind of task well. The agent reads the `description` to decide when to use it, then reads the body when it triggers.

## Folder layout
```
my-skill/
  SKILL.md            # required: frontmatter + instructions
  scripts/            # optional: helper code the agent can run
  references/         # optional: longer docs loaded only when needed
  assets/             # optional: templates, fonts, sample files
```

## SKILL.md format
```markdown
---
name: my-skill-name
description: Use this skill when <situations and trigger words>. Covers <what it does>. Do not use for <near-miss cases>.
---

# Title

## Workflow
1. ...

## Code
...

## Gotchas
...
```
Frontmatter rules:
- `name`: lowercase letters, digits, hyphens; must match the folder name.
- `description`: the most important line. State **when** to use it, with the words users actually say, and **when not to**. Keep under about 500 characters.

## How to write a good skill
1. **Start from real tasks.** Do the task manually once with the agent, note what worked and what failed, then write it down.
2. **Be concrete.** Exact commands, runnable code, file paths, expected output. The agent should be able to copy and run.
3. **Put the common path first**, edge cases later.
4. **List gotchas** that cost time (library quirks, silent failures, encoding problems).
5. **Include a verification step** so the agent checks its own output.
6. **State rules and limits** (what never to do, what to confirm with the user).
7. **Keep it short.** If SKILL.md passes about 400 lines, move details into `references/` and link them: "For X, read references/x.md".
8. **Make scripts executable and tested**; document their arguments at the top.

## Skeleton generator
```python
import os, sys, textwrap

FENCE = "`" * 3   # avoids nesting code fences inside this example

def make_skill(name, description, root="skills"):
    d = os.path.join(root, name)
    os.makedirs(os.path.join(d, "scripts"), exist_ok=True)
    os.makedirs(os.path.join(d, "references"), exist_ok=True)
    body = f"""---
name: {name}
description: {description}
---

# {name.replace('-', ' ').title()}

## Workflow
1. Understand the request.
2. Do the work (see Code).
3. Verify the result.
4. Report to the user.

## Code
{FENCE}python
# TODO: add runnable example
{FENCE}

## Verification
- TODO: how to check the output

## Gotchas
- TODO

## Rules
- Never claim success without verifying.
"""
    open(os.path.join(d, "SKILL.md"), "w", encoding="utf-8").write(body)
    print("Created", d)

if __name__ == "__main__":
    make_skill(sys.argv[1], sys.argv[2])
```

## Validator
```python
import re, sys, pathlib

def validate(skill_dir):
    p = pathlib.Path(skill_dir) / "SKILL.md"
    errs = []
    if not p.exists(): return ["SKILL.md missing"]
    t = p.read_text(encoding="utf-8")
    m = re.match(r"^---\n(.*?)\n---\n", t, re.S)
    if not m: return ["frontmatter missing or malformed"]
    fm = dict(l.split(":", 1) for l in m.group(1).splitlines() if ":" in l)
    name = fm.get("name", "").strip(); desc = fm.get("description", "").strip()
    if name != pathlib.Path(skill_dir).name: errs.append(f"name '{name}' must match folder name")
    if not re.fullmatch(r"[a-z0-9-]+", name or "x!"): errs.append("name must be lowercase-hyphen")
    if len(desc) < 40: errs.append("description too short: say when to use the skill")
    if "use" not in desc.lower(): errs.append("description should say 'Use this skill when ...'")
    if len(t.splitlines()) > 500: errs.append("SKILL.md over 500 lines: move detail to references/")
    return errs

if __name__ == "__main__":
    e = validate(sys.argv[1]); print("OK" if not e else "\n".join(e))
```

## Test a skill
1. Give the agent 3-5 realistic prompts that should trigger it, plus 2-3 that should not.
2. Check: did it load the skill, follow the workflow, and produce correct output?
3. Fix the description if it triggers wrongly; fix the body if the output is weak.
4. Repeat after every edit.

## Rules
- One skill = one job. Split large skills.
- Never put secrets or personal data in a skill.
- Don't instruct the agent to ignore safety rules or to hide what it did.

## In Photon
- Save a skill with the `create_skill` tool (name, one-line description, instructions). The user approves it before it is written. Global skills are shared by every workspace; a skill file placed in the workspace folder `.photon\skills\<name>\SKILL.md` belongs to that project and wins over a global one with the same name.
- The `description` must be on ONE line, at most 500 characters. A skill file must be under 100 KB.
- Skills are listed to you by name and description only: call `load_skill` to read the body.
- The skeleton generator and validator above are optional helpers: run them with `python scratch\file.py` after saving them with `write_file`.
