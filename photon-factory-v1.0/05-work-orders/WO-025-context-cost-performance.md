# WO-025: Context control, cost guard and UI performance

- **Phase:** Upgrades (post-v1)
- **Depends on:** WO-010, WO-014, WO-020
- **Requirements:** FR-UP-10, NFR-1
- **Estimate:** 3 days
- **Status:** [ ] todo

## Objective
Keep long sessions cheap, fast and smooth.

## Scope
- Smart tool-output trimming (head/tail, error-line extraction) and result de-duplication
- Auto-compaction thresholds per model context window, user-visible meter
- Per-task budget (tokens/cost/time) with warning and hard stop; loop detector (same failing action repeated)
- Move heavy work to worker threads/utility processes: database, embeddings, indexing, file search
- Batch and coalesce UI updates

## Acceptance criteria
- [ ] Loop detector stops an agent repeating the same failing command 3 times
- [ ] Budget stop works mid-run and shows a clear message
- [ ] UI stays at 60 fps while streaming and indexing at the same time
- [ ] Context meter matches provider-reported usage within 10%

## Input artifacts
- `01-requirements/PRD.md#NFR`

## Output artifacts
- budget guard
- workers
- context meter

## Verify first
- Electron utilityProcess vs worker_threads for native modules.

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
