# 45 — Diagnose legacy deadline namespace mismatch during recovery adoption

Status: in-progress
Label: ready-for-agent

## Scope

Owner recovery continuation with accepted helper394b1280 and old e085 transaction failed
in `staging deadline recovery namespace changed during baton adoption`. Diagnose and
repair only the demonstrated compatibility failure without weakening identity/content
validation. Server recovery/install/cutover/deploy remain owner-only. No blind retry or
manual removal of control records. Live app and PostgreSQL are healthy; readiness200/200.

## Evidence

- Original raw server log: `/tmp/easyboost-recover-394b1280.V2eprG.log`, read-only local
  copy `../artifacts/recovery-bridge-394b1280-V2eprG.log` SHA
  `c4ced991603aa69295681f7ed12a58ad4d93b3441fcb3eced6e2a83eb16d8715`.
- Exact newest authority: `../artifacts/recovery-authority-e085-V2eprG.json`. Not yet
  uploaded for execution. Prior55BIqA authority is superseded; do not execute old blocks.
- Deadline original claim and new `.recovery-baton.8f0b…claim` are hardlinks of inode1000973,
  root600,311bytes. Stored scope fingerprint90fadc…7a9/state disposed. Semantic files
  remain control.json, ack-0/ack-1/request-1 plus ready markers; original timestamps.
- Agent did not execute recovery or mutate live control records. Separate SSH error
  in owner paste was caused by PowerShell SSH syntax used inside already-open Linux SSH.

## Acceptance

- Fast unattended local reproducer catches exact namespace-adoption failure.
- Minimise and establish cause before changing behavior.
- Test verified legacy evidence and reject actual changed content/identity; do not rebase
  live authority fingerprints or weaken checks to make the old namespace pass.
- Independent review; required lint/check/full tests before any behavior-change commit.
- Current green CI145 remains historical accepted source, not proof of a later fix.

## Comments

2026-09-08: diagnosis started; one bounded agent builds local reproducer while main
preserves raw server evidence and validates live health read-only. No rerun of broad CI.

### Cause established and bounded fix prepared

The semantic directory fingerprint included physical `st_size`. On this server's tmpfs,
claim/baton hardlink entries change directory size while their names are excluded from
the protected semantic records. Old e085 and current394b serializers agree; the defect
is filesystem accounting, not serialization drift or altered semantic data.

- Read-only actual server signature replay: original size180 yields EXACT stored
  fingerprint90fadc…7a9; observed size220 (two recovery names) and size200 do not.
  Complete identity+byte hashes were retained in this proof; no live fingerprint was
  overwritten. Evidence: `../artifacts/deadline-V2eprG-readonly-fingerprint-proof.json`.
- Primary accounting definition: [Linux shmem.c](https://raw.githubusercontent.com/torvalds/linux/master/mm/shmem.c),
  BOGO_DIRENT_SIZE20, empty directory40, shmem_link adds20.
- Fast loop: pinned Node22.23.2 + `../debug/deadline-adoption-tmpfs.mjs tmpfs`, actual
  read-only-fetched e085 producer and current consumer, real local files/hardlinks with
  modeled filesystem stats. RED exact namespace-adoption error twice; fixed-size
  control PASS; after bounded fix and filesystem-type probe supplied, original loop PASS.
- Implementation only adjusts semantic directory.size for confirmed TMPFS_MAGIC and
  a complete authenticated ignored recovery chain; raw total size must match40+20*N.
  All other identity/byte/link checks and raw before/after consistency stay unchanged.
- Six new tests PASS; broader focused8/8 PASS; independent reviewer found no blocking
  issue. Includes unchanged legacy scope/claim proof, fresh disposal, content mutation,
  filesystem type/accounting refusal, unaccounted hardlink, and retained payload replay.
- Added separate real Linux `/dev/shm` transaction regression (Windows skip is explicit).

### Verification result — local full gate not accepted

Full pinned Windows lint/check/unit gate launched as session31005, runner PID1420.
Logs: `../artifacts/windows-{lint,check,unit}-issue45-tmpfs.log`. Lint/check PASS; unit
finished exit1 after3419007ms:3360total,3197pass,1fail,162skip,0cancelled. Frozen source
hashes unchanged. Only failure is unrelated `voice-tutor-writing-speaking.test.js:1073`,
the pronunciation expiry assertion at a fixed2026-10-08 date: Missing expected rejection.
Short isolated diagnosis is in progress; this failed gate must not be called green or
used to publish the behavior change. All staging tests passed. Original log preserved.
Local Docker image pull48986 completed. Real Linux tmpfs transaction test PASS,1/1,
no skip, Node22.23.2,187ms. Output `../artifacts/linux-tmpfs-issue45-python-runtime.log`.
Runtime `easyboost-local-tmpfs-issue45:node22` image
`sha256:5d1be94513eb471f7a717bab0e06358e253b59cdc3fddbb0d543d2137c9899e9`, pinned official
Node base83f487e0…a7e5 + Debian python3 needed by existing renameat2 bridge. Initial
slim/minimal-python runtime lacked ctypes and failed before session publication; that
environment failure was retained in linux-tmpfs-issue45.log, not passed off as a fix
failure/success. Final run had network disabled, workspace read-only and dropped caps.
No live-server tests or writes. Independent new-Linux-test review: no blockers; this
source-supervisor/real-FS integration is not a substitute for installed launcher/flock CI.
Entire deadline module subsequently ran in the same isolated local Linux runtime with
all temp fixtures on actual tmpfs:60/60 PASS,0fail/0skip,15.902s; both frozen source hashes
unchanged. Receipt `../artifacts/issue45-linux-deadline-module-20260908.json`.
No commit/push/CI/new helper packaging or installation yet; accepted CI145 remains
for original152e733 only. Owner action is NOT requested while these checks are pending.

### Repeat full gate after separate test-only calendar repair

Issue46 independently proved a deterministic date-dependent test defect, not a
production expiry defect. Only that test changed; focused module19/19 PASS, independent
review clean. Issue45 source remains byte-identical. Combined frozen gate session26264,
runner37236, labelissue45-46 completed PASS at2026-09-08T10:35Z: lint8283ms,
check22579ms, unit3377148ms,3360total/3198pass/0fail/162skip/0cancelled. All frozen
hashes unchanged. First-gate failure preserved; new full result replaces it for local
acceptance only. New GitHub CI acceptance and owner server actions still pending.
Helper-only packaging utility is prepared locally under debug but has not been run;
it requires new fully successful CI evidence on the exact published commit.
