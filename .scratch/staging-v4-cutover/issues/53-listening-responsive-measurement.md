# 53 — Diagnose Listening document height after viewport rotation

Status: in-progress — diagnostics only, no causal correction

Spec: ../spec.md#ci148-listening-responsive-diagnosis--2026-09-08

CI148 on e3d4ac64f2474622e42197364c8f5aba87f3ef51 failed in the existing
reading/listening browser scenario. Evidence: ../artifacts/ci148-failure-evidence.json.
Full helper acceptance and owner cutover remain HOLD.

## Exact symptom

Listening matching with audio, 1440 landscape: window1920×1440, document1920×1920,
phone frame390×844 and screen bottom1382. The previous matrix viewport was1440×1920.
The assertion at e2e/reading-listening-paper.test.js:75 requires document height
not to exceed the current viewport. Its cause is not established by this evidence.

## Bounded scope

Reproduce the exact assertion with the existing real-browser fixture, then minimise
and distinguish a product overflow from a viewport-transition measurement race.
Worker owns a clearly marked scratch probe only until a demonstrated cause.
Do not weaken original viewport, layout, controls, consent or privacy assertions;
do not add arbitrary sleeps, retries or increase budgets for a green result.
No server, VK, provider, deployment, installation or release packaging actions.
Root reviews evidence before any behavioral repair. All local work is retained.

## Acceptance

- [x] Bounded exact-scenario and resize probes completed; local cause was not reproduced.
- [x] Add only fixed numeric viewport/body metadata to the existing synchronous measurement.
- [x] Genuine overflow negative contrast still fails the unchanged original assertion.
- [x] Original complete scenario and independent review of frozen diagnostic bytes.
- [x] Pinned lint/check passed, candidate hash unchanged before/after.
- [ ] Scoped diagnostic-only publication and exact terminal full CI result.

Cause establishment and any behavioral repair remain deferred, not claimed complete.
The existing frame-height readiness condition, two RAFs, all viewports and all
layout assertions stay byte-for-byte unchanged. The metadata is captured in the
same page evaluation as the original layout snapshot so a later healed frame
cannot replace the evidence of the failed observation.

Adjacent diagnostic-only issue52 remains locally validated but unpublished.
Owner environment scripts51 remain draft-only and unexecuted on the server.

## Authorized diagnostic-only candidate — 2026-09-08

Root authorized measurement evidence only under the repository's narrow diagnostic
exception. The natural CI148 failure has not been reproduced locally and its cause
is still unestablished. No viewport/readiness or product repair is claimed; the
acceptance checkboxes above remain open. Earlier unchanged-scenario and resize
observations are retained in `../debug/ci148-reading-listening-evidence.md`.

The sole e2e change is 13 added lines in the existing `paperMetrics` return:
temporary CI148 `viewportGeometry` is read after every original metric, and the same
original assertion serializes it. Fixed numeric root/body rectangles, dimensions,
resolved body minimum sizes, visual viewport and scroll coordinates distinguish
which layout boundary differs. No new awaits, listeners, sleeps, retries, readiness
conditions, assertions, application files, modules or styles were added or changed.

Frozen implementation:

- `e2e/reading-listening-paper.test.js` SHA256
  `590a2ed4912db85a6fb73e7d6d219b0694d1f9ebcab132d153b7b5929e19f61b`;
  Git blob `1f296c9aa2ec542e3158e125d1915cd0ed78a440`.
- `../debug/ci148-listening-metadata-contrast.mjs` SHA256
  `43b278b4c5baa7a1c7fc5a8fa4161c7aa7651902556d6655e8bd1928fcd89f89`;
  Git blob `db2a4d648927d472e6e549436cae77680ab49ccc`.

The clearly marked scratch runner verifies the exact candidate hash and verifies
that removing only the diagnostic insertion restores all published scenario bytes
from `e3d4ac64f2474622e42197364c8f5aba87f3ef51`. It also checks unchanged public
sources and the existing built artifact without rebuilding. Both final modes use
Node22.23.2 and installed Windows Chrome152.0.7977.76, the closed server environment
with dotenv disabled, and loopback-only browser requests. No external browser
request was attempted. The original test owns its temporary fixture; the wrapper
validates its captured canonical absolute directory before its existing cleanup,
while dependency tempfile handling passes through unchanged.

