# 41 — Restore the Firefox offline Grammar browser path

Status: in-progress
Blocked by: —
Spec: .scratch/staging-v4-cutover/spec.md#autonomous-firefox-offline-grammar-repair--2026-09-08

## What to build

Make the original Firefox offline Words-to-Grammar browser route pass honestly, correcting only
the demonstrated browser/product/fixture cause and keeping access and offline guarantees intact.

## Boundaries

- Fresh worker firefox_offline41 owns diagnosis, smallest correction and focused tests.
- Root owns tracker/reviews/final full gates/per-ticket commits/prototype push/terminalCI.
- Report ranked hypotheses and executed RED, claim exact files before repair. Product initially readonly.
- All five frozen39/40 files stay untouched. Wait for root's remaining WebKit preflight before build.
- Retain5000ms, trueoffline, original assertions, safe owner/session and denied unknownnetwork access.
- No skips/retries/sleeps/forceonline/mockedinternalnavigation/unearned preload to obtainPASS.
- Sanitized documented standalone tests and local fakeprovider only; no.env or livecalls/downloads.
- Old Windows controls, unrelated issue05, VPS/archive/deploy/main/history remain outofscope.

## Files

- e2e/demo.test.js — observed575 timeout after Words works offline and returning to Today.
- Relevant existing lazy navigation/serviceworker modules readonly until cause-backed claim.
- One bounded clearly labeled diagnostic if required, never substituted for complete originalE2E.

## Definition of Done

- [x] Reproduce and distinguish missing readiness/cache from product navigation or environment behavior.
- [x] Minimal cause-backed correction retains every existing offline/access/platform assertion and budget.
- [x] Complete original Firefox and relevant adjacent platform checks pass on frozen candidate.
- [x] Independent Standards/Spec reviews pass.
- [ ] Mandatory full pinned lint/check/unit/source/history checks pass; scoped commit published.
- [ ] Complete exact-SHA canonical/platform CI result collected, with remaining blocker recorded honestly.

## Evidence

Basefde5192, unchanged39artifact553/06176e8ee7e9c3cde4883b693440bb0dccdd0e1e0c32134f39cac819dacc67cd.
Guarded platformpreflight65856 CLOSED1: AndroidPASS58177ms, FirefoxFAIL21218ms atdemo575
#scr3.on timeout5000. Cache-mutating interception was explicitly tested as a possible cause:
native documented directscript with only sanitizedenv38609 CLOSED1 Firefox20289ms, same575failure.
No extra HTTProute instrumentation in the secondrun. WebKit not reached and will be run separately.
All17neighborChromiumscripts, repaired oral40 full48056ms, quality tooling and frozen39focused
checks passed. No new hostedCI/fullgate41 has run; no cause selected yet.

Final41: the early existing writing page.route was still active in both original failingruns.
Vary runtimefallback candidate was falsified by nativeFirefox20275ms and fully reverted,
including its added unit model. Restored product553/06176e8e has zero serviceworker/unit diff.
Single-variable deferred registration of the identical mock callback passed fullFirefox64354ms;
minimal test edit passed complete nativeFirefox62739ms and Android57562ms. The final diagnostic
--early-writing restores original registration timing and reproduces exact #scr3.on5000ms
RED20179ms. No original assertions, budgets, fake responses or product/cache logic changed.
Focused offline/PWA109/109 PASS379ms, scopedlint/2syntax/diff/artifact verifierPASS.
Frozen demo dc85e2ca5463fd9dbd392ae34bf6121696e0811eb5590a9521ca496844c2052e;
debug e731fbf7db93ab3f1e9b551b80cd065cb783d9cb3bf3e52be35cc92e58740d4a.
Root independently matched bothhashes; Standards41 ZERO_FINDINGS, Spec41 ZERO_FINDINGS. Allworker
children closed;42 now has the timing lane. Fullgate/publication/newCI remainpending.
