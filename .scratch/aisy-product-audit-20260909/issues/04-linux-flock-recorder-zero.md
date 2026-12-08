# 04 — Accept valid Linux flock recorder PID zero

Status: done
Blocked by: —
Spec: ../spec.md (release verification), bounded release-verification repair within the owner-authorized audit/deploy request

## What changes

The real POSIX release-maintenance entry must accept Linux's canonical `0` recorder PID for an otherwise exact descriptor-bound exclusive FLOCK. The recorder PID is not process ownership authority: all existing descriptor, file owner/mode/content, device/inode, lock type/range and process-lifetime checks remain mandatory.

## Evidence and agreed test seams

- Existing real launcher and independent competing flock prove the descriptor remains exclusively locked, while `/proc/self/fdinfo/8` records PID 0 and the current parser rejects it. Raw normal/native-PID probes are preserved in ../linux-maintenance-lock-proof.log and ../linux-nativepid-maintenance-proof.log.
- Primary Linux source research is separate: ../linux-flock-primary-sources.md. Implementation is contingent on that contract and a real child-alive → child-exit → explicit-unlock reproduction, not a waiver of a failing guard.
- Root confirmed the public `consumePosixReleaseMaintenanceLock` seam with only filesystem/proc boundary fixtures (the real parser, no mocked verifier), plus real Linux launcher/binding lifetime tests.

## Bounds

- Only `descriptorInfoProvesExclusiveLock` recorder token compatibility, targeted tests and evidence.
- No launcher redesign, private parser export, timer/recovery/Windows guard change, PWA assertion relaxation, credential use, paid calls or VPS mutation.
- Product source and frontend artifact remain frozen at `84a7228872a7fdcea6da71990891c7c34e22203f0ae428dd73515704db6a993f`.
- No commit from this subtask; full gate and provenance remain root-owned. The ongoing full suite may have loaded the old module and must not substitute for the post-fix focused run.

## Definition of Done

- [x] Official kernel contract plus real child-exit evidence demonstrate that zero may represent a held lock.
- [x] RED then GREEN for canonical zero; existing positive/-1 forms still work.
- [x] Malformed/negative/leading-zero recorder, shared/wrong type, wrong device/inode/range and unlocked inputs reject.
- [x] Real Linux lock before and after recorder-child exit passes; explicit unlock rejects new and retained authority.
- [x] Independent review and exact affected post-fix tests pass without bypasses.
- [x] Exact PWA, then canonical 28 scenarios run through existing maintenance launcher; failures remain explicit.

## Implementation and frozen evidence

- Production helper diff: two explanatory comment lines and exact recorder token `0` added to the existing regex; no other condition changed. The matching Microsoft kernel `linux-msft-wsl-5.15.167.4` explicitly documents this valid fdinfo representation. Primary links and caveats: ../linux-flock-primary-sources.md.
- Portable public-seam RED: 1/1 failed with `exclusive lock is not held` (../linux-flock-unit-red.log).
- Real Linux RED: 2/2 failed; the genuine launcher test observed child alive PID 54 accepted, then child exit → recorder 0, independent conflicting flock exit 1, and the old parser rejected the still-held lock (../linux-flock-real-red.log). This handshake-controlled observation establishes the child-exit mechanism directly; native-PID flags alone were insufficient to do so.
- GREEN on final clean Linux source: `node --test test/posix-maintenance-flock-lifetime.test.js test/staging-quiescent-maintenance.test.js test/posix-release-maintenance-scope.test.js test/posix-release-maintenance-batch.test.js` — **44/44 PASS**, no skips, 1303 ms (../linux-clean-maintenance-green.log). New portable set: 24 PASS / 1 Linux-only SKIP on Windows. No old test was removed or relaxed.
- Independent reviewer found one test-isolation P2: inherited GitHub RUNNER_TEMP could override the mkdtemp. Corrected with the same complete, test-owned CI environment passed to scope and launcher. Reviewer rechecked the fix and reports no open P1/P2; both standards and scope axes have zero findings. Scoped ESLint and diff check passed.
- Frozen canonical candidate uses HEAD `29bf2dcef48741184128889fb8fecf3ecbe6d0c2` plus exactly 33 root-approved source/test overlay paths. Other tracked files, including necessary `.scratch` fixtures and PROGRESS, come from HEAD; unrelated dirty/untracked infrastructure and prototypes are excluded. Root may later append a truthful audit-only PROGRESS section, which is not represented as tested text here.
- Full normalized source manifest: **1687 files**, SHA-256 `49bbc5072ea753dc98487d7b5bbf35e1e0385310c96dc02fc5557224f46bf1d3` (../linux-frozen-source-manifest.json). Fresh clean Linux build remains product artifact `84a722…`, 553 verified assets. Snapshot files remain frozen until canonical commands terminate.
- Exact PWA completed through the existing launcher with terminal exit 0 (exec28989, ../linux-pwa-postcompat.log), including the unchanged persistent-profile installability assertions. Canonical browser28 subsequently completed **28/28 PASS, actual exec22244 exit 0** on the separately authorized internal-only network. Post-run source/artifact hashes remained unchanged. Full receipt: ../linux-canonical-browser-receipt.md; raw output ../linux-canonical-e2e-internal.log. Its first network-none failure remains preserved, and no product/test assertions changed for that environment correction.
- Canonical full unit remains **not green**. The first two known-invalid environments were stopped with actual test exec137, not relabelled pass. The third full command exec62246 terminated exit1 (3439 total, 3294 PASS, 80 FAIL, 65 SKIP); its private 2 GiB tmpfs filled, exposing real capacity guards, plus same-tick file-identity failures. Raw evidence remains in ../linux-canonical-unit-qualified.log. A native ext4 volume preflight is pending before any further full command. See ../linux-invalid-environment-runs.md. No deployment or paid flow was run.

## Existing launcher assertion follow-up and commit

Serial58664 exposed one missed integration assertion: the real helper-launcher
test still required a positive recorder. Isolated native RED confirmed actual
`FLOCK ADVISORY WRITE 0` rejected only by that test regex. The one-fragment test
change permits canonical0 while retaining fd8, dev/inode, exact type/range,
consumer proof, separate Node-authority PID equality and tamper rejection.
Independent review found no other stale positive-only fdinfo assertion.

Exact native regression then passed1/1 and the existing native family44/44;
final Linux lint/check passed (exec82484). No additional production guard change
or timer adjustment was made. New external source manifest c06bf8a389e128edffbf220886202eafd0b22c16d4392f4c935a64d216f78915
has35 approved overlays and1687 files, with unchanged frontend84a722.

The owner instructed immediate publication; serial58664 was stopped with actual
exit137/one known failure and retained evidence, not a completed PASS. See
../current-release-authorization.md. This correction and its integration test
are recorded in one separate commit; no live helper reinstallation is implied.