Unchanged built artifact observed in both modes:

- aggregate SHA256 `06176e8ee7e9c3cde4883b693440bb0dccdd0e1e0c32134f39cac819dacc67cd`;
- releaseVersion `sha256-abc8721d86d92a799d1f6273b9785495b84a71e61bca0dba62cd27a039dc7d65`;
- 553 assets; entry `assets/index-CZ1rHVCa.js`.

Final focused commands, run from the server repository:

```powershell
& 'C:/Users/4FE4~1/AppData/Local/Temp/node-v22.23.2-win-x64/node.exe' '.scratch/staging-v4-cutover/debug/ci148-listening-metadata-contrast.mjs' scenario
& 'C:/Users/4FE4~1/AppData/Local/Temp/node-v22.23.2-win-x64/node.exe' '.scratch/staging-v4-cutover/debug/ci148-listening-metadata-contrast.mjs' overflow
```

Final complete scenario: exit0, `Reading/Listening Paper A production Chromium
matrix passed.`, GREEN at9901.68ms. The same e2e candidate also passed at9584.0487ms
before the scratch cleanup guard was narrowed to only the scenario-owned fixture.

Final negative contrast: exit0 means the contrast harness observed the required
original RED; the original scenario assertion itself raised `ERR_ASSERTION` at
`Listening matching task with audio · 1440 landscape: document is taller than the
viewport`, after8463.623ms. Scratch-only DOM injection sets the root element's
actual `min-height:1920px!important`; it does not fabricate returned metrics.
Original values were viewport1920×1440, documentHeight1920 and frame390×844.
The same original assertion JSON included this diagnostic object:

```json
{"root":{"top":0,"right":1920,"bottom":1920,"left":0,"width":1920,"height":1920,"clientWidth":1920,"clientHeight":1440,"offsetWidth":1920,"offsetHeight":1920},"body":{"top":0,"right":1920,"bottom":1440,"left":0,"width":1920,"height":1440,"clientWidth":1920,"clientHeight":1440,"offsetWidth":1920,"offsetHeight":1440,"scrollWidth":1920,"scrollHeight":1440,"minHeightPx":1440,"minBlockSizePx":1440},"visualViewport":{"width":1920,"height":1440,"offsetLeft":0,"offsetTop":0,"pageLeft":0,"pageTop":0,"scale":1},"scrollX":0,"scrollY":0}
```

The runner checked the exact fixed key sets, numeric/null leaves, finite numbers,
and a2KiB size ceiling; this object is531UTF8bytes. A disposable DOM text/attribute
and localStorage canary is absent from the new metadata. This proves diagnostic
availability and retained overflow detection, not reproduction of the natural
CI148 cause. All final browser/server processes and owned fixtures were closed.

Scratch development failures are retained honestly: two startup attempts refused
Windows short-path and then dependency-temp prefix handling before measurement;
two body-only overflow attempts reached a later review/320×720 height assertion
instead of the target landscape; one root-plus-body attempt reached the intended
original height RED but failed the scratch expectation that computed body minimum
height would be1920 (it remained1440). The final minimal root-only injection and
unchanged original assertion produce the verified contrast above. None of these
artificial failures is labeled as a reproduction of CI148.

`git diff --check` passed for the implementation. Root retains lint/check,
independent review, scoped publication and terminal CI evidence. No commit, push,
full suite, rebuild, owner script, SSH/server operation or release archive was
performed by this worker.

Root acceptance of the diagnostic delta: pinned lint/check session9042 completed
exit0;584JavaScript files/165handlers/106names, frozen candidate SHA unchanged.
Independent fresh review_listening53 checked exact E2E and contrast bytes and the
worker evidence, Standards/Scope0 findings, without duplicate execution.
AGENTS diagnostic-only exception applies; full local npmtest was not rerun on this
metadata delta. A new complete exact-SHA CI is still required before helper acceptance.
