# 47 — Diagnose the written mock keyboard transition failure in CI146

Status: in-progress
Label: ready-for-agent
Blocked by: —
Spec: .scratch/staging-v4-cutover/spec.md

## Scope

CI146 on 668d95a823b6d0731d87e1c0bdfa26f3587957c8 passed the complete unit/integration
suite (3332 tests, 3265 pass, 67 skip, zero failures), including the real tmpfs repair
and integrated Linux flock scenario. The built Chromium release contour failed at
e2e/ege-mock-release.test.js:179:83: after keyboard navigation it did not render the
exact written-task heading «Задание 2» within the existing 30000ms timeout.

Build a narrow agent-runnable reproduction of that exact transition before drawing
a causal conclusion. The bounded Windows matrix stayed green and the separate
Linux browser preparation failed on official package downloads. The current change
is therefore limited to failure-only test observability; it does not repair or
establish the application/test cause. A future cause repair still requires a
correct-symptom red reproduction and regression before any behavior change.

On2026-09-08 main selected the already authorized2026-09-06 diagnostic-only path:
preserve the exact keyboard action, heading assertion and timeout, and add bounded
evidence only after that assertion fails. A new CI run will exercise this evidence;
it is not a retry presented as a repair or acceptance of CI146.

## Boundaries

- One assigned fresh-context agent owns the reproduction and any justified source fix.
- Preserve all unrelated dirty/untracked files and existing issues45/46 source fixes.
- Assigned agent performs no commit, push, full gate, publication or server mutation.
  Main owns review, lint/check/focused checks, authorized diagnostic publication
  and the new full CI under the existing diagnostic-only exception.
- Local isolated test servers only; no paid provider calls or live VK access.
- No changes to deployment protections, timing thresholds or the CI workflow.

## Acceptance — diagnosis/observability only

- [x] Exact-symptom runnable loops and bounded attempted matrix are recorded;
  the local reproduction limitation is explicit and original CI146 red is retained.
- [x] Only the first written heading wait's failure branch gains bounded UI evidence;
  original Enter, heading selector, timeout and successful path remain unchanged.
- [x] No answer text, cookies, storage, tokens, raw errors or network/body data emitted.
- [x] Original Error identity survives unavailable/hung UI, helper and writer failures.
- [x] Four pure unit cases and a separate real-Chromium DOM/privacy check pass.
- [x] Original full release scenario passes with the diagnostic candidate.
- [x] Main completed independent final review, full lint/check, focused4/4 unit,
  separate real-Chromium privacy1/1 and scoped secret scan before publication.
- [ ] New full CI passes before acceptance; diagnostic publication alone is not release acceptance.

The cause and its behavioral regression remain unresolved. No application fix,
minimized target-red reproduction or Linux browser success is claimed by this ticket.

## Evidence

- Run34216448783/job102029213299: failure after45m39s.
- Error: locator.waitFor: Timeout30000ms exceeded waiting for heading «Задание 2».
- No helper-only package prepared, uploaded or installed after this failure.

### Local feedback loops, 2026-09-08

The diagnostic checkout is an LF archive of exact HEAD668d95a, extracted under
`.scratch/staging-v4-cutover/debug/ci146-head-668d95a/`. Its verified build aggregate
`d502d05773e5425a38c8b3ba2d24e74dccbe6a30f15d6c3032ad89033472a8cc` matches CI146.
Its release version is
`sha256-4d3c8a52dc9da5f52fbb784b97a910e10077f8d838fcd6a0212814dfa19e152f`.
The older shared `dist/public` was not used or overwritten. This is a diagnostic
build, not a published or accepted release.

Pinned runtime for every Windows command:
`C:/Users/4FE4~1/AppData/Local/Temp/node-v22.23.2-win-x64/node.exe`.
Both loops use isolated file-backed test data and `createReleaseServerEnvironment`,
with dotenv, VK and paid providers disabled.

- `node .scratch/staging-v4-cutover/debug/ci146-written-transition.mjs 1`:
  GREEN; exact keyboard positions1/2 took73ms, total5109ms. The diagnostic-only
  assertion timeout is3000ms; no source or CI timeout was changed.
- Same command with100 repetitions: GREEN;100 cycles took6544ms, total9730ms.
- The original unmodified full `e2e/ege-mock-release.test.js` imported from the
  isolated checkout after replacing the process environment with
  `createReleaseServerEnvironment({})`: GREEN once, all42 positions and original
  offline/accessibility/result assertions retained.
- `node .scratch/staging-v4-cutover/debug/ci146-original-prefix.mjs 10 4`:
  GREEN10/10 fresh scenarios with4x Chromium CPU slowdown. This replay retains the
  original media setup, readiness checks and assertions, then stops after exact
  written positions1/2. Existing heading timeout30000ms is retained.
