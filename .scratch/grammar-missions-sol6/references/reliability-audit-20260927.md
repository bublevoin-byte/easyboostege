# Aisy grammar — reliability and progress audit, 2026-09-27

Scope: current working tree in `C:\Users\Ригер\Desktop\Repetotor\Приложение репетитор\server`. Audit only; no application files changed. Existing dirty files preserved. Root and server AGENTS, root PRODUCT, domain/tracker documents and relevant ADRs read. CONTEXT.md is absent. diagnosing-bugs used to build red-capable probes; fixes intentionally excluded by the user's request.

## Evidence boundary

- **103 existing tests pass**: 88 selected grammar/API/file-repository tests, plus 15 Grammar offline-contract tests. These are checks of implementation contracts, not teaching effectiveness or PostgreSQL readiness.
- **9 executable audit probes**: 4 PASS, 5 FAIL against explicit desired learner behavior. FAIL is intentional: the audit leaves application code unchanged. Three failures are technical/behavioral defects; two are verified semantics with a proposed product criterion (started state; retirement of corrected weaknesses).
- The screen harness runs the actual `public/screens/grammar.js`, actual grammar reducer, validation schema, recommendation service and reward calculator. DOM, storage checkpoints, network, clock and collaborators are isolated. No production, paid AI, real user accounts or PostgreSQL calls.
- Built-browser evidence belongs to the parent audit. Parent independently confirmed physical doubleclick skips feedback and first session with an error remains «Не начата» after successful synchronization.
- **Not verified here:** real device keyboard, Xiaomi Pad hardware/browser, production deployment, PostgreSQL transactions, actual paid Asya/AI responses, long-term learning outcomes.

Reproduce from the server repository:

```powershell
node ../../.scratch/grammar-audit-20260927/reliability/probe.mjs
# Expected current exit: 1. Detailed observations: probe-results.json and probe.log.
node --test test/grammar-mastery.test.js test/grammar-mastery-persistence.test.js test/grammar-mastery-api.test.js test/frontend-grammar.test.js test/frontend-grammar-paper-ui.test.js test/grammar-active-runner.test.js test/grammar-mixed-adaptive.test.js test/grammar-recommendation.test.js
# 88 passed, 0 failed; existing-tests.log
node --test --test-name-pattern='Grammar|grammar' test/frontend-offline-contract.test.js
# 15 passed, 0 failed; offline-tests.log
```

## Actual architecture and learner contract

