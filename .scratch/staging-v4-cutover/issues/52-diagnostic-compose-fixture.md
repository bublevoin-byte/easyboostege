# 52 — Align bounded diagnostic fixture with the accepted Compose source

Status: in-progress
Label: ready-for-agent
Blocked by: scoped diagnostic publication and its full CI; CI148 failed separately in browser layout measurement
Spec: .scratch/staging-v4-cutover/spec.md#CI-repair

## Scope

Diagnostic19 on e3d4ac64f2474622e42197364c8f5aba87f3ef51 fails its bounded-command
matrix only at the Compose component. The fixture still writes the old literal
`synthetic fixture`, now correctly rejected by issue50's exact-source guard.
Copy the actual checked-out pinned Compose template into this private synthetic
fixture. Do not weaken the source guard or change application/helper behavior,
timers, assertions, cleanup, synthetic credentials, workflow or owner operations.

## Files

- `.scratch/staging-v4-cutover/diagnostics/native-bounded-timing.mjs`: one fixture input.
- This ticket and the bounded evidence receipt only.

## Evidence / acceptance

- [x] Authenticated GitHub job102132894745/run34247426926 shows component compose
  status1 and matrix4pass/1fail; later diagnostic steps skipped, not passed.
- [x] Isolated Linux22.23.2 exact first-step RED:4pass/1fail,7538.5ms,
  only Compose component fails. First local noexec tmpfs setup failure excluded.
- [x] Single-variable in-memory counterfactual with real Compose bytes succeeds.
- [x] One-line fix; existing matrix assertion is unchanged and already catches this bug.
- [x] Exact Linux workflow first step GREEN:5pass/0fail/0skip,7496.266852ms,
  followed by standalone exit0,6operations/12components/20rows,fixture_removed1.
- [x] Independent read-only review:0 findings; root reviewed the full one-line diff.
- [x] Pinned Node22 lint/check exit0;584JavaScript files and165handlers/106names.
- [x] Production helper/application bytes and timing bounds unchanged.
- [ ] One scoped diagnostic commit, normal push, exact full CI result recorded.

The AGENTS diagnostic-only local-gate exception applies to this fixture-only delta.
The completed full local gate for production50/51 remains separate evidence for
e3d4ac6, not an invented full local rerun of this diagnostic candidate. Do not
represent failed CI148 as accepted. Root owns a scoped diagnostic publication
followed by a new full CI. No server activity is authorized by this ticket.

Diagnostic19's separate reduced recovery also remains failed at its unchanged
historical120s observation bound; it later verifies restored current state at187802ms.
That observation does not waive the canonical integrated test or alter its timing.
Full selected GitHub evidence: `../artifacts/diagnostic19-ui-evidence.json`.