- `node .scratch/staging-v4-cutover/debug/ci146-written-transition.mjs 10 30`:
  GREEN10/10 cycles with explicit focus,30ms delay, then physical Enter.
- `node .scratch/staging-v4-cutover/debug/ci146-original-prefix.mjs 5 1 250`:
  GREEN5/5 fresh scenarios with each API reply delayed250ms.
- A20xCPU trial applied from page startup failed waiting for `#aisy-ege.on`.
  This is a different, earlier symptom and is explicitly excluded from ticket47
  reproduction evidence. Subsequent slowdown is applied immediately before the
  original written-position loop, after normal readiness checks.
- `node .scratch/staging-v4-cutover/debug/ci146-original-prefix.mjs 10 20`:
  GREEN10/10 fresh scenarios with20xCPU slowdown at the exact written transition.
  The earlier4xCPU run used the initial diagnostic version applying slowdown from
  page startup; current diagnostic code deliberately confines it to the transition.

These results establish runnable exact-symptom feedback loops, but they have not
yet reproduced the CI failure. No causal conclusion, product change or test
weakening is justified from these green Windows results. The planned bounded
Windows timing trials are complete. The separate Linux environment could not be
prepared: both allowed official Debian Chromium152.0.7977.82 downloads timed out
(HTTP445.8s, HTTPS409.8s). No usable Linux browser image was produced and no Linux
application test ran. Runtime evidence is in
`debug/ci146-linux-browser-runtime/build-notes.md` and `build-https.log`.

### Conditional failure-evidence proposal

While the Linux runtime is prepared, the debug-only file
`debug/ci146-written-navigation-diagnostics-proposal.mjs` (under this feature)
contains the reviewed initial proposal for the existing exact heading wait. After
Linux preparation exhausted its bounded attempts, main authorized diagnostic-only
adoption into `e2e/ege-mock-written-navigation-diagnostics.js` and the first written
heading wait in `e2e/ege-mock-release.test.js`. It reads bounded screen/task-heading/focus/button
metadata only after the original wait fails, caps the read at750ms, emits page-error
counts/categories without raw messages, and rethrows the exact original error even
if evidence collection or stderr publication fails. No cookies, storage, field
values, arbitrary heading text or network/body data are read into its output.

Its companion proposal test passed5/5 checks: real-Chromium DOM/privacy capture,
closed-page fallback, failing stderr writer, unexpected helper failure and bounded
unresponsive-page capture. These verify instrumentation only; they are not a
regression test or claimed repair of the unreproduced CI146 transition failure.
The Chromium fixture check is deliberately outside the ordinary unit-test glob.
The adopted pure cases live in `test/ege-mock-written-navigation-diagnostics.test.js`
and passed4/4; the separate Chromium fixture now imports the actual helper and
passed1/1. `[DEBUG-ci146-written-navigation]` is temporary test-owned evidence and
must be removed or replaced by an established regression once the cause is known.

The isolated checkout now overlays only the two diagnostic-candidate E2E files on
the existing668d95a app/build for the final focused scenario. The untouched LF
archive remains the baseline; its original E2E SHA256 was
`919d15ff8604065be5e4f7bf8369f7f2fcc972f23a09acc2d676d5ac8c9ce5eb`.
The app sources and verified build bytes remain unchanged.
The original full isolated scenario passed with that diagnostic overlay: all42
positions, offline restoration, responsive accessibility and duplicate-free result
reload. The new pure deadline check uses pinnedNode mock timers at749/750ms, so it
does not add a wall-clock performance threshold to the full unit suite.

Final review identified an insufficient microtask flush in that new test. The
in-memory700ms helper mutant initially passed4/4 with `await Promise.resolve()`.
Only the test observation was changed to `await new Promise(setImmediate)` while
mocking solely `setTimeout`. The same700ms mutant then failed the deadline case
(3pass/1fail, exit1), while the real750ms helper passed4/4. The helper and app did
not change. Reproduction command:
`node .scratch/staging-v4-cutover/debug/ci146-deadline-mutant.mjs`.

The unused owned Linux fixture's copied browser harness declares its browser
`document` global locally, because the root e2e-specific lint override does not
apply at that nested debug path. No root lint rule or real harness was changed.
This containment correction does not change the recorded absence of a Linux run.

Main final gate45007 completed exit0: lint PASS; check582JavaScript files and
165inlinehandlers/106names PASS; pure4/4 PASS81.5295ms; scopedsecret scan1646tracked
+5explicit/1650unique/848DockerCOPYinputs PASS. Separate final realChromiumprivacy1/1
PASS1094.4837ms. Final independent review found no remaining blocker after the writer
failure and microtask-observation corrections. No product/script change; all frozen
issue45/46 hashes remain identical. Full npmtest was deliberately not rerun for this
diagnostic-only change under the existing AGENTS exception; no such run is claimed.
