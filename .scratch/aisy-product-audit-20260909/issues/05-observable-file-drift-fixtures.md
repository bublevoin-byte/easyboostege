# 05 — Make observable file-drift fixtures independent of clock ticks

Status: done
Blocked by: —
Spec: ../spec.md (Testing Decisions: bounded verification and preservation of guards)

## What changes

Three existing archive-freeze regression scenarios must arrange a real, observable metadata change during their existing descriptor-copy interleaving. After the existing append/truncate or same-size content write, explicitly advance the real source mtime by one second and assert that the filesystem reports the change while device/inode/size and intended content conditions remain unchanged. No production guard changes.

## Evidence and agreed seams

- Parent explicitly approved these existing public seams: `freezeBoundedFileIntoReservation`, `restorePostgresBackup`, and `verifyPostgresBackup`. Filesystem writes and stat results remain real; no mocked verifier or timestamp result.
- The unchanged scenarios failed in ../linux-canonical-unit-qualified.log and both staging scenarios failed again on the native-volume run. Real nanosecond stat probes reproduce identical dev/inode/size/mtime/ctime across append/truncate on tmpfs, overlay, and native ext4 on this WSL2 kernel. This is not uniquely a tmpfs issue.
- The bounded diagnosis and the general limitation remain recorded in ../linux-filesystem-identity-limit.md. This fixture correction does NOT fix detection of metadata-identical same-tick mutations and does not establish corrupted snapshots in the three observed failures.

## Bounds

- Only the two existing mutation seams in `test/staging-bounded-stream.test.js` and the existing same-size mutation block in `test/production-image-build.test.js`.
- Preserve every original rejection, primary-error ordering, foreign-output preservation, and no-Postgres-command assertion.
- Preserve unrelated issue03 backup tests in the shared production-image-build file.
- No sleeps, retries, test removal, reporter changes, production/helper changes, deadline changes, live actions, or edits to the running frozen Linux source.
- Focused pinned Node22 runs and isolated scratch-only mutant checks are permitted. Full source/gate/commit handling and independent Linux review remain parent-owned.

## Definition of Done

- [x] Each scenario asserts genuine mtime drift plus intended inode/size/content assumptions at the existing interleaving.
- [x] Original behavioral assertions remain unchanged and focused tests pass with pinned Node22.
- [x] Scoped mutants demonstrate that missing source-drift rejection and wrong cleanup/error behavior remain detectable, where practical.
- [x] Independent review of final two-file diff completed.
- [ ] Full required lint/check/unit gate is recorded against the final candidate, not retroactively applied to the failed frozen run.
- [x] One separate test-only commit, with truthful PROGRESS entry (parent-owned).

## Frozen local result

Implementation is frozen at the two hashes in ../issue05-fixture-evidence.md. Windows pinned Node22 focused family: 8/8 PASS, no skips; five separate loader-only mutants: each fails at its intended original assertion, actual exit1. Scoped ESLint and `git diff --check` pass. Independent standards review reports no findings on the exact hashes; spec/native Linux review and complete candidate gate remain pending. No production file was modified, no test removed, no failed full-run record reclassified.

Subsequent independent standards/spec and root reviews have no actionable P1/P2
findings on the final hashes. Native Linux focused11/11 and exact-snapshot
lint/check pass. The full serial command58664 is still running; its intermediate
passes are not a completed gate. Final source/exit/skips evidence belongs in
../linux-final-serial-receipt.md. The preceding paragraph is historical evidence,
not the latest review status.

## Current publication decision

All three corrected scenarios passed inside serial58664 with unchanged limits;
that full command was later interrupted after an unrelated stale recorder test
failed. Its required full-unit PASS remains unchecked above. The owner explicitly
directed publication without another full-run wait; see
../current-release-authorization.md. Independent review, focused11/11 and final
lint/check are complete. This test-only repair is committed independently from
the backup03 additions; the known same-tick limitation remains documented.
