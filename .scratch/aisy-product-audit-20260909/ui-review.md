# Mobile UI review — 2026-09-09

Source: live authenticated aisy.space Today/Practice; local production build with synthetic learner, 23 baseline images (11 screens in two themes plus fresh dark-OS Today). Baseline Reading/Listening shots caught entry animation: independent settled probe confirms opacity 1; these faded frames are NOT a persistent contrast defect.

## Confirmed functional/presentation defects

| Priority | Observed issue | Repair / verification |
|---|---|---|
| P1 | No initial diagnostic offered: rollout off, text-only Today card even with flag on | Ticket01: initial diagnostic becomes the single main action; explicit postpone/return; real start/resume/complete/owner-isolation browser proof. Rollout still requires deployment. |
| P1 | Floating Asya overlaps Today CTA, and secondary skill controls while scrolling | Ticket02: reuse inline top-level header placement; deep screens reserve a separate back-bar slot. New geometry test across 11 screens, 320/390px, light/dark. |
| P2 | First visit follows dark OS although owner wants approved light Paper A | Fresh/default light in prepaint and controller; preserve explicitly chosen dark/system. Unit regression exercises absent/invalid/blocked storage and cross-tab changes. |
| P2 | Profile goal button opens a screen whose editor is hidden, and triggers /goal 404 when rollout off | Disable with “План пока не включён”, don't fetch inactive endpoint. Flag-on existing editor preserved. |
| P2 | Profile “AI essay check” indicator only measures server connection; legacy hook overwrites clearer status | Single profile renderer, truthful “Доступность проверим при отправке”; new final-render browser assertion. No invented provider health. |

## Design assessment (judgement, not broken functionality)

- Identity is recognizably Paper A: warm background, plum type, tactile cards, coral primary action with cream arrow, five-item bottom navigation. No reason to replace the design system or build another prototype.
- Hubs are too verbose for a phone. EGE introductory disclaimers push the first action below the fold; Practice repeats availability/outcome copy in the recommendation and each row. Keep essential limitations but shorten repeated explanations in a later content pass.
- Today reserves a large blank area for a hidden offline banner and uses an inner scroll area inside an already scrolling screen. This makes the route harder to scan. A future composition pass should test one scrolling plane while preserving recovery layout and visible CTA.
- Progress/Profile lead with several explanatory blocks before a useful next action. Empty-state copy should become shorter as first diagnostic supplies real evidence; do not fill space with fictional scores.
- Some deep headers are oversized relative to their working area (Writing topic/editing, Grammar hub). They are readable but reduce room for the exercise; revise with actual task interactions, not by reducing all text below the accessibility floor.
- The programmatically focused Today/main region can acquire a conspicuous rectangular focus outline. Keep keyboard focus visibility; distinguish navigational focus from control focus in a later polish pass.
- The six modules share tokens and primary CTA anatomy, but card borders, vertical rhythm and amount of microcopy are not yet equally restrained. This is refinement work, not proof that modules were omitted.
- Profile's “Личные данные, привычки, доступ и приватность — в одной спокойной иерархии” describes the designer's composition, not a learner benefit. Progress's introductory “Сначала — изменение результата, слабое место и один понятный следующий шаг” similarly repeats the interface plan. Prefer concrete learner language (e.g. “Ваши настройки и доступ”, “Что уже получается и что повторить”) in the next copy pass; no need to redesign the underlying modules.

## Limits

Automated Chromium phone viewports are not a physical iPhone/Android acceptance. Real microphone permission/record/playback, installed PWA update on the owner's phone and paid AI assessment quality are separate checks. Owner's live answers/progress were not used or changed. No claim that every possible state of every button was exhaustively checked; the separate button matrix records executed journeys.
