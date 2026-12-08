# 39 — Restore the demonstrated Practice-to-Reading browser path

Status: in-progress
Blocked by: —
Spec: .scratch/staging-v4-cutover/spec.md#autonomous-practice-browser-transition-repair--2026-09-08

## What to build

Make the real keyboard Practice → Words → resume → back → Reading path reliably verifiable
without losing learner progress or weakening the existing browser assertions. First distinguish
a genuine product transition defect from an incidental test expectation, using the actual CI failure.

## Boundaries

- Fresh worker practice_ci39 owns this diagnosis, smallest demonstrated correction and focused checks.
- Root owns docs, independent review, full frozen gates, exact scoped commit/push and complete CI.
- Read-only exploration is allowed now. Claim exact files and relay executed RED plus ranked
  hypotheses to root before repair. No additional user permission is needed inside this step.
- Keep all original keyboard/resume/layout/access assertions and bounded waits. No broad selectors,
  force clicks, timer increases, sleeps/retries for green, skipped tests or cosmetic UI changes.
- Strict existing loopback/fake-provider environment and browser-network boundary; no .env/secrets.
- Do not touch retained old Windows supervisor controls, unrelated untracked issue05, dependencies,
  server/VPS, provider accounts, release archives or deployment. No worker commit/full-suite/push.

## Files

- e2e/aisy-practice.test.js — observed press timeout at177:62; original scenario and assertions.
- public/screens/practice.js — confirmed synchronous entry focus only; original navigation guards retained.
- .scratch/staging-v4-cutover/debug/practice-transition39.mjs — bounded diagnostic, not release acceptance.

## Definition of Done

- [x] Executed real-browser RED matches the CI missing Reading-action failure and is minimized.
- [x] Ranked hypotheses/contrasts establish the modeled focus cause; hosted scheduling trace is unavailable.
- [x] Smallest correction passes the original keyboard route and all resume/preservation assertions.
- [x] Focused regression, relevant existing browser checks and syntax/lint pass on frozen source.
- [x] Independent Standards and Spec review pass on the exact candidate.
- [ ] Mandatory pinned full lint/check/unit and scoped source/history checks pass; one commit published.
- [ ] Complete exact-SHA canonical/platform result collected; any further blocker recorded honestly.

## Comments

Baseline fde5192ab62b9c7b45c5aa46e0f6fb301f4da805. CI144 run34146701410/job101820191032
completed FAILURE2026-09-07T18:01:09Z after47m31s. Unit3323/3256pass/67skip/0fail; original
retention and delayed variant1508/1509 PASS13.937481/162.321958ms; native2821 PASS677728.6672ms.
Build553/artifact and seven Chromium scripts pass. The eighth, e2e/aisy-practice.test.js,
times out30000ms awaiting the Reading row button named «Открыть: Чтение» after the second
return from Words. No Reading open assertion is reached. Hosted focus metadata is unavailable.

Frozen implementation: Practice e8df1fd67a931fae0ff75e8414ecd23e45adab589cf746edf45a8076c41326b3;
E2E e84ba32aefce4f0d75a68c32cdd172350ed8f9d71f9bd0b37c564650c59af3e8;
debug a41717ca468cdff8c2f54a6657e486e2b916cb7185d0a48e900ce9bd534b284c.
Build553/artifact06176e8ee7e9c3cde4883b693440bb0dccdd0e1e0c32134f39cac819dacc67cd.
Final permanent E2E including initial public heading readiness: baseline production RED3265ms
(focusMAIN, activeWords, correctReadinglabel), restored correction GREEN6594ms. All original
assertions and actions retained. Same artifact Shell3125ms/Vocabulary6859ms PASS; unit33/33,
131.2711ms; scoped lint/3syntax/diff PASS. Worker fixtures and children closed.
Root independently confirmed all three hashes and accessibility E2E exit0. Standalone sanitized
loopback performance preflight exit0: firstload90.0KB, LCP132ms, CLS0, INP96ms, AIindicator109ms,
adaptive overview152ms/preview41ms, all original budgets met. Runtime route guard disables HTTP
cache, so this is local diagnostic evidence, not the unchanged hosted performance acceptance.
Standards review39 ZERO_FINDINGS; separate Spec review39 ZERO_FINDINGS, independently matching
all three frozen hashes. Mandatory full gates and publication/terminal CI remain pending.
