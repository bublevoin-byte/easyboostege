# 42 — Preserve local progress through WebKit offline access denial

Status: in-progress
Blocked by: —
Spec: .scratch/staging-v4-cutover/spec.md#autonomous-webkit-offline-snapshot-preservation-repair--2026-09-08

## What to build

Make the original iPhone/WebKit local-progress preservation assertion truthful and reliable,
fixing the demonstrated startup/storage or fixture cause without granting offline fresh access.

## Boundaries

- Fresh worker webkit_snapshot42: read-only investigation now; no tests/edits until root clear.
- Root owns docs/reviews/finalgates/scoped per-ticket commits/push/terminalCI.
- Shared e2e/demo.test.js edits serialize with41. Frozen39/40 files stay untouched.
- Report hypotheses, exact file claim and controlled executed RED before any repair.
- Keep actualoffline, deniednetwork-unknown, expected42/owner/generation and all originalassertions.
- No sleeps/retries/skip/timebudgetincrease/forceonline/expectedstatewrite to manufacturePASS.
- Sanitized native individualtest/localfakeprovider only; no secrets/.env/livecalls/downloads.
- Unknown oldWindowscontrol, unrelatedissue05 and server/archive/deploy remain outofscope.

## Files

- e2e/demo.test.js —557 sees local learned0 instead of42 after offline access-denial startup.
- Relevant startup/auth/sync/store modules read-only until demonstrated cause-backed claim.
- One bounded diagnostic harness if needed later; never replaces original complete platformtest.

## Definition of Done

- [x] Controlled real-browser RED distinguishes unfinished legitimate sync from unintended snapshot loss.
- [x] Minimal correction preserves access denial, owner binding and saved progress with originalbudgets.
- [x] Full original WebKit and relevant neighboring tests pass on frozen finalcandidate.
- [x] Independent Standards and Spec review pass.
- [ ] Mandatory full pinned lint/check/unit/source/history checks pass and scopedcommit published.
- [ ] Complete exact-SHA CI result collected; any remaining blocker stated honestly.

## Evidence

Native sanitized originalpackage WebKit/iPhone preflight89308 CLOSED1 in17556ms atdemo557:
actual0,expected42. Initial write/assert42 at551passed; subsequent network-unknown/scr5 checks
passed, only persistedstate assertionfailed. No extra HTTProuteguard, build or productchange.
Basefde5192; frozen39dist553/06176e8ee7e9c3cde4883b693440bb0dccdd0e1e0c32134f39cac819dacc67cd.
Firefox41 later575failure is separatelydiagnosed. No hostedCI/fullgate on thesependingfixes.

On frozen41 demo, bounded native observation93988 preserved42 but laterGrammar failed;
restored earlyWriting route63669 likewise preserved42 thenfailedGrammar. Neither was a42fix.
First held HTTP-route probe57670 failed its capture readiness, NOT the target assertion.
The corrected diagnostic gates the real window.fetch response without HTTP interception or
replacement payload. ControlledRED43976 CLOSED1 in17108ms reproduces original0!=42 after
network-unknown/scr5. Trace: seed42@809ms while splash/locked; actual bootstrapresponse release
restores42→0@811ms, wMigrate writes0@815ms afterToday, offline@819ms; sameowner/generation/key.
Server response omits learned and realstore normalization yields0. This demonstrates legitimate
startup overwriting a prematurely seeded fixture, not a product authorization/data-loss defect.
Matched publicToday-ready-before-seed contrast running; conditional minimal test-only wait is
approved afterGREEN. Native WebKit full acceptance blocked separately byGrammar43.

MatchedGREEN13076 CLOSED0 in16783ms: same actualresponse, restore0@798ms and wMigrate0@803ms,
then Todayreadiness and seed42@839ms/offline840ms; final42 with no postseedwrites, sameowner0.
Final test adds only comment+original5000ms #scr1.on readiness afterfirstreload530–531.
Final native snapshot-only42877 CLOSED0 in16646ms; focusedstore/access/security61/61PASS,
targetedlint/demo+diagnostic syntax/diffPASS. No build/productchange;41 route timing retained.
Finaldemo a336d61690d4391aaaac71ef91ddb8f6fc934ac65885df7a38bf7f0c235671fa;
debug996c7b85d80b492f621c0ad4b9f30d294351d2669aeaae70cd2f519add8672b4.
Root and independent Standards42/Spec42 matchedhashes, bothZERO_FINDINGS. Allworkerchildren
closed;43 owns browserlane. FullWebKit/fullgates/CI remainpending, not replaced by prefixPASS.

Subsequent final combined44 candidate passed full native WebKit43442/91904ms, Firefox52956/
63848ms and Android60990/57719ms on demof5ec74d8, retaining this readiness and snapshot test.
Both43 and44 independent reviews passed. Mandatory combined local gate52831 is running;
new CI remains pending and is not replaced by these local results.
