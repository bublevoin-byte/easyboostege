# 54 — Repair recovery and resumption of interrupted typed cutover host guard

Status: in-progress
Label: ready-for-agent
Blocked by: — (owner authorized bounded local repair; live handoff remains HOLD)
Spec: ../spec.md#interrupted-owner-cutover-postcheck--2026-09-08

## Scope

Owner d7 preparation installed the accepted helper and published backed-up env,
then SSH closed during metadata cutover. Read-only postcheck: unchanged healthy
app/PG, bridge Compose, legacy marker, empty final release store, matching durable
journal and dead typed cutover owner. Target proof reports SIGPIPE; root cause of
the SSH connection loss remains unknown. This is not an observed live recovery
failure: no recovery has been attempted.

Investigate the installed-maintenance branch of actual recoverStagingTransaction:
it invokes the generic readBoundHostGuard for an existing shared host lock, but the
observed directory has typed cutover owner.json, not generic owner/association.
Before any handoff, prove this possible blocker in an isolated actual-branch loop.

## Authorized implementation after diagnosis — 2026-09-09

Owner said «делай». Implement the reviewed issue54 repair in the spec subsection:
positive read-only typed guard validation, exact same-installed-root historical
command binding, real recovery completion, and subsequent supervised typed
adoption. The run-side generic parser has the same mismatch as recovery; repair
both call sites as one defect. Agent cutover54_dispatch owns production changes
and regressions; root owns plan/checkpoints and delivery assessment. Independent
delivery review is read-only.

Files: scripts/staging-cutover-host-lock.js, scripts/staging-transaction-supervisor.js,
test/staging-cutover-host-lock.test.js, new typed recovery integration tests and
strictly necessary existing fixture dependency lists. No installer weakening,
immutable generation replacement, remote action, cleanup or app behavior change.

- [x] Real installed-maintenance recovery regression observed RED, then GREEN.
- [x] Subsequent supervised historical command reaches real typed adoption; separate real accepted metadata-entry contour also finalizes the local bridge pair/marker.
- [x] Live/foreign/mixed/ambiguous owner, journal and command cases still refuse.
- [x] Typed journal/guard bytes and identities remain intact through recovery.
- [ ] Run-only delivery path is validated; ordinary installer stays fail-closed.
- [x] Independent Standards and Spec review (first P1 reproduced/fixed; final0/0).
- [x] Mandatory lint, check and full npm test (3221 pass, 182 skip, 0 fail); frozen source unchanged.
- [ ] One scoped commit after gates.
- [ ] New full CI before any owner repair handoff.

### Independent review correction — 2026-09-09

Standards review found no scoped breach. Spec review found P1 before publication:
after failure125, changing only the canonical archive pathname allowed run0 and
typed adoption while original session/deadline controls remained. The first
108 affected-test successes do not cover this case and are historical only.
Source agent reproduced RED and changed default typed-run admission to refusal.
The verified run-only capsule must provide actual pinned-continuation validation
through the existing trusted maintenance adapter; no ordinary CLI boolean bypass.
Profile pins original command and root allocation identities from approved owner
evidence, enabling retry after recovery-before-launch without an ephemeral-only
proof dead end. See amended spec for exact constraints. Real adapter probe10/10
and explicit no-ignore lint passed; full real adapter recovery/retry regressions,
renewed Spec review subsequently passed: affected Linux115/115, adapter10/10,
Standards0/Spec0. Full Windows gate subsequently passed (unit4254.511s, 0fail).
Real immutable metadata-entry contour also passed; actual installer API/private
Node/fd8/old shell entry were used, external Docker/curl remained synthetic and
SIGKILL was injected rather than reproducing live SSH/SIGPIPE. Final owner
bootstrap/complete capsule acceptance and new CI remain pending.
No live action. Evidence ../artifacts/issue54-local-repair-review-20260909.md.

## Historical diagnostic boundary (completed; superseded by authorized scope above)

- Agent owns only ../debug/issue54-*; root owns tracker and checkpoint.
- Actual recovery function/guard parser unchanged; explicitly synthetic external
  session/deadline/maintenance proofs. Compare typed guard with absent guard, then
  plain with explicit recovery authority. Record exact command/output and limits.
- No production repair, commit, push, live values, server operation, lock removal,
  recovery, restart or deployment. Report minimal cause/scope before implementation.

## Acceptance

- [x] Successful helper/env work distinguished from partial cutover; backup retained.
- [x] Read-only live state and bound dead owner captured without printing secrets.
- [x] Tight actual-branch RED and one-variable controls documented.
- [x] Cause and bounded repair scope established; no speculative owner command.

Diagnosis completed19:50UTC: actual generic parser dispatch refuses typed owner.json
with ENOENT staging-transaction.json; valid empty session association is not the
cause, exact explicit authority does not fix dispatch. RED exit1/0.568s; compare
exit0/0.609s asserts typed remains failed and absent-host control completes. Actual
upstream settlement is injected, not proved. Evidence ../debug/issue54-recovery-dispatch-evidence.md.
No implementation/commit/live recovery complete claim. Next work is a reviewed
protocol-aware repair and proper regressions, not another blind server command.

Evidence: ../artifacts/owner-d7-interrupted-cutover-20260908.json.
CI149 stays successful but does not establish this interruption contour works.
