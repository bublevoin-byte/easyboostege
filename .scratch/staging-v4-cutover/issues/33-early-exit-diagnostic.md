# 33 — Retain the initial reason for a failed lock-test child

Status: in-progress
Blocked by: None — owner explicitly approved this separate diagnostic after native13.
Spec: .scratch/staging-v4-cutover/spec.md#owner-approved-early-exit-diagnostic--2026-09-06

## What to build

Retain a bounded stderr head and truthful stderr byte count in the existing lock-test
lifecycle diagnostic so that a long recovery handoff cannot hide the initial error.
Existing stdout/stderr tails, original failure and every acceptance criterion stay intact.

## Boundaries and ownership

- Worker edits only the integration test and appends focused evidence to this ticket.
- Root owns all other documentation, full mandatory gate, reviews, scoped commit/publication.
- No production/workflow/other timeout change, new framework, fake clock or assertion removal.
- No full local real Linux flock execution: current Windows environment cannot prove it.
- No worker commit/push, network/browser, dependency installation or live/server operation.
- Preserve existing dirty/untracked work. Baseline d77870c419c67fbbafbfd00c5456b4c9fb39b12f.

## Files

- test/staging-release-lock.integration.test.js — bounded diagnostic and finite-child regression.
- This ticket — claim/status and focused red/green evidence only.

## Definition of Done

- [x] Known initial error survives a long tail in a real exited child's reported failure.
- [x] Head and old tails are bounded to1024UTF8bytes; total stderr byte count is accurate.
- [x] Short/empty/multibyte cases and original error status remain correct.
- [x] Existing timer/lock/order/signal/cleanup checks and production/workflow files unchanged.
- [x] Focused red/green, syntax/lint and source-consumer compatibility are recorded.
- [x] Fresh independent Standards and Spec reviews have no unresolved findings.
- [ ] Mandatory pinned full lint/check/test passes before one scoped commit/publication.
- [ ] Actual native/CI diagnostic results recorded without a deployment-ready claim.

## Comments

Native13/run34022699779/job101458077097 failed at recovery170159ms with125/no signal,
lastPhase up-complete/upCount1/treepresent/stdout30 and only a truncated recovery-handoff tail.
Deploy and rollback passed first. CI136 had the same early-exit class at133523ms.
The production cause is not established. Root is retrieving completed CI137 evidence.

Pinned Node22.23.2:
C:/Users/4FE4~1/AppData/Local/Temp/node-v22.23.2-win-x64/node.exe.
Normalize all inherited case variants of PATH before prepending its directory for Bash.
Do not use global Node24 or install packages. Notify root with frozen source SHA before reviews.

### Worker claim — 2026-09-06

Fresh-context worker `early_exit_diag33` claims this ticket only. Implement/TDD skills read;
approved seam is real finite Node child -> waitForFile -> emitted early-exit failure.
Root retains full gate, independent reviews, all other documentation and publication.

### Focused worker evidence — 2026-09-06

Implementation is frozen for root review; status remains in-progress until root completes
the remaining gate/review/publication/native evidence requirements.

- Only source additions: a small Unicode-character-aware stderr-head bound inside the existing
  lifecycle diagnostic, additive `stderrHead`/`stderrBytes` fields, and one finite-child test
  with four cases. Existing `stdout`/`stderr` tail code and DEBUG-ci123-lock prefix are unchanged.
- RED 1: pinned `node --test --test-name-pattern='lock barrier early exit'
  test/staging-release-lock.integration.test.js` failed at the emitted diagnostic's missing
  stderrHead (`undefined` versus the known initial-reason prefix). The real child had already
  returned125/no signal. This is the diagnostic omission, not the production cause.
- GREEN 1: additive head/count produced 2/2 passes (including the parent test), 0 failures.
- RED 2: adding short, empty and mixed UTF8 output exposed a character-count-only head slice;
  the mixed case failed while the other three cases passed. GREEN after bounding whole Unicode
  characters by UTF8 bytes: 5/5 passes including parent, 0 failures,407.5064ms.
