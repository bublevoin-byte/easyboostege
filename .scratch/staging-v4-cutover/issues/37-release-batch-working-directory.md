# 37 — Launch release browser checks from their validated checkout

Status: in-progress
Blocked by: CI144 passes full unit, both real Bash cwd regressions and seven complete Chromium scripts. The next Practice E2E fails at177; ticket39 continues under full-step permission. Complete canonical/platform acceptance remains pending.
Spec: .scratch/staging-v4-cutover/spec.md#approved-release-batch-working-directory-repair--2026-09-07

## What to build

The public maintenance batch must execute from its validated checkout so the unchanged E2E
inventory and PWA predecessor resolve their project-relative files correctly. Preserve the
existing real process/lock protections and use the same published prototype branch.

## Boundaries

- One fresh implementation worker; root owns spec/tracker/progress/checkpoint, final independent
  review, full pinned gates, scoped commit/publication and CI result collection.
- Correct batch composition only, including both existing supported clients. Preserve the
  lower-level neutral cwd default, non-Linux behavior and all security/lifecycle contracts.
- Add a real public batch/bounded-child RED before the minimal fix. Cover project-relative
  child execution, unrelated caller cwd, both lanes and the dependent PWA path.
- No timer/quota/verifier relaxation, skipped/weakened tests, dependencies, new lifecycle
  framework, product behavior, server action or source commit/push by the worker.

## Files

- `scripts/posix-release-maintenance-scope.js` — explicit validated checkout at batch composition.
- `test/posix-release-maintenance-scope.test.js` or one additive adjacent test — real regression.
- Existing release runner and PWA predecessor are read-only unless root approves a demonstrated
  path-only need within this ticket; claim exact files before editing.

## Definition of Done

- [x] Real public regression fails with the same root-relative path cause before repair.
- [x] Minimal fix makes checkout-relative child/PWA paths work for both supported lanes.
- [x] Existing process/lock/environment/cleanup protections and tests remain unchanged.
- [x] Independent Standards and Spec reviews pass on frozen bytes.
- [x] Full pinned lint/check/unit pass before one scoped commit; scans/diff-check pass.
- [ ] Exact-SHA canonical and remaining browser/platform checks collected honestly.
- [x] Source and live-user readiness are distinguished in the owner handoff.

## Comments

Baseline6b2276eba378525ad1299937104a68ae49a3f4f2. CI142:3320total/3253pass/67skip/0fail,
installed full native751510.967231msPASS, secrets/build553/artifactPASS, then MODULE_NOT_FOUND
for /e2e/demo.test.js. Retained read-only diagnostic easyboost-ci142-e2e-cwd-red exited1
in3.313706s with actual caller=/repo, maintenance batch=/ and bounded child=/; tracked
/repo/e2e/demo.test.js exists. This evidence does not require re-running the prior full gate.

Fresh worker release_cwd37 claimed scope-module and additive
test/posix-release-maintenance-batch.test.js. The new regression produced RED2fail/0skip in
978.91882ms before the scope edit, then GREEN2pass/0skip in1002.068444ms with identical test
assertions. Both public lanes start outside the checkout, consume their real binding and run
relative/PWA-style Node children which read an independently known built-asset marker. A
checkout alias proves the child uses the validated canonical path. Root independently read
both retained stopped-container results. Docker diagnostics use a temporary genuinePython
fcntl/exec system-boundary bridge; permanent tests retain the unchanged genuineBash launcher.
PinnedWindows focused scope/newbatch/PWA tests:14total/11pass/3Linuxskip/0fail,12641.331ms;
focused lint/syntax PASS. No existing test or runner/PWA/source dependency changed.

Frozen SHA256 scopef113edd7e424ba6c4387d09ff910539a5889d79c160fa7c52728152f4430acb9,
test333333fc74f8fd6f4f216450c3f494bb8f9376cccf4811924a8aed2302571638. Independent
review and full pinned precommit/canonical acceptance are being completed by root.

Both fresh independent reviews subsequently passed on those exact hashes: Standards0hard
violations/0actionableheuristics/0correctnessrisks; Spec0gaps/0scopecreep/0wrongimplementation.
Required full pinned Windows gate ticket37-final-a is active, session66246, runnerPID32164.
No source edits may occur during this gate;13source/test/workflow hashes are frozen. Genuine
Linux and complete canonical/platform acceptance remain required after publication.

Full gate ticket37-final-a completed0 at2026-09-07 14:34UTC: lint10781ms/check23503ms/unit
3350total/3189pass/161platform-environment skips/0fail/0cancel,3557562.5043ms. All13frozen
hashes remained identical. Session66246 is closed and must not be reused. The two added
Linux-only cases are included in Windows skips, not claimed as exercised there; their real
Bash-backed acceptance is still required in canonicalCI. Scoped publication checks are next.

### CI143 terminal result — 2026-09-07 15:30:37UTC

Published461813d40bd6e51745376e120ae88e2233283f30; run34133971493/job101780459130 completed
FAILURE in53m03s. Root read the complete authenticated log:3322total/3254pass/1fail/67skip/
0cancel,3098620.754469ms. Both permanent genuine Bash regressions1427/1428 passed withoutskip
in1057.423967/798.736742ms. All22host-guard cases2734–2755 pass; the unchanged full installed
scenario2820 passes1037247.810278ms, including original SIGKILL/retained-marker70 assertions.
Audit/stagingvalidation/PostgreSQL51/51/lint/check pass. Unit failure prevents this candidate's
secrets/build/artifact/browser/performance/history steps; Android/Firefox/WebKit/quality skip.

Sole failure1508: test/postgres-restore-recovery.test.js:1191, retention setup of the pre-existing
whole-foreign-directory-before-rename test. Error: Host operation lock retention timed out after
100ms; test195.869135ms. This occurs before openRetainedHostOperationLock and the injected swap/
completion assertion. The test and scripts/host-operation-lock.js are byte-unchanged from the
previous fully passing unit candidate6b2276e. This establishes the failed boundary, not a proven
load-only cause or successful retention. Repair37 does not authorize generic lock or timer edits.
Root and a bounded independent worker inspect it read-only. No rerun, new source edit, commit,
push, archive or server action. The current first-pupils-readiness document separates this
unfinished release gate from live VK, server/device/operations checks and seven-day staging.

Independent read-only diagnosis confirms setup only: no injected swap/completion assertion ran.
boundedLockAction awaits settlement before checking elapsed>=100; the log lacks its success/
cause metadata, so neither load-only failure nor successful retention is proven. Proposed next
bounded diagnostic: reuse existing withHostLockFailureEvidence around setup1191, keeping100ms,
production/race/assertions unchanged. No such edit or new repair is authorized/performed here.
Root confirmed the full log lacks this metadata. Worker and monitor423 are completed, not active.
