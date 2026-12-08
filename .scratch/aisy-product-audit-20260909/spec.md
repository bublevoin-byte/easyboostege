# Aisy — first-pupil functional and mobile UI audit

## Problem Statement
The owner can now log into aisy.space, but did not see the previously designed initial
level diagnostic. They also need evidence that all implemented modules are reachable,
buttons perform their promised actions, and the mobile UI matches approved Paper A.

## Solution
Audit the currently published application and its effective settings, compare against
existing product specs, reproduce gaps, fix confirmed defects, verify a release candidate,
then deploy to the already authorized aisy.space application while preserving its database.

## User Stories
1. As a new active learner, I am offered initial level tasks after login rather than an unexplained generic home.
2. As a learner, I can start, resume, finish and inspect the diagnostic without losing answers.
3. As a returning learner, completed diagnostics are not forced again.
4. As a learner, I can reach all implemented subject modules from the published navigation.
5. As a learner, disabled or subscription/provider-limited features explain their limitations honestly.
6. As a learner, buttons navigate or mutate the intended state and provide loading/error/disabled feedback.
7. As a learner, mobile layouts preserve readable content, usable touch targets and safe-area clearance.
8. As a learner, Paper A and its approved CTA anatomy remain consistent across deep screens.
9. As a learner, light/dark choice and reduced motion work without unreadable or clipped UI.
10. As the owner, I receive a per-module and per-scenario evidence matrix with untested boundaries named.
11. As the owner, deploying fixes preserves VK login, my granted access, all progress and other hosted sites.

## Implementation Decisions
- Existing mobile PWA, native ES modules and Vite remain; no framework or infrastructure redesign.
- Full autonomous audit/repair under existing product decisions; no new product interview.
- Existing specs and ADRs supply requirements. The latest owner's request adds a first-login diagnostic entry requirement.
- Preserve approved Paper A, phone canvas and bottom navigation. Treat aesthetic judgement separately from functional defects.
- Separate live feature flags from code/module availability. Do not enable paid Voice/Pronunciation or automatic subscriptions.
- Never modify the owner's learning answers/progress for test coverage. Use isolated synthetic local learner data.
- Owner explicitly authorizes deployment of corrected application to aisy.space in this request.
- No unreviewed blanket disabling of guards, no database reset, no automatic retry of historical deployment repairs.

## Testing Decisions
- Reuse real server + production frontend build + existing Playwright user-facing seams.
- Record source identity and live boolean flags before repair; screenshots at phone widths in both themes.
- New regressions precede fixes. Use bounded relevant suites while editing, full required suite once candidate freezes.
- Provider-auth was confirmed manually by owner; do not automate restricted VK cabinet/auth.
- Synthetic local test sessions are not evidence of a live VK login or real paid AI quality.

## Out of Scope
New billing provider, premium grants, paid AI quality run, React migration, redesign of deployment tooling,
other hosted domains, harvesting credentials or bypassing browser safety policies.

## Further Notes
The app is already deployed. This task is product acceptance and targeted repair, not another initial deployment.
Current live source cdf01bdf275a31f078ff83e962f339f25f0f2fae. Relevant current product source diff is empty.
