# 38 — Correct the confirmed retention setup failure without weakening recovery tests

Status: done
Blocked by: —
Spec: .scratch/staging-v4-cutover/spec.md#approved-autonomous-completion-of-the-first-release-step--2026-09-07

## What to build

Give the release gate a reliable, evidence-backed retention setup while preserving its whole-
directory substitution and foreign-data preservation contract. Determine whether the setup
timeout wraps a successful slow operation or a real error, then correct only the demonstrated
cause. Root continues the entire canonical CI outcome under the owner's full-autopilot permission.

## Boundaries

- One fresh worker owns this bounded diagnosis/repair plus focused tests; root owns tracker,
  progress, full gates, independent reviews, scoped commits/push and remote verification.
- Public seam: acquireHostOperationLock → retainHostOperationLock → openRetainedHostOperationLock
  → complete, with real temporary filesystem and existing system-boundary injection.
- Capture the exact failure metadata and a RED before repair; show ranked falsifiable hypotheses
  to root before testing them so they can be relayed to the user without a permission gate.
- Keep the whole-directory replacement and all preservation assertions, plus independent
  production timeout/error tests. No blanket timer increase, production safeguard relaxation,
  skipped tests, retries for green, new architecture, package installation or server actions.
- Read-only production inspection is allowed. Claim exact files before any edit. If evidence
  requires a production correction, explain it to root before writing; no additional owner
  approval is needed within the current CI outcome.

## Files

- test/postgres-restore-recovery.test.js — confirmed setup at1191 and existing failure evidence.
- One clearly marked bounded diagnostic under .scratch/staging-v4-cutover/debug if needed.
- scripts/host-operation-lock.js is read-only until a specific production defect is demonstrated.

## Definition of Done

- [x] Fast executed RED reproduces the observed setup-timeout signature and exposes safe metadata.
- [x] Cause is distinguished from underlying I/O/ownership failure with controlled contrasts.
- [x] Minimal correction makes the real original race/preservation test pass without weakened assertions.
- [x] Explicit timeout/error/ownership boundaries and focused regression checks remain effective.
- [x] Independent Standards and Spec review on frozen bytes passes.
- [x] Full pinned lint/check/unit and scoped publication checks pass; one repair commit published.
- [x] Complete exact-SHA canonical/platform result is collected, with any separate blocker recorded honestly.

## Comments

Baseline461813d40bd6e51745376e120ae88e2233283f30; CI143 unit3322/3254pass/1fail/67skip.
Only failure1508: retention setup at1191 exceeds literal100ms; total test195.869135ms is not
the retention duration. Failure precedes injected filesystem/open1201/complete1206. Wrapper
awaits settlement and exposes hostOperationActionSettled/Succeeded/cause, absent from current
CI output. Existing withHostLockFailureEvidence at54 can expose them without secret values.
All source from37 and the failing file are frozen from the previous turn; only six status docs
are dirty. Preserve them and unrelated untracked artifacts. No source has yet been changed.

Fresh workerretention_fixture38 claims the failing test file and one bounded diagnostic
debug/ci143-retention-readiness-probe.mjs; generic production hostlock stays read-only.
Ranked hypotheses before testing: successful slow durability, delayed underlying I/O failure,
ownership mutation, then completion-race defect (the last cannot explain the observed pre-open
stack). Public FS delay/error/foreign-state contrasts will discriminate the first three; root
holds off CPU/FS-heavy browser work until the controlled timing phase is finished.

### Frozen fixture correction and review

Original unchanged case passed locally57.82ms. Persistent modeled RED adds a150ms real retained-
link delay: normal PASS55.6814ms, delayed FAIL174.7437ms with exact100ms signature; diagnostic
elapsed166ms/settled=true/succeeded=true/cause=none, before the race. REDtesthash11ba3d6a810a4e2a
06a83214ea8d76cf019343021634b892111f1b4d7ea25d7d. At1000ms readiness both variants pass and
all original assertions execute; the full affected file passes69/69/0skip in3.163s.

Root independently executed the6 public realFS contrasts: success100 RED163ms/exit1 after
successful retention and authenticated reopen; success1000 GREEN170ms/exit0 with original
directory-race/preservation checks. EIO100/1000 rejects161/166ms withEIO; foreign-marker100/1000
rejects158/165ms withEEXIST, preserves foreign bytes and public reopen refusal. This proves a
modelled fixture-readiness defect, NOT the missing hostedCI143 cause/success metadata.

Named1000ms readiness applies only to11 successful retention preparations. Explicit rejection/
deadline/error cases keep their budgets/assertions. Production hostlock is byte-unchanged.
Frozen test041908045a928d21635f953abee294ec0c9cbc5e4f6e8d94b3e3cb03671135ab;
diagnosticd1b1f11579a87f8eff55848e0e5c1fa6ef859e4915cd5fad6601467f4948ddc0;
unchanged hostlock271619e8692ee6103fce2e479be6bfbae2cb55f3efccf529ebe34d319b82b05b.
Focused lint/syntax/diff checksPASS. Fresh Standards review0hard/0heuristic/0correctness;
fresh Spec review0gaps/0creep/0wrongimplementation, PRE=POST hashes independently verified.
Full pinned local gate and subsequent canonical/platformCI remain required; no commit/push yet.

### Mandatory full local gate PASS

Pinned Node22.23.2/GitBash sameNode/concurrency2 runner ticket38-final-a completed0;
execsession86143 is closed. Lint10621ms/check23084ms pass, unit3351total/3190pass/161unchanged
platform-environment skips/0fail/0cancel,3545720.5932ms (runner step3546053ms). All13frozen
source/test/workflow hashes remained identical. Both original and delayed directory-swap
cases1508/1509 passed. No weakened assertions or duplicate full run. Scoped publication and
complete exact-SHA canonical/platform CI remain pending; no live action or deployment.

Published fde5192ab62b9c7b45c5aa46e0f6fb301f4da805 with exactly11scoped paths; root verified
the staged test/diagnostic bytes against the frozen files. Source scan1623files/848DockerCOPY,
full history410commits PASS. Normal prototype push and independent remote-SHA verification
PASS. CI144 run34146701410/job101820191032 started2026-09-07T17:13:38Z on that exactSHA;
terminal canonical/platform result remains pending. No status-only follow-up publication.

### CI144 fixture acceptance; separate Practice E2E blocker

Run34146701410/job101820191032 completed FAILURE at2026-09-07T18:01:09Z,47m31s; full rawlog
1410254characters inspected. Unit3323total/3256pass/67existing skips/0fail/0cancel,
2508193.405842ms. Original and added delayed directory-swap cases1508/1509 pass13.937481/
162.321958ms. All22host-guard cases, both Bash cwd regressions and original full installed
native2821 pass; the latter677728.6672ms, original recovery-marker assertions intact.
Build553/artifact/first seven Chromium scripts pass. New separate failure is the Practice
Reading-button press at e2e/aisy-practice.test.js:177. Ticket39 continues under the same full-step
authority. This narrow fixture repair is done; overall CI and step1 are NOT complete. Platform,
performance and later browser acceptance remain pending. No server/deploy actions occurred.
