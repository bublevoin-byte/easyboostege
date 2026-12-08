# 03 — Preserve backup bytes and authenticate command completion

Status: done
Blocked by: —
Spec: ../spec.md (deployment preserves data)

## Scope

Before the app-only update, take a fresh private PostgreSQL backup. The existing backup runner incorrectly treats the POSIX wrapper's expected null/SIGKILL close as the pg_dump exit code. Apply the existing, already reviewed restore runner's authenticated target-status discriminator to this runner only. Preserve binary streaming, exact container proof, DB guard, child-settlement checks and exclusive/atomic file publication. No redesign, guard deletion, data restore or server restart.

## Files

- scripts/postgres-backup.js
- test/production-image-build.test.js

## Verification

- Real runner + binary output regression: target 0 / expected wrapper close preserves bytes.
- Failed/missing/unauthenticated target results remain failures.
- Partial cleanup only after proven child settlement; DB guard behavior preserved.
- Required lint/check/full unit gate and independent review before commit.
- Actual private backup and validation on VPS are separate release actions, not implied by local tests.

## Local acceptance and existing live backup

Focused runner/publication tests and independent review passed. Native actual
backup creation succeeded; a separate full restore of that backup into an
isolated database passed with58 migration names. The earlier canonical
verification failure is retained, not relabelled; see ../backup-live-evidence.md.
The verified backup remains private on the VPS and the live database is unchanged.
The reviewed correction is committed independently, excluding issue05's separate
metadata-drift fixture changes in the shared test file. Lint/check and the
current publication instruction are recorded in ../current-release-authorization.md;
the interrupted general unit run is not declared PASS.
