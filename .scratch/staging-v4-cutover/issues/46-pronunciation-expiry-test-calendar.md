# 46 — Make pronunciation expiry regression independent of calendar date

Status: in-progress
Label: ready-for-agent
Blocked by: —
Spec: .scratch/staging-v4-cutover/spec.md

## Scope

Repair only the demonstrated fixed-calendar test failure blocking the issue45 full
gate. `voice-tutor-writing-speaking.test.js:1073` expects an expired pronunciation
pointer at2026-10-08T08:00:00Z, but the repository seeds `evaluated_at` from actual
Date.now(). From2026-09-08T08:00Z that probe is earlier than the30day expiration.
Production expiry logic and storage behavior are correct and must not change.

## Evidence and acceptance

- Full issue45 gate:3360total,3197pass,1fail,162skip; only this assertion failed.
- Pinned Node22.23.2 exact isolated test:10/10 Missing expected rejection failures.
- Read-only in-memory replacement with stored evaluated_at+30days: exact test PASS.
- Read the stored attempt; derive the deadline using the exported existing TTL.
- Assert the original content remains available1ms before expiry and is rejected
  exactly at expiry. Keep ownership, privacy, stale/incomplete assertions unchanged.
- No production code, new protocol, server change, weakening or removal of tests.
- Focused module PASS; independent review; full lint/check/unit before commit.
- One scoped test-only commit, separate from issue45 deployment behavior fix.

## Files

- `test/voice-tutor-writing-speaking.test.js`

## Progress

2026-09-08 cause proven by a separate read-only diagnostic agent. Bounded test repair
starts; no new general diagnosis or deployment work is authorized by this ticket.

Scoped test-only repair prepared: existing TTL imported, saved attempt evaluated_at
read from repository, full capsule equality asserted1ms before deadline and unchanged
expiry error asserted exactly at deadline. Pinned exacttest RED1/1 then GREEN1/1;
entire module19/19 PASS,0fail/0skip,1949ms. Independent read-only review: no blockers.
Production source unchanged. File frozen SHA256
`d3a59d95e44089987016f3c5d6cf22417ddd097d734484ea50674bee050db20f`.
New mandatory combined issue45-46 lint/check/unit gate is session26264, runner37236.
The gate finished PASS: lint8283ms, check22579ms, unit3377148ms,
3360total/3198pass/0fail/162skip/0cancelled. Frozen sources unchanged; exact test3167 PASS.
Ready for scoped test-only publication; new CI and server operations remain pending.
