# 43 — Restore native WebKit offline Grammar navigation

Status: in-progress
Blocked by: —
Spec: .scratch/staging-v4-cutover/spec.md#autonomous-webkit-offline-grammar-repair--2026-09-08

## What to build

Correct the demonstrated native WebKit offline Grammar failure on frozen41, retaining the
actual offline contract and every original assertion. Do not assume the Firefox cause is enough.

## Boundaries

- Fresh worker43: read-only source/hypothesis preparation while42 finishes its snapshot contrast.
- No browser/build/test run or source repair until root releases the timing lane.
- Claim exact files after controlled RED; no retained speculative serviceworker changes.
- Keep frozen39/40 and41 mock timing, all original assertions/budgets and owner/access boundaries.
- No skips, retry-for-green, extra sleeps, forced online state, artificial preload or internal-nav mocks.
- Native cached WebKit, pinned Node, sanitized local fake-provider fixture; no downloads/livecalls.
- Root owns tracker, independent reviews, full gates, scoped commits/push and exact terminal CI.
- No server/archive/deploy, unknown Windows control mutation/replacement, unrelated issue05 or main.

## Definition of Done

- [x] Controlled executed RED and causal contrast distinguish product cache from browser fixture behavior.
- [x] Minimal correction preserves actual offline access and all original acceptance assertions.
- [x] Complete native WebKit and relevant neighboring tests pass on frozen combined candidate.
- [x] Independent Standards/Spec reviews pass.
- [ ] Full pinned lint/check/unit, source/history scans and scoped publication pass.
- [ ] Complete exact-SHA CI collected without relabeling incomplete stages.

## Evidence

On frozen41 demo dc85e2ca5463fd9dbd392ae34bf6121696e0811eb5590a9521ca496844c2052e,
native WebKit bounded storage diagnostic93988 CLOSED1 in23642ms. The prior snapshot42 assertion
now passes with sameowner/generation, but later demo575 #scr3.on times out5000ms offline. The
Writing route is not yet installed at this point. Built553/06176e8e product is unchanged.
This is local Windows WebKit evidence, not a hosted CI result or physical iPhone acceptance.

## Confirmed scope after native counterexample

- e2e/loopback-transport-gate.js — new small TCP-only owned loopback outage helper.
- test/e2e-loopback-transport-gate.test.js — real transport/negative/isolation regressions.
- e2e/demo.test.js — WebKit private backend/public gate origin and only six authenticated
  offline toggles; keep earlier launchRace nativeoffline,41route and42readiness intact.
- .scratch/staging-v4-cutover/debug/webkit-offline43.mjs — bounded causal diagnostic, not acceptance.

Native43RED57132/23805ms. Temporaryfallback observer55931/23691ms and positiveSWentry observer
23617/23676ms show workingonlinechannel but zeroSWofflineevents for the3failedJS. Allassets
present200; Vary not demonstrated. Removing priorcontexts46104/13600ms stillfails. Original
SW fullyrestored and build553/06176e8e verified. No productrepair retained.
Tiny actual-listener/socket-closed counterexample: WebKit nativeofflineRED720ms; Firefox
nativeofflineGREEN8464ms fromactualcache; sameWebKit transportdownonlyGREEN4815ms/cache42/43.
Independent version-matched native source confirms m_emulateOfflineState fails beforeSW, with
no Windowsconditional. Therefore the repair is real TCP outage in this WebKit fixture, not a
speculative productioncache change or an assumption that unchangedLinux willpass.
See the spec's confirmed transport decision: preserve exact publicorigin/bytes/allassertions,
negative privatehealth/no-forwarding proof; no navigator mock/OS-offlineevent acceptance claim.
Root approved the exact three implementation files above; full gates/CI remain pending.

## Frozen implementation and independent review

The real TCP unit regression passed 2/2 in 96ms. Deliberately ignoring the outage flag while
cutting existing sockets failed the new-connection assertion (2 != 1), establishing behavioral
sensitivity. Final scoped lint, syntax and diff checks passed. Full original native Firefox
30336 passed in 62411ms; Android83504 passed in 57585ms. All owned children closed.

WebKit59288 passed all three outage negative-health/no-forwarding checks, cached Words/Grammar,
snapshot/access and the complete Grammar2.0 section, then failed the separate Writing44 result
assertion in 64495ms. That run preceded the cleanup-only nested-finally edit: it is not an exact
final full WebKit PASS. Combined final platform acceptance remains pending44.

Frozen SHA256:
- demo: d26fe9afae25bb9094effa363c609ca9526a7fd79ffcd8833d1a7b479a52a87a
- helper: d9067f2462153691e1df18b6a9d0bb5e58e925ca1897e58f55f155c6c2022c6c
- unit: 94e209ecb31e7ed5fb8b8065095c3f0eea3cb28cd5704d4eba5c9a92ede894a1
- diagnostic: 99c16270b4980a06e6693b1959cc9fcd62830fad81c25b9ec59ce05b585daf66

Fresh Standards43 and Spec43 independently verified all four hashes and the isolated42→43
demo blob diff; both returned ZERO_FINDINGS. Exact demo Git blob
de3e0db3eb798ebe17d59f06d5bfd1fda707889a is saved for later per-ticket staging, not committed.
Product SW remains unchanged and artifact553/06176e8e is preserved. No full gate, push or new CI.

Subsequent combined44 acceptance: full native WebKit43442/91904ms, Firefox52956/63848ms and
Android60990/57719ms all CLOSED0 on demof5ec74d8, with this helper and all43 assertions unchanged.
Both44 reviews also passed. Mandatory combined full local gate52831 is now running; CI pending.
