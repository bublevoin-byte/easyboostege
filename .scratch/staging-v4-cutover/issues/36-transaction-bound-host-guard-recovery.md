# 36 — Recover the exact orphan staging host guard after controller death

Status: in-progress
Blocked by: CI144 onfde5192 confirms all22host-guard regressions, unchanged full installed scenario and full unit PASS. The separate Practice E2E fails at177; ticket39 continues under full-step permission. Remaining canonical/platform acceptance is pending; server actions remain excluded.
Spec: .scratch/staging-v4-cutover/spec.md#approved-transaction-bound-host-guard-recovery--2026-09-07

## What to build

Make an installed staging entry safely retire a host guard belonging to a proven dead earlier
transaction, preserving the recovery-required marker and returning the existing manual-recovery
status70. A live or unproven owner still blocks with75/refusal. Preserve application data and
the exclusion contract for every other user of the shared host-operation namespace.

## Boundaries

- Bind exact allocation, owner, transaction/invocation and app identity before protected mutations;
  reuse existing private transaction/session recovery authority wherever possible.
- Settle original outer/deadline/leaf ownership through actual public proofs before retirement.
  Association/retirement crash prefixes must replay exactly or remain explicit refusals.
- Preserve an existing marker; conservatively publish one for a proven pre-journal orphan before
  retirement. Do not equate no journal with no mutations and do not automatically restore data.
- Unknown, legacy, foreign, replaced, active, malformed or unproven guards are never swept.
- Do not integrate the broad untracked issue05 wholesale, weaken verifiers/tests, enlarge timers,
  alter generic production locks, install dependencies or perform any server action.
- Root owns tracker/checkpoint, independent final reviews, full frozen gates and scoped publication.
  The fresh worker owns implementation and additive focused TDD; no commit/push by the worker.

## Files

- `scripts/staging-transaction-supervisor.js` — transaction entry/recovery association.
- `scripts/staging-release-common.sh` — guarded shell acquisition/release integration.
- `scripts/posix-session-supervisor.js` — exact optional durable association if required.
- `scripts/staging-helper-bundle.js`, `scripts/install-staging-release-helpers.sh` — only necessary
  installed contract/bundle/namespace compatibility, not a launcher redesign.
- An isolated helper and additive public regression test may be introduced if this keeps the
  interface smaller. Claim exact files before editing. Preserve other work, especially35's fixture.

## Definition of Done

- [x] Existing short real controller-death RED is locked into an additive public regression.
- [x] Normal completion, active-owner contention75 and proven orphan/retained marker70 pass.
- [x] Pre-journal, interrupted publication/retirement, replay, cross-operation and foreign/ABA
  paths preserve protection and do not claim state restoration.
- [ ] No test weakened/skipped; unchanged native installed scenario and canonical CI pass.
- [x] Independent Standards and Spec reviews pass on the frozen candidate.
- [x] Full pinned `npm run lint`, `npm run check`, `npm test` pass before one scoped commit.
- [ ] Progress and remaining owner-only deployment steps are recorded honestly.

## Evidence at claim

Baseline HEAD a786d4148157ab02548e59ae6a0fa964ac1fe8aa; production helpers unchanged.
The short `debug/ci141-host-lock-diagnosis.mjs descriptor recovery kill` regression repeatedly
returns75 after exact owner and original outer/leaf group absence. Developer mode retains a
working Node executable but still cannot acknowledge ROLLOVER, so descriptor lifetime is not
the sole cause. No existing durable association authorizes automatic guard retirement.
Detailed evidence: `.scratch/staging-v4-cutover/host-lock-diagnosis-20260907.md`.

### Implementation claim and independent boundary review

Fresh worker `host_guard_recovery36` claims transaction/common/POSIX supervision plus new
`test/staging-host-guard.integration.test.js`. The refined implementation uses the existing
transaction module (no new static bundle dependency), an explicit bounded association in the
immutable outer control and matching exclusive guard/control binding records. This preserves
the installed generation schema and existing fixture module closure. No broad lease integration.
Independent read-only contract review confirmed the need for an immutable backlink, old
invocation lookup rather than new rollback arguments, original leaf recovery, and canonical
exclusion until marker/proofs settle. Partial/unbound publication remains an explicit refusal.

Root baseline: pinned Windows22.23.2 `node --test --test-name-pattern='host'
test/database-operation-lock.test.js`: 3tests/3pass/0fail/0skip,247.4793ms. This covers generic
release/restore/import exclusion and ownership-changed refusal only; it is not repair acceptance.

### Focused RED

Worker's retained offline Linux container `easyboost-ticket36-red3` ran the additive real
fd8/fd9/common-shell controller-death test: 1test/0pass/1fail/0skip; test9007.887768ms,
runner9125.012322ms. Live contender75 and exact controller SIGKILL prerequisites passed.
Different next invocation expected70, actually75/HOST_OPERATION_LOCKED. Original cleanup
reported lost descriptor and unproven ROLLOVER, matching the prior minimized diagnosis.
Root independently read the exact terminal TAP and container exited1. Earlier fixture-only
deadline mismatch was corrected before this valid RED; no production fix preceded it.

### Initial implementation signal (not final acceptance)

