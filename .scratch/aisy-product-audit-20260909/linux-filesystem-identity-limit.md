# Filesystem identity: same-tick mutation limit

2026-09-09. Bounded read-only diagnosis; no product/test change, guard weakening, new test run, server action, or broader repair. Source paths below are repository-relative.

## Exact three failures

`linux-canonical-unit-qualified.log:3512–3562` records:

- `test/production-image-build.test.js:2663`: at `:2699` the short original archive is written into the private frozen output; at `:2702` the source is overwritten with different bytes of the same length. The restore branch unexpectedly reaches Docker image inspection instead of `BACKUP_ARCHIVE_CHANGED_DURING_FREEZE`. The failed assertion aborts this loop; this log does not independently demonstrate execution of its subsequent verification branch. In this particular mutation ordering the snapshot already contains the original complete short archive, so this is **not evidence of corrupted snapshot bytes**.
- `test/staging-bounded-stream.test.js:291`: the injected read hook appends one byte then truncates the source to its original size (`:307–308`). Final contents, size and inode are unchanged; the expected rejection is missing.
- `test/staging-bounded-stream.test.js:366`: the same append/truncate occurs at `:393–394`, then the output pathname is replaced during descriptor close. The actual first error reports the changed frozen output after close, rather than the expected earlier source drift (`:414`). Output replacement is still rejected; the log does not demonstrate accepted corrupted output or deletion of the foreign replacement.

## Why the assumptions differ from the observed filesystem

`scripts/postgres-restore.js:285–298` and `scripts/postgres-verify-backup.js:264–277` compare dev/inode/mode/link count/size/mtimeNs/ctimeNs. Restore checks after chunks and at EOF (`postgres-restore.js:364–370`); verification has the corresponding checks at `postgres-verify-backup.js:343–349`.

`scripts/staging-bounded-stream.js:83–100` records metadata, including nanosecond timestamp fields; `:385–388` rechecks descriptor and pathname after copying. The append/truncate tests depend exclusively on a timestamp advancing: their final source bytes are identical to the initial bytes. Nanosecond-valued fields do not guarantee a distinct timestamp for every write.

The other agent's actual bounded probe is preserved in `linux-same-tick-file-probe.mjs` and `linux-same-tick-file-probe.log`; the native-volume repetition is `linux-native-volume-stat-probe.log:1–2`. It performs 100 real write → bigint stat → append/truncate → bigint stat cycles. On kernel `5.15.167.4` WSL2, unchanged dev/inode/size/link count/mtimeNs/ctimeNs occurred 99–100/100 times across tmpfs, overlay and native ext4; the native-volume log records 100/100 for both its `/tmp` and `/work` locations. Therefore this is **not uniquely tmpfs**.

`linux-native-volume-first-probes.log:1–10` records the unchanged three regressions passing on the private disk (200.761496, 31.225438 and 23.537093 ms), plus the existing staging-success scenario passing; terminal 4/4, zero skips/failures. This is compatible with their longer operation sequence crossing timestamp ticks. **It does not establish that ext4 fixes the limitation**, and these four results are not a full-suite pass.

## Current rollout reachability and safeguards

The app-only path imports `runDockerCommand` and readiness from the restore module (`scripts/production-app-lifecycle.js:10–13`, default runner at `:342`); it does not invoke `restorePostgresBackup` or either `openFrozenBackup`. It replaces only the app with independently admitted immutable image IDs. These failures therefore do not demonstrate a new failure in the current app-only replacement path.

The staging caller additionally compares the copied SHA and a second frozen-file SHA with its **independently supplied expected archive SHA** before admission (`scripts/staging-deploy.sh:319–328`). For the current image transport, `admit-app-image.py:42–66` requires an explicit external archive SHA, checks the whole archive, and host mode requires a single-link root:root 0600 file under a root:root 0700 delivery directory. Its descriptor/blob checks and the separately accepted guarded build receipt bind the new image; timestamps alone are not its content authority. No new image/archive SHA is inferred from this diagnosis.

The already created production backup is separately pinned by its 227582-byte size and SHA `74d8b22e898dc11910ea44c9c1ae63b08aa86c0b1f09412da8fa1bd5364e7419`; independent disposable-copy verification is recorded in `backup-live-evidence.md`. That success does not rewrite the failed canonical verifier status.

## Remaining caveat

A generic concurrently writable, multi-chunk backup source on a same-tick filesystem can evade metadata-only mutation detection. The freeze code hashes the bytes it reads (`postgres-restore.js:347`, result at `:383`); that newly computed hash is not an independently expected content hash. This is a known pre-existing limitation, not repaired or disproved here. Keep private immutable inputs, external expected hashes where supplied, exact guards and original assertions; retain the failed full-run record. No infrastructure redesign is included in this finding.
