---
status: done
type: bug
priority: high
---

# Mobile control clearance and theme

Parent: ../spec.md. Evidence: baseline-*.png, baseline.json, live authenticated Today screenshot.

## Contract
- Asya entry must not cover the primary Today/practice controls; reuse the existing inline header pattern where suitable, preserving its deep-screen behavior and focus return.
- Keep approved Paper A style and coral CTA anatomy. Fresh visits default to light Paper A (owner previously objected to system-dark first launch). Preserve explicit saved dark/system/light choices, including prepaint, storage events and reduced motion. This intentionally replaces the earlier system-default styling decision.
- Off-rollout profile controls must not navigate into a hidden goal form or request an unavailable goal endpoint; explain availability without implying a connection proves AI provider health.
- Review all mobile screens; make bounded fixes to actual clipping/overlap before cosmetic expansion.

## Verification
Tests must fail on the overlap/default/disabled-entry before changes. Real production build in a safe local browser, 320/390 phone widths, light/dark, keyboard focus. Reuse existing functional module suites; document any paid or physical-device boundary not tested.

## Writing owner-switch autofocus follow-up

- The original frozen candidate Writing failure was `#aisy-practice.on` timeout after owner B startup, at the existing keyboard Enter action. A complete unchanged rerun and 12 minimized owner-switch runs passed, so that isolated historical failure lacked sufficient trace for a conclusive attribution.
- A bounded scheduler probe reproduced the identical timeout: after owner B startup, hold the next animation-frame callbacks until Practice gains focus, then release them before keyboard activation. Trace: Practice focus → delayed `focusTodayHeading()` changes focus to `today-title` → Enter keydown/keyup land on the heading → no Practice click. Owner B/generation remained valid, navigation was visible and non-inert. Asya was not involved. This is a demonstrated latent autofocus/input-timing race, not an owner-bound data failure.
- Historical scratch reproduction: `writing-owner-repro.mjs` (isolated local fixture, release-safe server environment, mocked writing provider responses). Three scheduler-amplified runs reproduced the timeout, including the generic all-frame scheduler boundary used by the permanent regression.
- Narrow fix in `public/app.js`: delayed Today autofocus checks captured owner/generation, auth session generation, current Today route, and whether focus is still neutral (body/Today screen/heading). It no longer overwrites a selected control or an obsolete route/owner. The unrelated removal of the old profile AI-status hook is preserved.
- `e2e/aisy-writing-paper.test.js` now pins the delayed startup frame at the existing A→B keyboard-navigation seam. It keeps the same Enter navigation and all draft, recovery-envelope, private-DOM cleanup and late-response isolation assertions. No sleep or retry was added to make the test pass; the zero-delay callback selects the adverse scheduler ordering.
- Scoped ESLint and `node --test test/first-launch-ui-contract.test.js` passed (10/10). No rebuild or full Writing rerun was performed after this source change; root's next frozen build must run the Writing regression and original full suite.

## Final local acceptance and commit

The later frozen553-asset product84a722 includes the autofocus follow-up. The
canonical Linux browser matrix passed28/28, including Writing's scheduler seam,
mobile-control geometry, both themes, all six subject modules and PWA update.
Source/artifact were unchanged afterwards; exact-snapshot lint/check passed.
See ../linux-canonical-browser-receipt.md. The general unit run remains separately
non-green; ../current-release-authorization.md records the owner's instruction
to publish this verified application update without another full-run wait.
Implementation and audit are committed separately from diagnostic01. Status
done does not itself claim a live deployment or physical-phone acceptance.