After minimal transaction/common/POSIX integration the exact public crash case passed in
`easyboost-ticket36-green2`: 1test/1pass/0fail/0skip,3402.372313ms total. Root independently
read the terminal TAP. Exact leaf settlement and safe fixture cleanup were added following
independent test review. Normal/pre-journal/foreign/ABA tests, bounded nofollow reads, safe
destructive claims and recovery-error handoff retention are still being completed; no freeze
or full/native acceptance is claimed from this single GREEN.

### Initial independent review — corrections in progress

The expanded real Linux matrix passed71/71 plus2 supplemental public prefixes; all14 new
public scenarios had passed individually. Standards found0 documented violations/0actionable
smells but one correctness gap; Spec identified3 concrete requirements gaps, with no scopecreep:
original acquired guard identity missing at bind ingress, final canonical rmdir replacement,
and canonicalabsence being mistaken for proof of guardretirement before raw POSIX finalization.
These are being corrected within36, before a frozen fullgate. Do not mark implementation done
or launch publication from the prior GREEN. Proposed exact terminalreceipt avoids weakening
the original immutable control fingerprint. Original source hashes are in the checkpoint.

### Frozen local repair and independent review

The three initial findings are corrected: bound acquisition durably captures its own allocations;
original POSIX completion requires the positive retained original guard receipt; public canonical
retirement uses no-replace movement with post-move identity validation, including an empty foreign
successor. Exact syscall EEXIST preserves75, whereas ambiguous creation retains incomplete authority.
Original64/69/75 READY/DISARM exits remain compatible. Private cleanup trust limits are explicit in
the spec; no stronger arbitrary privileged writer guarantee or general cleanup framework is claimed.

Offline Linux diagnostic matrix81/81/0skip in80347.558546ms; root independently repeated all22 new
public tests:22/22/0skip in69108.764746ms. Root pinned Windows22.23.2 transaction/database-lock tests:
126total/124pass/2existing Linux-platform skips/0fail,13136.501ms. Both independent review axes pass
on the exact frozen hashes recorded in the checkpoint. Full pinned lint/check/unit and unchanged
native installed CI remain required; no source publication or server action has occurred.

Full frozen Windows gate ticket36-final-a subsequently passed all three steps on Node22.23.2.
Unit:3348tests/3189pass/159platform-environment skips/0fail/0cancel,3521648.1784ms. The prior137
skips are unchanged;22 new Linux-specific tests are skipped on Windows and passed separately
on Linux. Runner session52018 closed0 and all frozen hashes stayed identical. Source publication
and exact-SHA full/native CI remain pending; this does not establish live deployment readiness.

### Published native acceptance and additive-fixture correction

Published tipd396f6f passed the unchanged full installed native22.23.2 scenario, job101713481557:
749846.197724ms including exact SIGKILL-to70, retained recovery state and live75. Canonical CI141
then exposed a preparation error in this ticket's new test: it opened the shared runner Node
as private fd9 authority. The real verifier correctly refuses unsuitable ownership/write mode.
The exact offending hosted metadata predicate was not logged; no weakened verifier is proposed.

The in-scope correction exclusively copies the runtime into the fixture's private directory and
checks ownership, single link, allocation,0755 mode and identical binary bytes; fd9 and execution
use the same copy. Production code, old tests, assertions, skips and deadlines are unchanged.
Actual public test RED439.877531ms becomes GREEN3032.85075ms; all22 pass with permissive0775
source and with a root-owned source while tests/controllers runuid1000. Both incremental review
axes pass exact testhash4223e8c7197081064c7e8a0d80d194a88fe053eda1f553e5159ac144437e8eb7.
Full local gate ticket36-runtime-fixture-a is running; its terminal result and subsequent CI are
still required. The failed combined diagnostic and successful isolated lifecycle verification
are separately retained in the checkpoint, not conflated. Server state remains untouched.

The corrected frozen fixture's mandatory full local gate subsequently passed: lint0/check0/
unit0,3348tests/3189pass/159unchanged platform-environment skips/0fail/0cancel,
3492960.066ms. Session29700 closed0 and all9freeze hashes stayed identical. The test-only
follow-up was subsequently published as6b2276e; its terminal result follows below.

### Exact-SHA CI142 production and fixture acceptance; later E2E blocker

Run34121569827/job101740578964 completed FAILURE at2026-09-07T13:07:36Z, but its complete
unit phase passed3320total/3253pass/67existing skips/0fail/0cancel,2589162.818308ms.
Root read the full authenticated log: all22new host-guard cases2732–2753 passed withoutskip,
launcher2720–2721 passed, and unchanged installed native2818 passed751510.967231ms,
including the original killed-build/retained-marker70 assertions. This confirms the fixture
correction and production repair on the same published SHA; no new local gate is needed.
Secrets, frontend build553assets and built-artifact verification/test also passed.
The first subsequent Chromium E2E launcher failed before browser execution, looking for
/e2e/demo.test.js. The rest of canonical and platform acceptance was not reached, so the
overall DoD stays incomplete. A bounded read-only diagnosis of that next boundary is underway;
no production/E2E source changes or further publication are authorized by this result alone.
