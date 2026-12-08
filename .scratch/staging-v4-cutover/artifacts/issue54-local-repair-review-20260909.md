# Issue54 local repair evidence — in progress

Baseline: 773f4d9096c36344b20ce4c7734ff5b3cd355485. No new commit yet.

## Standards

Independent initial and incremental reviews found no documented-standard breach
or blocking defect. Final scope includes the two production modules, three
integration/fixture files, and the real maintenance adapter/probe. Source/profile
provenance and owner packaging remain outside these static review conclusions.

## Spec

Initial review found P1: changing only archive pathname admitted a new run while
the original controls remained. A genuine Linux regression reproduced it. The
candidate was corrected to refuse default typed continuation and require the
verified capsule's pinned original context and root identities through the real
maintenance adapter. Independent rerun: 7 relevant regressions passed. Renewed
Spec review reports no findings at this boundary, explicitly conditional on
verified capsule provenance; no owner readiness established.

Summary: final Standards0, Spec0. Initial Spec1 P1 reproduced and fixed before
publication. Do not erase that failure from the history.

## Tests

- Genuine recovery RED125/ENOENT and subsequent run RED75/ENOENT, then GREEN.
- Initial two positive cases were insufficient: independent P1 contrast returned
  run0 before original recovery, then revised case refused75 and retained state.
- Final Linux affected suite: 115/115, 0fail, 0skip, 60.890s, one completed run.
- Final adapter boundary probe: 10 checks pass, including real fd8 proof,
  wrong/missing authority, full command/root mismatch, retained source and ABA root.
- Explicit no-ignore lint of adapter/probe passed.
- Earlier Docker failures caused by missing exec/init and insufficient tmpfs were
  not counted as successful suites; exact isolated containers only were stopped.
- Full mandatory Windows gate FINISHED successfully, session69278 closed,
  pinned Node22.23.2, concurrency2. Lint0/19.853s, check0/26.154s, full npm test0:
  3403 tests, 3221 passed, 182 skipped, 0 failed/cancelled, duration4254511.0451ms.
  All seven frozen candidate files remain unchanged. The 19 new Linux-only tests
  are covered by the separately completed genuine Linux suite above.

Terminal log SHA256 values (rechecked2026-09-08T22:29:31Z):
- lint: 069810823635becc679fe696768e5514482fb128703083a740df94375c2a370a
- check: cb364ef240f864484f3f7375777af0eb88a314efb41f2f89a4eabe6086af614b
- unit: 0be76e3a2b21f9a1a7f1bea29c0d125ee9db317743444b7cfffa850c109bfd67

Gate logs: windows-{lint,check,unit}-issue54-repair-20260909.log in this directory.
Full gate hashes prove the candidate remains frozen. No behavior changes during
the gate; any required source change invalidates this candidate's acceptance.

## Final reviewed hashes

- typed module: 58167ccd19162d009a9238e97a576fb26d031834f41115f3a6d8decd6b4fb6c4
- supervisor: b376b47bfdc54c5b2175c3a417de0d6d7df91d79ba5a4b810828866f0bb92a19
- integration: 1882bf36e616bde8421cfb5c490d4e37af9f06e55545bd9386732d76deec84f9
- adapter: aa8027970b8e9856d002c29f2599d9da751cdff009546de54692db939a7bd876
- adapter probe: e4335daad863f057670154ea5f6dcd2b322665f2e9074b3f88caedd7d85c383d

## Remaining acceptance

Additional local diagnostic at20:45UTC: debug/issue54-two-version-control.probe.mjs
passed in2.595s on pinned Linux Node22.23.2, network-none/read-only container.
Eight exact accepted d7 modules create real controls; old recovery refuses125;
out-of-tree repaired capsule plus actual adapter recovers and resumes real typed
adoption. Accepted source and target old module bytes unchanged. Independent
readonly review found no false-positive for this narrow claim. Limits: synthetic
aaaa/bbbb generation directories without installed manifest, synthetic shell
entry/exit1 rather than SIGPIPE, version pin without fd9 Node authority, no full
metadata finalization. This does not satisfy the owner handoff contour below.

The stronger metadata-entry probe also passed: real accepted installation API,
generation/private Node/fd8, actual old metadata entry interrupted125, old recovery
125, repaired recovery0, fresh-process original-profile old-entry resumption0;
metadata finalized, old generation/private Node unchanged. Independent review
confirms this narrow contour. See debug/issue54-metadata-entry-evidence.md; it does
not prove final capsule bootstrap provenance or reproduce live SSH/SIGPIPE.

Remaining: scoped commit/publication/new CI, accepted capsule export,
complete source/original-generation/Node/profile verification and real two-version
owner capsule/untouched metadata-entry contour. Then owner-only detached execution
and postcheck. No new live command, install, recovery or deploy has been performed.