| Layer | Actual behavior | Evidence |
|---|---|---|
| Catalog/selection | Versioned built-in catalog v3/revision3. Topic practice: 16 questions, four choice/input/correction/transform questions; one original from each authored pair. Companion reserved for error transfer. Generated supplements are separate provenance. | `public/modules/grammar.js:535`, `public/screens/grammar.js:376` |
| Mixed | 16 questions, four types, at least eight topics, max two originals/topic. Ranking includes recorded errors, overdue topics, unseen items. Topic name is hidden. | `public/modules/grammar.js:566`, `public/modules/grammar.js:595`, `public/screens/grammar.js:382` |
| Targeted | Server issues owner-bound weakness pointer and resolves an exact eight-item queue; client checks identities. Requires network. | `public/screens/grammar.js:393`, `services/grammar-recommendation.js:215`, `routes/progress.js:188` |
| Answer | Client deterministic matching; choice selection separate from check. Commit flag prevents same handler double submission. Wrong answer shows answer, flags assistance, inserts one companion; failed transfer deferred. | `public/screens/grammar.js:507`, `public/screens/grammar.js:521`, `public/screens/grammar.js:525` |
| Assistance | Rule button or dictionary before answer flags assistance. Whole topic session becomes assisted; automatically showing a wrong answer also does so. The next answer can be labeled independent while the session still cannot advance mastery. | `public/screens/grammar.js:99`, `public/screens/grammar.js:361`, `public/screens/grammar.js:488` |
| Device state | Runner queue, index, selected choice/text, phase, outcomes and IDs persist locally. Generic server progress excludes runner. Ordinary reload restores the active answer/explanation. | `public/screens/grammar.js:156`, `public/screens/grammar.js:165`, `public/screens/grammar.js:225`, `public/store.js:159`, `routes/progress.js:50` |
| Canonical mastery | Separate server event, expected revision/stage/review step, UUID and exact replay fingerprint. File storage serializes mutations; PostgreSQL has its own implementation. Both preserve canonical mastery from generic progress overwrite. | `routes/progress.js:239`, `storage/file-repository.js:718`, `storage/postgres-repository.js:477` |
| Offline | Owner/generation-bound durable queue of 20 mastery events, Web Locks and CAS conflict handling. Provisional result is shown until accepted. Replay must match exact event. Independent module-attempt queue also has limit20. | `public/sync.js:6`, `public/sync.js:419`, `public/sync.js:575`, `public/screens/grammar.js:266` |
| Mastery | Independent topic session needs all four types and at least four correct per type with ≥75% accuracy. At initial16 this effectively means 16/16. First transition is learned40%; due in1 day. Follow-ups use intervals1/3/7/16/35 days; five eligible recalls end stable100%. Early practice cannot advance due steps. | `public/modules/grammar.js:17`, `public/modules/grammar.js:309`, `public/modules/grammar.js:322`, `public/modules/grammar.js:413`, `public/modules/grammar.js:445` |
| Due review | Two randomly selected level-two items/topic. With current built-in bank these are fill-input questions. Wrong items are appended again. A topic must finish without initial error/help to advance; repeated shown answers do not repair the failed recall. | `public/screens/grammar.js:412`, `public/modules/grammar.js:791`, `public/modules/grammar.js:813`, `validation/grammar-mastery.js:166` |
| History/plan | Separate generic learning-activity completion goes to ordinary module attempts or adaptive active block; mastery is another write. Plan has two coarse grammar skills: forms and transformations. | `public/screens/grammar.js:92`, `public/screens/grammar.js:538`, `public/learning-activity-recorder.js:114`, `adaptive-learning/profile.js:43` |
| Saved history | Mastery sessions retain catalog/item IDs, verdicts, diagnostic/error codes, transfer and session assistance, but not each submitted answer text or per-item assistance. Due review retains aggregate event, not full item outcomes. General visible work-history renderer is for writing. | `public/screens/grammar.js:513`, `public/screens/grammar.js:537`, `public/screens/grammar.js:573`, `public/modules/grammar.js:112`, `public/screens/progress.js:87` |
| Rewards | 10 participation points per grammar activity/day; exam19–24 gets20. Same activity/day capped at one rewarded session. Correctness and help are not requirements. Level increases each50pts. Delayed-recall achievement is currently vocabulary-only. | `services/vocabulary-rewards.js:26`, `services/vocabulary-rewards.js:74`, `services/vocabulary-rewards.js:116` |

## Findings in learner terms

### R1 — First effort can still be labeled «Не начата» (P1 product correctness)

1. New learner opens a topic, opens «Правило» during practice, then answers all16 correctly. Another common path is one wrong answer followed by the shown explanation and companion transfer.
2. The first path records correct16/errors0/assistedAttempts1 but remains `stage=not_started`, label «Не начата», progress0. Parent built-browser path independently confirms the analogous one-error case after server synchronization.
3. The student has worked through the topic, but the map says they never started. Distinguishing help from independent mastery is correct; erasing the visible fact of participation is misleading and can make help feel punitive.
4. Mark participation as «Изучается / была помощь» without granting independent mastery. Require new independent answers to advance evidence.
5. P1 for learner-truthfulness before adding motivational mechanics. This is a verified current semantic design defect, not a persistence failure.

Probe: `Assisted perfect first practice should be marked started` → `{assisted:true, items:16, stage:'not_started', label:'Не начата', stats:{correct:16,errors:0,advancedStreak:0,assistedAttempts:1}}`. Event passes real schema.

Cause: `public/modules/grammar.js:365`, `:380`, `:413` prevent even the transition into learning for assisted sessions. `public/screens/grammar.js:99` flags the whole session after help/disclosure. Existing tests passing does not resolve this contradiction in product labels.

### R2 — Spaced review repeats the same error indefinitely (P1 learning loop)

