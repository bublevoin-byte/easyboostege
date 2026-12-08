# 55 — Continue the exact interrupted cutover after a verified VPS reboot

Status: in-progress
Label: ready-for-agent
Blocked by: None for local implementation; live use remains gated by full verification
Spec: ../spec.md#post-reboot-continuation--2026-09-09

## What to build

A separately verified post-reboot delivery path that completes the original
metadata transition despite loss of volatile controls, while retaining all
persistent journal/guard, archive, runtime and supervision guarantees. The old
same-boot R2 remains unchanged and refuses this state as before.

## Scope

Local diagnosis, one bounded tracer-bullet implementation and actual-entry tests.
Prefer a separately versioned delivery boundary using the existing accepted
runtime; if a production module change is necessary, report the precise seam to
root before expanding files. No live commands, new authority JSON, uploads or
server writes by the implementation agent. No generic cleanup or root re-pin.
Frozen issue54 R2 artifacts must not be rewritten. One fresh-context agent owns
this ticket; root owns spec/checkpoint, reviewers stay independent.

## Acceptance

- [x] Real delivery seam RED recorded against missing original roots after a
      simulated changed-boot boundary; distinguish it from an actual OS reboot.
- [x] Explicit boot-transition evidence admits only matching persistent state
      and original command; old default/same-boot refusal behavior unchanged.
- [x] Real installed maintenance, supervised historical metadata entry and typed
      adoption/finalization complete final pair/marker with unchanged fixture runtime.
- [x] Same-boot, changed/foreign/live/ambiguous state and wrong input/path refuse.
- [x] Durable preparation and interruption cases either resume by exact evidence
      or stop safely without blind retry; no fabricated identity continuity.
- [x] Independent Standards and Spec reviews resolved.
- [ ] Required lint/check/full tests and CI verified before server use.
- [ ] Source frozen and one scoped commit after gates, if tracked source changes.
- [ ] Delivery and live postchecks are separate, not claimed from local success.

## Evidence

Fresh-context agent cutover55_postreboot implements this single ticket locally.
Final clean H27pCs actual-entry run18912 exit0 includes genuine live/dead mixed
typed-owner refusals and prepared-process SIGKILL/retry. Standards0/Spec0.
Runtime c6f3288f / generator b43994b4 remain frozen; old R2 source unchanged.
31-file source closure matches the staged Git blobs exactly. Mandatory local
gate20640 terminal exit0: lint/check0,3221pass/182skip/0fail, unchanged frozen
sources. See ../artifacts/issue55-local-gate-success-20260909.json. Isolated CI
job prepared; scoped commit/publication next. No new CI success or live execution
is claimed. Separate OS-tool data
amendment/provenance and held OS1 artifact review completed, without runtime edits.

Current live read-only preflight failed at `AssertionError: dev: /tmp`, exit1,
2026-09-09 06:39UTC. New boot65c2b81b-001b-4ce1-9333-1d0564e0ad21; prior typed
owner bootf6405bb9-5af0-48c8-b802-a9328c9d1bd8. No repair was launched.
See ../artifacts/aisy-vps-postpayment-20260909.md for preserved persistent state.
