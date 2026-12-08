# Ticket 08 preliminary work — 2026-09-30

This worktree still contains the ticket 07 candidate on top of ticket 06. Ticket 08 is only preliminary here while ticket 07's full suite runs in the main checkout. Do not commit the combined state. The main checkout has unrelated owner edits in `public/screens/grammar.js`, `public/learning-activity-recorder.js`, `public/sync.js`, and `test/frontend-offline-contract.test.js`; integration must preserve those edits.

The ordinary learning recorder now distinguishes delivered/queued durable attempts from `queue_full`, owner conflict, lock refusal, false, and rejected writes. `reported` is set only after a durable result, with one in-flight write per evidence object. Grammar evidence carries its owner binding; the screen retains a terminal runner while its history attempt is refused, shows a separate history warning, and retries the exact attempt without resending a mastery event already represented by the server-owned record.

The adapter also reports `recorded` and `confirmed` separately for adaptive attempts: an offline adaptive `{queued:true}` is durable locally but not server-confirmed; `false` is neither.

The terminal retry test now also reloads the retained `completion_pending` snapshot after mastery was confirmed and history was refused. It verifies that restore sends one history attempt, sends zero mastery receipts, and clears the runner only after the history attempt becomes durable. The focused test passed.

Focused new VM tests passed: ordinary result matrix, rejected-write owner binding, screen full-queue retry across owner change, and confirmed-mastery/history retry. A broad 90-test worktree run had 87 pass and 3 fail in existing review tests because this isolated worktree lacks the owner's uncommitted review-runner changes present in the main checkout; these failures are not counted as ticket 08 validation. The main checkout must rerun all relevant tests after integration.

`npm run lint` and `npm run check` passed in the isolated worktree after the preliminary edits; the A09 probe still passed. This worktree has 607 JavaScript files and 166 inline handlers, whereas the main checkout has additional owner files and must be rechecked.

The owner's pre-existing `public/sync.js` working change already returns `MODULE_ATTEMPT_QUEUE_FULL` without evicting older evidence; ticket 08 will need to include only that narrow queue-limit hunk in its isolated commit so the committed behavior matches the tests. Other owner sync changes must remain unstaged. The original audit probe is outdated and must remain untouched.

A real-sync test for full queue → owner switch → queue flush → exact retry was added to the isolated worktree, with the narrow existing queue-capacity behavior copied into its `public/sync.js`. Its local invocation could not load `test/frontend-offline-contract.test.js`: the worktree's committed `public/app.js` lacks a newer word-progress function expected by the owner's uncommitted test harness. This is a worktree fixture mismatch before the new test runs; it needs verification in the main checkout after ticket 07 completes. No unrelated owner files were copied into the worktree.

The same real-sync test now includes a quota failure on the module-attempt storage key. A failed write returns `{status:'storage_unavailable',code:'MODULE_ATTEMPT_QUEUE_WRITE_FAILED'}` to guarded callers; the recorder result matrix treats it as non-durable. This case is not yet verified through the real-sync test because of the worktree fixture mismatch described above.