1. Learner returns when a topic is due and repeatedly cannot type the expected form.
2. Every wrong answer appends that same item; after12 errors there are14 entries, only2 unique questions, and still2 left.
3. This is neither a bounded recovery exercise nor new-example transfer. The learner must reproduce displayed answers to finish or abandon the approach. Repeatedly failing does not lead to a smaller explanation or safe completion state.
4. Bound attempts, show a specific repair, then use a new independent example; finish with «Потренировались с помощью, самостоятельная проверка позже» if needed.
5. P1 for weak learners; not a duplicate-grading bug. Topic practice already has a bounded companion mechanism that can be reused.

Probe: `Spaced review should bound repeated failure...` → `{initial:2,done:12,queueLength:14,remaining:2,uniqueItems:2}`.

Cause: `public/modules/grammar.js:813` unconditionally `session.queue.push(item)` in review. `public/screens/grammar.js:412` starts two items/topic. At400+ entries restore validation rejects the snapshot (`public/screens/grammar.js:121`); that extreme bound is a code-only secondary consequence, not a separately reproduced ordinary user loss.

### R3 — Recovery at the saved Next checkpoint skips an unanswered item (P2 reliability)

1. Learner checks the first answer, presses Next; browser/process closes after local checkpoint save but before next rendering.
2. Persisted `{i:1,done:1,phase:'advance'}` restores as `{i:2,done:1,phase:'question'}`. The second question is skipped. Expected core.g.1.c.1, displayed core.g.1.c.3 in deterministic fixture.
3. The queue and completed counters diverge; work can later fail completion/restore validation. Normal reload after a fully rendered question or explanation passes.
4. Use one coherent transition checkpoint; advance exactly once across save+restore.
5. P2: real incorrect checkpoint semantics, narrow browser/process-interruption window. This is **fault-injection at the real save seam**, not claimed as an ordinary click-only browser reproduction.

Probe: `Reload from durable next-step checkpoint...` is red. Control changing **only phase** in the saved fixture from advance→question restores i1 (green).

Ranked hypotheses before control: double increment; counter/outcome mismatch; catalog reconstruction reordering. Control isolates the first: `public/screens/grammar.js:504` increments before saving, `:256` increments again on restore. No product fix applied.

### R4 — Filled activity queue silently loses the history/plan receipt (P2 reliability)

1. While offline, module-attempt queue reaches20 (can include other sections). Learner completes grammar while its separate mastery queue still has space.
2. Actual recorder receives `{status:'queue_full',code:'MODULE_ATTEMPT_QUEUE_FULL'}`. `gReportEvidence` nonetheless leaves `reported=true`. Repeating the reporting call does nothing: recordCalls remains1.
3. Mastery and history/plan/reward facts use independent channels. A mastery result can be saved while the receipt feeding profile/plan/rewards is absent, with no UI-specific retry for that receipt.
4. Confirm durable queue acceptance before marking evidence reported; preserve retryable receipt; communicate each unsaved component and avoid claiming agreement before it exists.
5. P2, particularly long offline usage. Confirmed at actual screen→recorder boundary by injecting **the real sync queue-full response contract**. End-to-end filling20 records through the browser was not run here.

Probe: `Module-history queue refusal...` → `{returnedStatus:'MODULE_ATTEMPT_QUEUE_FULL',reported:true,recordCalls:1}`.

Cause: `public/screens/grammar.js:93` marks reported before await and only resets for promise rejection. Actual recorder `public/learning-activity-recorder.js:145` wraps the resolved failure; `public/sync.js:271` and `:559` explicitly return it without throwing. `gFinishLearn` `public/screens/grammar.js:538` submits mastery independently.

### R5 — Old errors remain the recommendation focus after successful work (P2 methodological risk, policy decision)

1. Learner makes one agreement mistake in topic1, passes its companion, then completes three independent perfect topic sessions.
2. Actual reducer has64 correct total, learned stage; recommendation remains agreement/`recent_weakness`, `observedErrorCount=1` from the original session.
3. The algorithm accumulates only wrong outcomes when selecting a weakness. Successful work does not explicitly retire an old error. This can feel repetitive and makes «актуальная слабость» stronger language than the available evidence supports.
4. Define what counts as repair (new item, no help, and later recall), mark uncertainty, and reduce/reopen weakness accordingly. Do not erase it merely because an answer was shown.
5. P2. **Current semantics reproduced; the desired retirement threshold is a proposal, not an already approved requirement.** Three immediate perfect sessions are not proof of long-term retention.

