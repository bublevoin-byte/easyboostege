# 57 — Authenticate production Docker target status

Status: done
Blocked by: —
Spec: .scratch/staging-v4-cutover/spec.md#post-reboot-continuation--2026-09-09

## Что сделать

Production application start must accept a successfully completed Docker target
inside the owned POSIX session wrapper. The wrapper intentionally closes with
`exitCode: null, signal: SIGKILL`; its authenticated target status, followed by
independent process-tree settlement proof, determines command success. The
read-only VPS image inspection proved target exit 0 and exact child settlement,
but `postgres-restore.js` currently treats the wrapper's null status as failure.

## Границы

- Apply the existing `import-json.js` close-status contract inside the restore
  Docker runner consumed by `production-app-lifecycle.js`.
- Cancel this command's pending timeout after completion or failure, without
  changing timeout values, escalation, input/output handling or settlement.
- Keep image/container checks, host and database guards, capture limits, local
  child holds, Windows behavior and all existing tests intact.
- No server actions, commit, full-suite run, issue56/frozen fixture changes or
  changes to the established importer implementation in this ticket's subtask.

## Файлы

- `scripts/postgres-restore.js` — close-status interpretation and timer disposal.
- `test/production-app-command-status.test.js` — real runner call-site regression.

## Definition of Done

- [x] Exact failing POSIX wrapper scenario reproduced before the fix.
- [x] Authenticated target success reaches application readiness through the
  real Docker runner and existing lifecycle guards.
- [x] Target failures, invalid evidence and unsettled descendants still fail.
- [x] Timeout, capture and Windows runner behavior remain covered.
- [x] Focused tests, lint, syntax checks and independent review pass.
- [ ] Root records final verification and commit/deployment authority separately;
  no full CI or deployment success is inferred from this local fix.

## Implementation and verification — 2026-09-09

The new deterministic runner and production-start regressions both failed before
the fix with `failed with exit code null` at the first image inspection. The
separate CLI-liveness regression failed with `ETIMEDOUT` after 5 seconds even
though its synthetic Docker child had already completed successfully.

The runner now requires the exact expected POSIX wrapper close, reads its
authenticated target status, requires complete successful target fields, then
uses the existing independent settlement check. The established non-POSIX exit
interpretation is unchanged. Only this runner's pending command timer is cleared
after the race settles; all cleanup deadlines and signals are unchanged.

Pinned Node 22.23.2 focused verification passed:

- `node --test test/production-app-command-status.test.js`: 18 passed, 0 failed.
- Existing selected `production-image-build.test.js` coverage for timeout/TERM/
  KILL cleanup, retained local-child holds, stdout/stderr capture caps and stream
  error precedence: 5 passed, 0 failed.
- Existing selected `postgres-restore-recovery.test.js` coverage for canonical
  maintenance stop and nested child recovery retaining the host guard: 2 passed.
- ESLint for the changed source and new test, both `node --check` invocations,
  and `git diff --check` passed.

No debug instrumentation, old test changes, network/server actions or commit.
Independent root review and final tracking/commit decisions remain pending.
The tests exercise the actual runner and lifecycle with controlled process
events on Windows; they do not claim a new native Linux/server validation.

## Root review and live delivery

Root independently reviewed the full source/test diff and reran18 new tests,
all passing. The native VPS readonly reproduction failed before correction in
310ms; wrapper null/SIGKILL plus authenticated targetexit0 and settledtree were
independently observed. Staged corrected runner accepted the exact image and
rejected an absent image with real targetexit1 in853ms, process exited promptly.
One-time owner deployment/CI-wait exception applied, NOT a commit-gate waiver.
Only `/opt/easyboost-production/scripts/postgres-restore.js` activated at SHA
7ffb00c6b7a5a05d4d4c845a95f8c62e4a5074da3b78148dcf9613dc0b10794d;
originalSHA c448794e retained in private delivery backup. Supported app lifecycle
then completed exited/0, app+PGhealthy, host guard absent. No installed staging
helper, app image, old app/PG, data, authentication or server guards were changed.
Commit/full-CI follow-up remains pending. Related backup runner status handling
is recorded separately as not proved/fixed by this ticket.

## Commit follow-up under current product publication

This already-installed correction is now recorded in its own commit. The later
frozen product audit passed lint/check and its28 browser scenarios. The general
unit command remains non-green (separately recorded interrupted run); it is not
claimed as successful CI. The owner's current instruction to publish without
another full-run wait is in
../../aisy-product-audit-20260909/current-release-authorization.md.
No helper reinstallation is required or performed by this commit.
