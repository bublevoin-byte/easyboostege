# 31 — Owner-approved recovery observation budget

Status: ready-for-agent
Blocked by: None — owner explicitly approved the isolated test-budget decision
Spec: .scratch/staging-v4-cutover/spec.md#owner-approved-recovery-observation-budget--2026-09-06

## What to build

Let the canonical real Linux flock scenario wait up to five minutes for its recovery barrier,
then execute all the original lock, restoration and cleanup assertions. The owner's latest
«разрешаю» approves only this previously discussed test observation change, not deployment.

## Scope

- Set only the recovery wait's existing explicit timeout argument to 300000ms; brief rationale.
- Keep generic120000ms, all other waits, all assertions and all production sources unchanged.
- Do not change historical reduced diagnostics, workflow budgets, dependencies or live state.
- Root owns full gate, independent reviews, one scoped commit, authorized-branch publication
  and native acceptance; worker must not commit, push, deploy or change unrelated documents.
- Review base: a1ae9854be4a1c91ca37a473008ad14d9bbfcefd plus this ticket's worktree diff.

## Files

- test/staging-release-lock.integration.test.js — recovery wait call only, originally line999.
- This issue — worker's focused evidence; root records acceptance and final status.

## Definition of Done

- [x] Only the approved observation budget and explanatory comment changed in test source.
- [x] Every existing functional, error, lock and cleanup assertion preserved.
- [ ] Relevant finite observer contracts and syntax checks pass; source-bound consumers checked.
- [x] Independent Standards and Spec reviews report no unresolved findings.
- [x] Mandatory npm lint/check/test gate passes on the frozen changed source.
- [ ] One scoped commit on the existing authorized branch; exact native outcomes recorded.
- [ ] No deployment-readiness claim unless full native acceptance actually passes.

## Baseline evidence

Native11 full job101367460239/run33988906529: recovery wait120013ms fails; reduced recovery
job101367460225 reaches197775ms and closes expected1 at237423ms, finalState verified-current.
Canonical CI135/run33988906525/job101367460224 is now terminal failure, duration38m59s:
3284tests/3216pass/1fail/67skip/0cancel,2272251.716113ms; PG51/51,15609.205964ms.
Sole failure is the full real-flock scenario,534433.772077ms, AggregateError
"lock integration scenario and cleanup both failed". The reporter omits nested causes, so
this log does not independently prove the exact underlying timeout or cleanup error.
Deploy build77259ms/exit221612ms; rollback tree116380ms/exit185163ms; recovery starts with no
barrier or exit diagnostic afterward. Later release build/browser gates were not run.

## Comments

### Bounded implementation and focused evidence — 2026-09-06

Changed only the canonical recovery-barrier call to pass its existing third timeout argument,
`300_000`, and added one rationale comment citing the observed roughly198s barrier arrival.
The exact source diff is2insertions/1deletion in one hunk. Generic120000ms, all other waits,
every assertion and cleanup operation, production sources and historical diagnostics remain
unchanged. `node --check`, focused ESLint and scoped `git diff --check` passed.

Frozen working-file SHA256 for `test/staging-release-lock.integration.test.js`:
`e359e9128be473f96f916765b1715aadbd425c9855e2a5cd7a2421d13a44f574`.

One focused run used pinned Windows Node22.23.2, `--test --test-concurrency=1`, and the five
existing files below. The child environment first removed case-variant PATH keys and
prepended the pinned runtime; Git Bash resolved `/tmp/node-v22.23.2-win-x64/node` and reported
v22.23.2. An earlier read-only PATH probe had resolved system Node24.16.0; that environment
was corrected before the tests. No retry was run.

| Existing test file | Tests | Pass | Fail | Skip |
| --- | ---: | ---: | ---: | ---: |
| `test/staging-release-lock.integration.test.js` | 11 | 10 | 0 | 1 |
| `.scratch/staging-v4-cutover/diagnostics/native-lock-profile.test.mjs` | 12 | 11 | 0 | 1 |
| `.scratch/staging-v4-cutover/diagnostics/native-bounded-timing.test.mjs` | 5 | 2 | 0 | 3 |
| `.scratch/staging-v4-cutover/debug/ci126-rollback-only.test.mjs` | 11 | 8 | 1 | 2 |
| `.scratch/staging-v4-cutover/debug/ci133-recovery-only.test.mjs` | 38 | 20 | 0 | 18 |

Aggregate:77tests/51pass/1fail/25skip/0cancel,44940.017ms,exit1. The real Linux flock scenario
was platform-skipped; these Windows results do not prove native recovery or a performance SLA.

The sole failure is CI126's existing `separate observed rewrites of the same phase remain
visible without exposing file metadata` at test line116: actual4 timeline rows versus
expected3, duration2766.5496ms, assertion `distinct sampled rewrites cannot collapse into
one phase`. Read-only inspection shows this test directly creates a finite Node child that
writes the same phase three times900ms apart, then invokes `startChild`/`observeRollback` with
an inline fixture and explicit300ms/4000ms observation bounds. It never invokes
`prepareFixture`/`loadFactories` or reads the changed integration source. Both CI126 module
and test match published `a1ae9854be4a1c91ca37a473008ad14d9bbfcefd` exactly. The existing
observer records a new row when either the phase or separately read mtime changes; the
failure report contains no row contents, so the exact origin of the fourth row is unproven.
This is an unchanged independent observer failure, not evidence of source-consumer breakage
from the recovery argument. It is preserved and reported to root; no diagnostic edit or
weakened assertion was made.

Source-bound consumer inspection found no required edit: CI123 fixture-tree, CI124 preflight,
CI126 factory loader, CI129 supervisor-cost, CI130 release-pair and native-bounded-timing all
extract factory/installer slices before the changed scenario call. CI133 and later reduced
observers reuse those factories. Native-lock-profile invokes the unchanged exact test name,
without matching the recovery call's source shape. The reduced recovery diagnostic retains
its own120000ms bound. The frozen-gate utility hashes the current input file rather than
requiring a hard-coded historical digest. No source-bound consumer expansion is needed.

Full repository gate, independent reviews, final acceptance/status, commit and authorized
publication remain with root. This worker did not run a real Linux flock scenario, the full
suite, install, commit, publish or deploy.

## Root review and mandatory gate — 2026-09-06 05:24 Omsk

Independent fresh Standards review:0hard/0heuristic findings. Independent fresh Spec review:
0findings. Both reviewed source e359e9128be473f96f916765b1715aadbd425c9855e2a5cd7a2421d13a44f574
against a1ae985. Source-bound consumers are compatible; CI126's independent Windows observer
failure above remains recorded and is not relabelled green. Production/workflows unchanged.

Fresh mandatory pinned Windows lint/check/test gate20260906-recovery31 is in progress,
session66243/runner39820, Node22.23.2 parent and Bash child, concurrency2. Existing local runner
checks frozen test/production hashes before and after every phase and never publishes or
deploys. Approved execution is outside the known Windows child-termination sandbox restriction.
Lint0/9716ms and check0/21810ms passed; unit pending. No source edits after this freeze.

Full gate completed0 at2026-09-06 06:18Omsk:3312tests/3184pass/128platformskip/0fail/0cancel/
0todo, TAP3293251.0168ms, runner3293564ms. All frozen source hashes unchanged. Check covered
574JavaScript files and165inline handlers/106names. The earlier separate CI126 diagnostic
failure remains recorded; it is not part of this successful mandatory default-test run.
Root is preparing the single scoped commit/publication; native acceptance is still pending.
