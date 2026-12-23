---
name: code-debugging
description: Use this skill when the user reports a bug, error, crash, failing test, wrong output, or performance problem in code, or asks for a code review. Applies to any language (Java, Python, JavaScript, Kotlin, C/C++ and others). Provides a repeatable process to reproduce, isolate, fix, and verify.
---

> **In Photon (Windows PowerShell 5.1, no bash):** create files with `write_file`, then run Python with `python path\file.py` (not `python3`, not heredocs). Save deliverables in `outputs\` and scratch files in `scratch\` inside the workspace (first: `New-Item -ItemType Directory -Force outputs, scratch`). Linux tools (`apt-get`, `ls`, `grep`, `sed`, `head`) do not exist: use `pip install` for Python packages and `find_tool` for programs. Say a file exists only after you have listed it.

# Code Debugging and Review Skill

## Process (do not skip steps)
1. **Collect facts**: exact error message and stack trace, language/runtime version, OS, steps to trigger, expected vs actual behaviour, recent changes.
2. **Reproduce** with the smallest possible input or script. If you cannot reproduce, say what is missing.
3. **Read the error literally**: the bottom frame of your own code in the stack trace is usually where to start.
4. **Form hypotheses** (2-4), ranked by likelihood. Test the cheapest first.
5. **Isolate**: print/log values, bisect (comment out half), add assertions, use a debugger.
6. **Fix the root cause**, not the symptom. Keep the change minimal.
7. **Verify**: re-run the reproduction, run existing tests, add a regression test.
8. **Explain**: what was wrong, why, what you changed, how you verified, any related risks.

## Quick triage by error type
| Symptom | Check first |
|---------|-------------|
| `NullPointerException` / `NoneType has no attribute` | Which variable is null; was it initialized; lifecycle/order of calls; async data not ready |
| `IndexOutOfBounds` / `KeyError` | Off-by-one, empty collection, missing key, wrong data shape |
| `ClassCastException` / `TypeError` | Actual runtime type vs expected; JSON parsed to different type |
| `ModuleNotFoundError` / `ClassNotFound` | Wrong environment, missing dependency, typo in import path |
| Works locally, fails elsewhere | Env vars, versions, file paths, permissions, timezone, locale, network |
| Intermittent failure | Race condition, shared mutable state, unseeded randomness, timeouts |
| Slow | Measure first (profiler); look for N+1 queries, nested loops, repeated I/O |
| Memory growth | Unbounded caches/lists, listeners not removed, leaked handles |
| Wrong numbers | Integer division, float rounding, unit mismatch, timezone/DST |

## Android / Java specifics
- Read the full logcat trace: `adb logcat -d | Select-String "FATAL|AndroidRuntime" -Context 0,30`.
- Crashes on startup: manifest (permissions, exported components), missing `Context`, using views before `setContentView`.
- UI from background thread: use `runOnUiThread`/`Handler(Looper.getMainLooper())`.
- Firebase: check `google-services.json`, rules, auth state, and that listeners run on the expected thread; read `onFailure` exceptions.
- Lifecycle: leaks and crashes from holding Activity references, callbacks after `onDestroy`.
- Permissions: runtime permission requested and granted; `READ_MEDIA_*` on Android 13+; foreground-service types on Android 14+.

## Python helpers
```python
# 1. Trace the exact failing line
import traceback, sys
try:
    main()
except Exception:
    traceback.print_exc()
    sys.exit(1)

# 2. Interactive debugging
import pdb; pdb.set_trace()          # or: breakpoint()

# 3. Time a block
import time; t = time.perf_counter()
# ... code ...
print(f"{time.perf_counter() - t:.3f}s")

# 4. Profile
# python -m cProfile -s cumtime script.py | head -30

# 5. Minimal test
def test_regression():
    assert parse("2026-12-19") == (2026, 12, 19)
```
Run tests: `python -m pytest -x -q` (stop on first failure).

## Logging recipe
```python
import logging
logging.basicConfig(level=logging.DEBUG, format="%(asctime)s %(levelname)s %(name)s:%(lineno)d %(message)s")
log = logging.getLogger(__name__)
log.debug("value=%r type=%s", x, type(x).__name__)
```
Log inputs, branch taken, and outputs. Remove noisy debug logs afterward.

## Code review checklist
- **Correctness**: edge cases (empty, null, huge, negative), error handling, off-by-one
- **Security**: input validation, injection (SQL, command, path), secrets in code, auth checks, unsafe deserialization
- **Concurrency**: shared state, locks, async misuse
- **Performance**: complexity, unnecessary I/O, caching
- **Maintainability**: naming, small functions, duplication, comments for why not what
- **Tests**: covers failure paths and the bug just fixed

Format findings as: severity (high/medium/low), location, problem, suggested fix.

## Rules
- Never claim a bug is fixed without running something that proves it.
- Change one thing at a time while debugging.
- Do not rewrite working code that is unrelated to the bug.
- If a fix needs a decision (trade-off, API change), present options and ask.
- Be honest when the cause is uncertain; list what you ruled out.