- Literal cases prove stderr totals12026,13,0,3611bytes. Long ASCII head/tails are1024bytes;
  the mixed two-/three-/four-byte case retains a1022byte head and1023byte old tails without
  splitting the expected character. Every case observes actual exit125/no signal through
  waitForFile, verifies the emitted fields, child settlement, removed fixture root and identity
  of the original error after cleanup. stderrBytes counts the existing captured UTF8 text;
  raw invalid-byte accounting is outside this additive diagnostic and capture is unchanged.
- Combined focused command: pinned Node22.23.2 `--test
  test/staging-release-lock.integration.test.js
  .scratch/staging-v4-cutover/diagnostics/native-lock-profile.test.mjs
  .scratch/staging-v4-cutover/diagnostics/native-bounded-timing.test.mjs`:
  33tests,28pass,5existing Linux skips,0fail,3242.9607ms. Inherited PATH case variants were
  removed before prepending the pinned Node directory. Windows skips prove no Linux outcome.
- Pinned `node --check test/staging-release-lock.integration.test.js`, scoped ESLint via
  `node node_modules/eslint/bin/eslint.js test/staging-release-lock.integration.test.js`
  and scoped `git diff --check` each passed. No full suite or live/flock operation was run.
- Read-only source-consumer inspection found no strict full-JSON consumer. Exact UTF8 slice
  comparison against d77870c proved the complete canonical scenario, barrier wait, child
  lifecycle, Docker fixture, Compose/release factories and hermetic installer byte-identical.
  Consumers ci123-fixture-tree,ci124-preflight,ci126-rollback-only,ci129-supervisor-cost,
  ci130-release-pair-timing and native-bounded-timing retain their exact extraction boundaries.
- Frozen integration source:54768bytes, SHA256
  `750c32065e18f30032fea82bd42dcabd7150e5a4a76bb626ce73c74910f45f7e`.
  No worker changes to production, workflow, timers, protection, canonical scenario or other
  files; no dependency installation, commit, push, browser, SSH or server operation.

### Root gate and reviews — 2026-09-06 16:37 Omsk

Fresh independent Spec review: 0 findings. Standards: 0 hard / 0 heuristic findings.
Both reviewed the frozen source above: 84 added lines, no removed lines. Source-consumer
and canonical scenario byte identity confirmed. No additional source change follows.

The first full attempt, label20260906-diagnostic33/session36787, passed lint0/8387ms and
check0/22809ms (574JS/165handlers/106names), then recorded the existing Windows Bash
owned-descendant timeout test1549 as a failure: taskkill exited1/access denied,
1124.7196ms. This attempt was started under the wrong execution restriction; it is NOT
a completed or passing full gate. A permission-only comparison of the identical focused
test failed in restriction (1fail,1205.8174ms) and passed with approved tool escalation
(1pass,1277.4392ms). No source, deadline or assertion changed for this comparison.

Root revalidated runner42972 exact command/executable/creation10:26:21.5131510Z, stopped
only its owned process tree, and verified all snapshotted and transient-error PIDs absent.
Session36787 closed1 after operator stop; original logs remain intact. No files deleted.
All seven frozen hashes were rechecked unchanged. The new complete gate uses the same
runner/source/Node22.23.2/concurrency2 with approved outside-restriction execution:
label20260906-diagnostic33-authorized, session53156, runner40380. Lint0/8195ms; check/test
still pending at this note. Do not confuse this run with the preserved incomplete attempt.
No commit, push, release artifact or live operation has occurred for ticket33.

### Mandatory local gate complete — 2026-09-06 17:36 Omsk

Authorized session53156 closed0. Lint0/8195ms; check0/22777ms (574JS/165handlers/106names).
Full Windows3317tests/3189pass/128platformskip/0fail/0cancel/0todo,
TAP3518227.7257ms, runner3518524ms. All seven frozen hashes unchanged. New finite-child
regression passed all four cases plus parent in this full run (317.6597ms). Canonical
Linux flock retains its genuine platform skip here; no Linux outcome is inferred.
Independent reviews remain0/0 on the same source. Logical helper58b2de5f unchanged.
Next is one scoped commit/publication after secret scans, then actual native/CI evidence.
Publication and the final DoD remain pending at this pre-commit note. No server action.
