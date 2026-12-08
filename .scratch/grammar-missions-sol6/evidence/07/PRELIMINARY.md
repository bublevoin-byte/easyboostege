# Ticket 07 preliminary work — 2026-09-30

This separate worktree is detached at ticket 05 and contains ticket 06's candidate plus ticket 07's preliminary changes. Do not commit the combined state. After ticket 06 commits, reset this worktree's index/HEAD to that commit without discarding working files, restore ticket 06-only documents, and extract only ticket 07's diff.

Ticket 07 currently changes `public/screens/grammar.js` and `test/learning-activity-recorder.test.js`; new browser regression is `e2e/grammar-next-recovery.test.js`. `gAfterExplain` persists `phase=advance` after incrementing `i`; restore must convert phase to `question` without a second increment. Validation now allows a terminal advance at `i=queue.length` and requires the phase/index to match committed `done` and outcomes. Old v4/v5 snapshots use the same already-incremented semantics.

Red/green VM tests intercept the actual `save()` at `phase=advance` for both the first and last transition, verify v4/v5 compatibility, repeated restore, and rejection of inconsistent `i=2,done=1`. Focused active/frontend tests and the Grammar unit set (193 tests) passed in this clean worktree. Fresh frontend build and `e2e/grammar-next-recovery.test.js` passed. The VM harness needs the owner's untracked `public/english-text-help.js` copied temporarily to load its preexisting test import; remove the copy before a frontend build. That copy was removed after the preliminary run and must never be staged. The original audit reliability probe also uses the old numeric choice API, so adapt only a local diagnostic copy after integration, preserving the owner's original audit file and results.

2026-09-30: added a save-boundary matrix for both `advance` writes and the following `question` write. It throws after each real `save()` boundary and verifies that reload retains one committed answer and the exact next item. Both terminal `advance` writes are also interrupted and replayed through completion. Targeted VM run passed 3/3. The temporary helper copy was again removed after the test.

2026-09-30: created `probe-next.mjs` as a narrow local adaptation of the original 2026-09-27 audit probe. It uses the current option ID API, executes the real screen in a VM, interrupts the first durable `advance` save, then reloads twice. Exit 0: `A09 PASS: saved advance restores the same next unanswered item twice.` The original audit probe and its results remain untouched.

2026-09-30: `npm run lint` and `npm run check` were repeated after adding the save-boundary matrix and diagnostic probe; both exit 0 in the isolated worktree. Syntax check covered 607 JavaScript files and 166 inline handlers there; the main checkout has additional user files and must be rechecked after integration.

See the main `server/.scratch/grammar-missions-sol6/PAUSE.md` for the current task 06 checkpoint. No ticket 07 code has entered the main checkout yet.