Probe: `A corrected weakness...`; `services/grammar-recommendation.js:127` only scans incorrect outcomes; `:157` ranks them. Mixed-selection weakness weighting similarly accumulates errors in `public/modules/grammar.js:566`. History is bounded64 entries, so eventual eviction is possible; do not say the weakness lasts forever.

### R6 — Physical doubleclick skips feedback (P2 UX; parent built-browser reproduction)

Parent fresh built UI: choose wrong answer, physically doubleclick `#g_primary_action`. Before i0/done0; after i1/done1/outcomes1/phase question; feedbackVisible0. Evidence `browser-details.json` entry `physical-double-click`, screenshot16 in parent audit outputs.

No duplicate result: same-handler double-submit probe proves done1/outcomes1. The second physical click reaches a replacement dock button whose action is now Next. Student loses the explanation immediately after error. Guard the transition or debounce physical action reuse. Sources `public/screens/grammar.js:67`, `:500`, `:504`, `:525`.

## Important limitations of current progress evidence (not newly reproduced bugs)

- 100% «Устойчиво» is a discrete policy status, not a measured probability of mastery. After the broad initial16 items, the dedicated review path advances on only two level-two inputs/topic per due step; correction/transform transfer is not demanded there. Mixed/targeted recall can also advance steps. New-item exposure and per-answer assistance need an explicit evidence model before stronger claims.
- Reading theory before pressing Start is not tracked as session help; reading it through «Правило» during the session is. This may be an intentional teaching boundary, but it must be explained and measured consistently.
- The saved historical event cannot reconstruct a learner's exact prior text correction. Current in-session explanation can show the text, but after moving on `draftAnswer` is cleared and itemOutcomes has only IDs/verdicts. A useful grammar work history requires more than aggregate counters.
- Recommendation/stage and broad adaptive profile have different evidence contracts. Do not expect percentages to match numerically. Help/provenance should remain visible in both.
- Automatic generated topic supplements are requested on `gStart` through `gGen` and kept in `S.gramAi`. Active topic queues select the built-in catalog; review uses effective bank including generated supplements. Generated source is explicitly assisted and cannot establish independent mastery. Paid generation quality/cost was not exercised.

## Existing strengths to preserve

- Selection before checking, exact owner-scoped replay, server clock/revision authority, CAS conflicts, offline provisional state, multi-topic atomic events and separated generated provenance.
- Topic-practice companion transfer does not simply repeat the original answer; one companion attempt is bounded and unresolved precise weakness is deferred.
- Help and automatic answer disclosure block unsupported mastery upgrades. Fix participation labels without dropping this protection.
- Daily reward cap already prevents unlimited same-activity farming. Probe with10 zero-score assisted completions awards10pts and one rewarded session. These points reward participation; do not redesign them into mastery claims. Existing vocabulary delayed-recall logic can inform a separate grammar achievement only after suitable grammar evidence exists.

## Minimum acceptance criteria for the preferred next slice

1. Same physical doubleclick causes one deliberate learning transition; wrong-answer explanation remains available and the next answer is not committed.
2. Restart at every persisted phase restores the same next unanswered item, original answer and session ID; no skip/duplicate; final evidence count equals actual answered items.
3. Fill each outbox independently, cut network before/after server accept, replay twice: one completion, truthful queued/error state, eventual profile/plan/mastery agreement or explicit unsaved receipt.
4. A first assisted or failed approach displays started/learning without independent mastery. Help is distinguished from a first independent mistake and later transfer.
5. Each repeated-error path is bounded and offers a useful repair plus exit; copying a shown answer cannot promote mastery.
6. New-item independent success and delayed recall are stored separately from participation; status copy states what evidence actually exists.
7. Actual accepted/incorrect alternative text, explanation and assistance remain inspectable in history for the audited task, not only a score.

No application changes, deployment or paid checks were performed.
