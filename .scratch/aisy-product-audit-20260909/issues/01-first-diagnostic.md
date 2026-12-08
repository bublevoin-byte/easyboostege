---
status: done
type: bug
priority: high
---

# First meaningful step: initial diagnostic

Parent: ../spec.md. Reproduction: ../first-diagnostic-repro.mjs and ../diagnostic-findings.md.

## Contract
- For an active online learner with server-confirmed needsDiagnostic and no active learning session, Today's single primary action offers the existing bounded diagnostic (start/resume/restart as appropriate).
- Provide an explicit secondary “Позже” choice. Deferral is owner/generation scoped and does not fabricate a completed diagnostic or score; quick practice remains available. A visible way back to the diagnostic remains after deferral.
- Route to the real existing diagnostic runner, not a second implementation. Preserve resumability, idempotency, owner reset, current learning sessions, offline/read-only behavior and expiry.
- Returning learners with sufficient evidence retain their normal Today action. If rollout is off, do not claim the learner completed the diagnostic. Production rollout is a separate verified deployment step, not a default-on config change.
- New request supersedes the old assertion that the diagnostic is text-only. Keep one prominent main CTA; a small secondary diagnostic return/deferral control is intentional.

## Verification
Red before fix, projection/controller tests, a real-server browser scenario for first learner -> start -> reload/resume -> finish -> no repeated first-step offer. Also exercise defer/return, rollout off, offline and owner changes through existing relevant tests.
No real learner answers and no paid AI calls.

## Boundaries
Only Today projection/controller/markup and diagnostic entry wiring plus targeted tests. Coordinate public/index.html edits (Today subtree only). No CSS overhaul, no theme changes, no deployment/server mutation in this ticket.

## Implementation and evidence — 2026-09-09

- Today uses the server-confirmed initial need for its one primary diagnostic start/resume/restart action. “Позже” is stored for the current owner/generation in session storage; the provisional explanation and return action remain visible. An active learning session still wins the primary slot.
- The entry navigates to the existing Progress runner and waits for its authoritative overview/current-diagnostic load. Resuming does not post a new start. An unreadable current diagnostic fails closed with a visible explanation instead of starting another run.
- Disabled rollout is explicitly unavailable, not a completed assessment. No configuration default, subscription, diagnostic scoring, server route, paid provider, or production data changed.
- RED: projection initially returned quick practice instead of `open-diagnostic`; flag-off initially projected `complete` instead of `unavailable`; first browser attempt could not find the defer control. An additional browser failure exposed the swallowed current-read error before the readiness guard was added.
- GREEN: `node --test test/frontend-aisy-today.test.js test/adaptive-commercial-ui.test.js` — 24/24. Includes initial start/resume/restart, defer, rollout off, offline priority, current session, and existing-plan behavior.
- GREEN: `node --test --test-name-pattern="new learner starts and resumes one server-owned bounded diagnostic|diagnostic endpoints require authentication, explicit rollout" test/adaptive-diagnostic.test.js` — 2/2.
- GREEN: `node e2e/aisy-first-diagnostic.test.js` against candidate artifact `670e044359ecd279146b68728556e20906cd765b3380734eb7f96174fa6c40ab` — real isolated file-backed server, 375×812 Chromium, defer/reload/return, first answer focused inside viewport, start, one answer, reload/resume same ID with one total start POST, complete, no repeated first-step offer, logout/another owner, failed current read with no new start. Zero paid-boundary calls.
- GREEN: existing `e2e/aisy-today.test.js` on the same artifact, launched with `createReleaseServerEnvironment({})` to scrub inherited service credentials and dotenv — identity, duration seams, one primary CTA, idempotent retry, offline/error states all passed. The old text-only diagnostic assertion was explicitly replaced by the ticket's one-primary-plus-secondary contract.
- The earlier `first-diagnostic-repro.mjs` is historical baseline evidence; the permanent projection and real-server browser regressions above are the acceptance gates for this implementation.

Production enablement remains separate: deploy the verified artifact and explicitly configure the existing adaptive-learning rollout only through the approved release procedure. This local implementation does not itself make the disabled live feature available.

## Review follow-up P2 fixes

- Storage failure: the Today deferral helper now mirrors the current owner's/generation's explicit choice in memory. Throwing storage reads/writes/removals do not undo a user's defer/return action. Normal route navigation preserves that scoped choice; an authority reset clears it even when Today is not the active screen. Existing storage namespace and authority guards are unchanged.
- Existing deep attempt: Progress reads the authoritative current diagnostic whenever the feature is enabled. Initial/retention need gates creation of a new short attempt, not restoration of an existing deep attempt. Expired restart retains the authoritative depth and checks the matching deep/short capability; it cannot silently downgrade to short.
- RED: the existing-deep regression found no restored diagnostic ID; the expired-deep regression observed a start body without `depth: 'deep'`. Both passed after the entry/loading fix. These tests execute the actual Progress load/open/render functions with network and DOM boundaries, using the actual cache and profile modules.
- GREEN: `node --test test/frontend-aisy-today.test.js test/frontend-aisy-diagnostic-entry.test.js test/adaptive-commercial-ui.test.js` — 28/28 before the additional stale-removal assertion. `node --test --test-name-pattern="diagnostic deferral survives throwing storage|diagnostic return overrides" test/frontend-aisy-today.test.js` — 2/2. Scoped ESLint also passed for all changed sources/tests.
- Updated `e2e/aisy-learner-release.test.js` to verify the initial offer, choose “Позже”, then retain its existing practice, preference, offline, owner and EGE journey assertions. No functional assertions were dropped; the old zero-secondary-controls contract was replaced explicitly.
- No rebuild was performed for this follow-up. The earlier artifact/browser evidence predates these P2 fixes; root's next build and release matrix must verify the new candidate.

## Final local acceptance and commit

The subsequent frozen product84a722 includes these follow-ups. Canonical Linux
browser command22244 completed28/28 including this entry/resume/owner contract;
source/artifact were independently unchanged afterwards. Exact-snapshot lint and
check passed. See ../linux-canonical-browser-receipt.md and
../linux-final-serial-receipt.md for the separate, non-green general unit run.
The owner-directed current publication exception is recorded in
../current-release-authorization.md. This ticket's completed implementation is
committed separately; publication is a later app-only release step, not implied
by status done.
