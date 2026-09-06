# 32 — Consistent owner-approved observation in the full lock scenario

Status: in-progress
Blocked by: None — ticket31 change published; owner explicitly approved the remaining three waits.
Spec: .scratch/staging-v4-cutover/spec.md#owner-approved-scenario-observation-budgets--2026-09-06

## What to build

Allow up to300000ms at each of the four barrier arrivals in the existing real Linux flock
scenario. Recovery already has that argument; add it only to initial build, rollback/tree and
killed-build, retaining every proof and production limit. The owner explicitly replied
«разрешаю» to this precise proposal on2026-09-06.

## Scope and ownership

- Only three existing timeout arguments and optionally one brief rationale comment.
- Generic120000ms, all finite waits, current recovery call/comment, all assertions unchanged.
- No production/workflow/diagnostic/dependency change; no skipping, retries or fake-clock test.
- Worker owns source and its focused evidence here; root owns spec/PROGRESS/checkpoint,
  independent reviews, full mandatory gate, commit and authorized-branch publication.
- No worker commit/push, browser/VPS action, real local Linux flock run, packaging or deploy.
- Baseline0f953438da136e6b03796338c50880d6252c6100. Preserve unrelated dirty/untracked files.

## Files

- test/staging-release-lock.integration.test.js — original calls at962,981,1018 only.
- This ticket — focused implementation evidence and statuses.

## Definition of Done

- [x] All four canonical barriers explicitly use300000ms; only the three approved calls changed.
- [x] Generic/finite waits, all assertions and all production/workflow sources unchanged.
- [x] Focused contracts/syntax/lint pass and source-bound consumers remain compatible.
- [x] Fresh independent Standards and Spec reviews have no unresolved findings.
- [x] Mandatory pinned full lint/check/test gate passes on frozen sources.
- [ ] One scoped commit/publication; actual native and canonical CI outcomes recorded.
- [x] No deploy-readiness claim unless required acceptance passes.

## Comments

Baseline native12/run34001040543 full job101399836091: rollback/tree120010ms timeout at981,
config-json-complete/upCountmissing/treeabsent, empty output; recovery never reached.
Reduced rollback succeeded: tree75433ms/closed0at118899ms. These observations justify the
approved policy but cannot prove an application performance SLA.

Completed canonicalCI136/run34001040542/job101399836223 (33m55s) is a different failure:
3284tests/3216pass/1fail/67skip/0cancel,1963355.518849ms; PG51/51,16011.618634ms.
Full flock442404.609615ms: process exited before recovery barrier, status125/no signal,
elapsed133523ms,up-complete/upCount1/treepresent,stdout30; bounded stderr contains recovery
handoff tail, initial cause not visible. Deploy build56544ms/closed0at168189ms; rollback
tree85374ms/closed0at138369ms. Recovery300s was reached but failed early, killed-build not
reached. This patch must not hide or claim to resolve that early-exit evidence.

### Focused implementation evidence — 2026-09-06

The worker claimed this ticket and changed exactly the three existing calls at lines 962,
981 and 1018 by adding the third argument `300_000`. No optional comment was needed.
The recovery call and its comment at lines 999–1000 are unchanged. Comparison with
`0f953438da136e6b03796338c50880d6252c6100` contains only these three source-line changes.
The generic `120_000` default, finite budgets, every assertion and immediate early-exit
handling remain unchanged. No tracked production, workflow or diagnostic source changed.

Frozen working-file SHA-256 for `test/staging-release-lock.integration.test.js`:
`e8e7acfc9afc87ae542052309c6d8e227e945fe9b182bdbad49fc4d458cf969f`.
The worker notified root of the freeze before the mandatory gate/reviews and will not edit
the source further. `git diff --check` for the changed source passed.

Validation used Windows Node `v22.23.2` from the owner's pinned executable. The inherited
environment was copied, all case variants of PATH removed, and the pinned Node directory
prepended to one PATH key. Git Bash independently resolved `/tmp/node-v22.23.2-win-x64/node`
and reported `v22.23.2`.

- Syntax: `node --check test/staging-release-lock.integration.test.js` passed.
- Scoped lint: `node node_modules/eslint/bin/eslint.js test/staging-release-lock.integration.test.js` passed.
- One focused run with `node --test --test-concurrency=1 --test-reporter=tap` over the changed
  integration file, `diagnostics/native-lock-profile.test.mjs` and
  `diagnostics/native-bounded-timing.test.mjs`: 28 tests, 23 pass, 5 existing platform skips,
  0 fail, 0 cancelled, 0 todo; duration `4157.9141 ms`.
- Breakdown: integration 11 tests / 10 pass / 1 Linux flock skip; native profile 12 tests /
  11 pass / 1 Linux `/proc` skip; native bounded 5 tests / 2 pass / 3 Linux skips.
- All three tested files retained their pre-run SHA-256 values. The canonical Linux flock
  scenario was not executed locally; its existing Windows platform condition skipped it.

Read-only source-consumer inspection compared and syntax-compiled the four distinct source
slices used by fixture-prefix, bounded/preflight, rollback/reduced-recovery and hermetic
installer consumers. Every slice was unchanged against the baseline and compiled. The
complete prefix before the canonical scenario, including helper functions and finite tests,
was unchanged. The native profile's exact scenario selector still matches. Historical
reduced rollback/tree and recovery observers retain their own `120_000` budgets; none of
these comparators establishes the canonical 300-second acceptance result.

Root still owns the independent Standards/Spec reviews, full pinned lint/check/test gate,
scoped commit/publication and actual native/canonical CI outcomes. Ticket status remains
`in-progress` until those steps complete. The separately observed CI136 recovery exit 125
at 133523 ms remains unresolved; this observation-budget patch does not establish its cause,
repair it, or demonstrate deployment readiness.

## Root review and full gate — 2026-09-06 13:42 Omsk

Fresh independent Spec0findings; Standards0hard/0heuristic. Both reviewed the frozen exact
three-call diff against0f95343 and verified source e8e7acfc9afc87ae542052309c6d8e227e945fe9b182bdbad49fc4d458cf969f.
Full pinned Windows gate20260906-scenario32 now runs, session57303/runner38752, Node22.23.2
parent and Bash child, concurrency2, existing unchanged runner. Lint0/11620ms and
check0/24579ms passed (574JS,165handlers/106names); unit pending. Seven frozen hashes verified
unchanged after each completed phase. No commit/publication until the required gate completes.

Read-only early-exit inspection: the existing lifecycle report returns only the last1024bytes
of stderr. The transaction supervisor has several distinct branches that resolve125 while
reporting retained recovery authority; not all publish their primaryFailure message. Therefore
the CI136 handoff tail cannot establish whether rollover, target-status proof, session
settlement or another fail-closed condition caused this exit. No guessed production repair,
additional diagnostics or assertion change was made. Future actual native result is needed.

Full gate completed0 at2026-09-06 14:41Omsk. Unit3312tests/3184pass/128platformskip/0fail/
0cancel/0todo, TAP3584932.0659ms, runner3585269ms. Lint/check results above unchanged;
all seven frozen hashes verified unchanged after completion. Session57303 is closed0.
Logical production helper independently rechecked as58b2de5ff7cdce8e60bd454b4b9d55236c973bf85734d39c9bc685577ed3e035.
Root now prepares one scoped commit and previously authorized prototype-branch publication.
No new native acceptance or deployment claim; early CI136 exit125 remains unresolved evidence.
