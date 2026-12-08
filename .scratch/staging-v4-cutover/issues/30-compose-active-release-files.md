# 30 — Compose the measured active-release file checks

Status: in-progress
Blocked by: 29 — measured snapshot prefix, completed local dd1e5f9.
Spec: .scratch/staging-v4-cutover/spec.md#compose-the-measured-active-release-file-checks

## What to build

Perform the four adjacent active-release file checks with one supervised command, preserving
all real proofs, order and shell failure behavior. Demonstrate the resulting cost on the same
installed snapshot seam; this alone does not promise the native 120-second failure resolved.

## Boundaries

- Baseline dd1e5f9b74af734c936d4a509e8779e52ba84947; production remains 4e3b02c.
- Exact full requirements are in the final spec section; read it completely before editing.
- Keep two preceding authority-setting checks unchanged; compose only marker/pair/hash/tree.
- Existing 60-second aggregate supervision and shell tail mapping to 1; no new success bypass.
- Use existing actual primitives and fresh reads. No general command interface or hash cache.
- Default tests/workflows/timeouts/attempts and unrelated production consumers are unchanged.
- Only the existing fixed diagnostic may gain exact old/new source-shape recognition and
  corresponding finite coverage; no old rejection weakened or old test removed.
- Root owns shared spec, PROGRESS, checkpoint, fresh independent reviews, full gate and commit.
- Worker does not commit/push, package, access VPS/browser, download or run actual local flock.

## Files and ownership

- scripts/staging-runtime-authority.js — fixed real module/CLI operation.
- scripts/staging-release-common.sh — one four-check tail call at the existing snapshot seam.
- test/staging-active-release-files.test.js — new real-file/CLI/shell regression tests.
- test/staging-release-pair.test.js — only migrate its existing five-call source enumeration
  to four legacy pair calls plus one real composed call, retaining every outcome assertion;
  see the final spec compatibility clarification. No other default-test edits.
- .scratch/staging-v4-cutover/debug/ci138-snapshot-timing.mjs — exact new shape support only.
- .scratch/staging-v4-cutover/debug/ci138-snapshot-timing.test.mjs — preserve old contracts and
  extend exact new-shape assertions; record why any source-string expectation evolves.
- This issue — RED/GREEN evidence, actual results, frozen hashes and limitations.

## Definition of Done

- [x] Real-file/CLI and shell behavior proved RED then GREEN at the pre-agreed seams.
- [x] All original proofs, order, authority flags and nonzero outcomes preserved locally.
- [x] No old test removed or weakened; exact five-caller mapping migration retains all counts,
      statuses and no-continuation assertions. No other default-test/workflow/timeout changes.
- [x] Exact old/new diagnostic shapes and every inner outcome remain independently checked.
- [x] Focused pinned Windows/cached Linux checks and installed before/after measurements recorded.
- [x] Frozen source reviewed by root and fresh independent Spec/Standards reviewers.
- [ ] Root full gate, local commit and native acceptance recorded honestly; no deploy claim.

## Environment and prior evidence

Pinned Windows Node: C:\Users\4FE4~1\AppData\Local\Temp\node-v22.23.2-win-x64\node.exe.
Git Bash: C:\Program Files\Git\bin\bash.exe. Prepend pinned Node directory to PATH locally.
Cached Docker desktop-linux image 44f22c911346 (no pull/network), runtime Node22.23.1 under
C:\Users\4FE4~1\AppData\Local\Temp\easyboost-ci124-linux-runtime-08f4c66031ef4de6ab02c402b93fd3d6.
Use uid1000, read-only workspace/runtime mounts, private512MiB exec tmpfs. Exact command and
source provenance are in issue29. Do not run actual flock in that incompatible PID namespace.

Before: corrected full snapshot 9736.30 / 9160.98 / 8369.15ms; file-prefix
2056.47 / 2266.80 / 2368.81ms, 27 / 6 exact successful completions. Earlier independent control
is retained in issue29. Diagnostic bfc6cf85 / 69769e4b; common
17bc4b780913d632bff2b814c514ad4c82d70d95a3d282592c4edfb62aefaaa3; runtime authority
daed4f7d3d309a848d20b803a85890bceccd774d782f702f63499db1601600bd.
CI134 sole failure remains rollback/tree120011ms, 3197 pass / 1 fail / 65 skip, PostgreSQL51/51.
Native10 final restored state is verified, but the original recovery120012ms timing fails.
Do not present component timings or a non-green full gate as deployment clearance.

Root compatibility decision: preserve the existing mapping test's five common-script outcomes
without keeping dead/redundant production work. Recognize exactly four legacy pair expressions
and one real composed expression; keep all injected statuses and other-script mappings. The
existing test remains and becomes sensitive to removal of either kind of call. This targeted
source-enumeration migration is allowed despite the blanket restriction above; no broader test
change or original timing relaxation is authorized. Read the final spec clarification fully.

## First-attempt implementation and frozen checks — 2026-09-06

Worker read implement, TDD and both references, diagnosing-bugs, codebase-design and DEEPENING,
applicable AGENTS and tracker/domain instructions, the full final section and its compatibility
clarification. No CONTEXT exists at the applicable roots; the three ADRs concern authentication
or frontend. The existing ticket29 measured loop and its ranked hypotheses are the performance
baseline: prefix2.06–2.37s versus full8.37–9.74s supports measuring this finite composition, but
does not demonstrate the original native120s failure fixed.

`verifyActiveReleaseFiles` / `verify-active-release-files APP STORE SHA ARCHIVE` now owns only
the four ordered file checks. It reads the canonical active marker and compares expected SHA,
calls the real retained-pair verifier with its fixed active role and derived exact stored path,
independently hashes expected-archive bytes, then calls the real tree verifier. The expected
archive digest reader uses a regular no-follow descriptor,64KiB buffer, existing compressed
archive bound, and full existing metadata comparison before/after read; it never caches a hash.
It permits the original expected archive's mode0400, unlike the private mode0600 retained pair.
No archive bytes or authorities are reused between the retained and independent proofs.

The shell calls that operation under the original COMMAND_SECONDS60 aggregate limit. Both
initial authority-setting calls remain before it, unchanged. The composed tail still maps
every nonzero to1 without setting authority_violation. Docker, PostgreSQL, readiness and final
marker/store reproof remain in their exact original order after the tail. Other pair/tree/SHA
callers retain their existing helpers; no general command interface or environment option was
introduced.

### Finite RED to GREEN slices

All commands used pinned Windows Node22.23.2 with its directory prepended to PATH. The repeated
small loop was `node --test test/staging-active-release-files.test.js`:

| Slice | Observed RED | GREEN after minimal implementation |
| --- | --- | --- |
| Active marker and first-failure order | verifyActiveReleaseFiles is not a function,0/1 | 1/1 |
| Retained archive/sidecar proofs | Missing expected rejection,1pass/1fail | 2/2 |
| Fresh independent archive digest | Missing expected rejection,2pass/1fail | 3/3 |
| Real active tree inventory/bytes | Missing expected rejection,3pass/1fail | 4/4 |
| Fixed exact-arity CLI | CLI returned1 instead of0,4pass/1fail | 5/5 |
| One bounded public shell call | verify_active_release_files not found,5pass/1fail | 6/6 |
| Exact diagnostic composed source | exact old/new prefix mismatch,9pass/1fail | 10/10 |

The new default file finally contains21 tests. They exercise real canonical archives and
disposable files, marker absence/malformed/mismatched lines, retained missing/directory/hardlink/
symlink/mode/owner/bytes, noncanonical sidecars, traversal and unsupported archive members with
matching digests, archive/sidecar replacement at the real validator await, independent archive
replacement after that await and after a prior success, and missing/extra/changed/symlinked tree
entries. First-failure checks corrupt later stages as well and require the earlier stage's
actual error. The exact shell call passes only the four fixed arguments under60s. Finite
supervised1/23/124/137/143 results preserve both initial authority flags and the tail's mapping;
a real finite Bash child also self-terminates with SIGTERM. Every real tail failure stops before
the first external runtime sentinel. No internal filesystem/archive/hash primitive is mocked.

The old pair mapping contract remains21 tests, with expected common outcomes[1,1,1,1,1] and
all other scripts' counts/statuses untouched. Only its source expression enumeration recognizes
four legacy pair calls plus the one exact composed call. Missing/extra composed expressions
are explicitly rejected; every actual expression still receives all original finite statuses
and no-continuation assertions. This follows the root's written compatibility clarification.

Diagnostic old-shape coverage remains independent of the checkout through a fixed literal
baseline prefix. The original nine contracts and every old rejection case remain; one new
contract recognizes the exact composed prefix plus exact wrapper, rejecting missing/duplicate
wrappers, altered60s/arguments/status mapping, skipped/reordered/extra observations and cross-
shape traces. The real measurement supplies the verified installed common source to select
the expected6/27 or3/24 sequence; no CLI argument or environment can select a shape. Every
actual inner result must still succeed. The bounded recognized-failure scan retains23/124
before malformed auxiliary output, and the previously accepted post-parse guard remains.

### Frozen source, before platform checks and measurement

All six files below were verified LF with no CR bytes before the first post-freeze check.
No source edit followed this freeze. Original Git baseline remains dd1e5f9.

| File | SHA256 |
| --- | --- |
| scripts/staging-runtime-authority.js | c6cff922278bb1d8da1a16937ff533de6a449b7b7b9446f36dc1691ad4c6c4f4 |
| scripts/staging-release-common.sh | d695c4188ee4ec9b6ad0ce591e50b787bfd104443cb02225165336921b916139 |
| test/staging-active-release-files.test.js | 7f65cb0b953d6d4f1d651e02a6484533211b37310ebf883a7e42cd2cdefef1c6 |
| test/staging-release-pair.test.js | 467d668f6492d482319ac53e4dc3d70845cfc39b7602579ac4e16908628c68fa |
| debug/ci138-snapshot-timing.mjs | c77a15e6bd85883ed7bc32b5e8145494b4831b49379bb1eeaf46f097126e80ca |
| debug/ci138-snapshot-timing.test.mjs | 868a1ef9c819ba7b232eae2ca14fda407f1717544546837ad353075104ccf5ce |

Scoped ESLint with --no-ignore, all changed JS syntax checks, Bash -n and git diff --check
passed. Before freeze the new/default+diagnostic31 checks passed25 with6 Windows platform skips
in2696.6042ms. Post-freeze Windows related focus (new active-files, retained-pair, runtime-
authority, release-archive, diagnostic) closed0 with87 dot-reporter results in2.891s; the dot
reporter does not separate skipped totals, so this is not represented as87 passes.

Cached Linux uid1000 initially reported82pass/1fail/4owner-skip in1906.594715ms. The sole failure
was the unchanged archive test's git ls-files refusing /workspace's mounted owner. A repeat
used process-only GIT_CONFIG_COUNT=1, GIT_CONFIG_KEY_0=safe.directory and
GIT_CONFIG_VALUE_0=/workspace; no host/global configuration or test source was changed.
That run passed83/87 with0fail and4foreign-owner skips in2301.080844ms. Root explicitly allowed
the two focused active-files/pair files in the same container as uid0:42/42 passed,0skip,
2016.633183ms, including all four real foreign-owner rejection tests.

Both Linux commands used cached image44f22c911346, Node22.23.1 copied from the pinned cached
runtime, no pull/network, --read-only, read-only workspace/runtime mounts, and a private512MiB
exec tmpfs. The only uid0 run was the42-test ownership proof. Normal Docker context metadata
access required sandbox escalation; the approved commands did not write host files. No actual
flock, rollback, transaction, package, download, VPS or browser operation was performed.

Root owns fresh independent reviews, full repository gate, final issue completion, local
commit/publication and native acceptance. These focused checks are not deployment clearance;
status remains in-progress until root records the remaining evidence.

### Actual installed measurement after the freeze

The single changed-source measurement, session34267, printed the six exact frozen hashes
before its fixed no-argument CLI and closed0. No unsuccessful timing was accepted or discarded.

| Case | Iteration | Before ms, ticket29 | After ms | After status | Verified supervised completions | Ready calls |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| full | 1 | 9736.30 | 7104.49 | 0 | 24 | 1 |
| full | 2 | 9160.98 | 6948.14 | 0 | 24 | 1 |
| full | 3 | 8369.15 | 7265.44 | 0 | 24 | 1 |
| prefix | 1 | 2056.47 | 1052.33 | 0 | 3 | 0 |
| prefix | 2 | 2266.80 | 1043.73 | 0 | 3 | 0 |
| prefix | 3 | 2368.81 | 1066.07 | 0 | 3 | 0 |

The before column preserves ticket29's final corrected measurement, not a new alternating
paired trial. Earlier independent controls remain in ticket29. The measured prefix changed
from2.06–2.37s to1.04–1.07s. The measured full snapshot changed from8.37–9.74s to6.95–7.27s,
but run-to-run variation prevents attributing every millisecond of that full difference to
the composition. Full/prefix are separate real invocations, not additive component sums.
No native120s timing prediction follows from these local synthetic component results.

All six children fully settled. Every full sequence proved24 actual successful completions
and one actual correctly shaped first-attempt readiness call; every prefix proved3 successes
and zero readiness calls. The installed source selected those exact sequences. Fixture state,
active/retained/expected archive bytes and protected metadata were unchanged before/after;
authority capture and source/state verification were outside the measured timestamps. The
status observer's one append per actual completion remained included in timing. No guessed
counts could qualify a failed child as success.

| Provenance | Actual value |
| --- | --- |
| Linux Node | v22.23.1,124835376bytes |
| Node SHA256 | 93956de2e59480474a7b46571da1651180b1a050cdf32641ebec4ce6e478e068 |
| Cached image | sha256:44f22c911346d64eb74edc2af1355825d17d70d91c4fb30294581596293b2360 |
| Installed fixture bundle | aebfad0e0f9dafdd6752dbbd7df88a47a99e2576d36e25a83164cbac4a766aac |
| Extracted exact composed prefix | 32ae955ee5414734b839bccbd38560ed4e1114bb2673dab5feda6a9fff1cde75 |
| Ordered original-source closure | 67d6991b04868a7b53a3295e555767f1267debef562fd42bc3d7f24de1d2649c |
| Unchanged command supervisor | f2c667f41623e99fad6559a7322090a5d961e46d8a473b7e4c7f659b226bfbd7 |

Installed common/runtime-authority hashes exactly match the freeze table. Fifteen installed
helper files matched original source byte-for-byte; the sixteenth differed only by the exact
existing trusted-shell-directory fixture binding. The private installed Node retained the
existing independent inode/owner/hash and descriptor-chain proofs. All other source helper
digests remain those recorded in ticket29; fixture bundle digests include its private binding.

Exact measurement command from the repository directory:

```powershell
docker --context desktop-linux run --rm --pull=never --network none --read-only --user 1000:1000 --tmpfs /tmp:rw,exec,mode=1777,size=512m --mount 'type=bind,source=C:\Users\Ригер\Desktop\Repetotor\Приложение репетитор\server,target=/workspace,readonly' --mount 'type=bind,source=C:\Users\4FE4~1\AppData\Local\Temp\easyboost-ci124-linux-runtime-08f4c66031ef4de6ab02c402b93fd3d6,target=/runtime,readonly' --workdir /workspace 44f22c911346 /bin/bash --noprofile --norc -c 'set -eu; cp /runtime/node /tmp/node; chmod 755 /tmp/node; sha256sum scripts/staging-runtime-authority.js scripts/staging-release-common.sh test/staging-active-release-files.test.js test/staging-release-pair.test.js .scratch/staging-v4-cutover/debug/ci138-snapshot-timing.mjs .scratch/staging-v4-cutover/debug/ci138-snapshot-timing.test.mjs; exec /usr/bin/timeout --signal=KILL 450 /tmp/node .scratch/staging-v4-cutover/debug/ci138-snapshot-timing.mjs'
```

The diagnostic retains180s per component,420s total and450s enclosing lifetime bounds; these
do not change production60s supervision or original default120s assertions. Fixture retirement
was the disposable container lifecycle. No active fixture directory or guessed host process
was removed or signaled. Source stayed frozen throughout focused checks and measurement.

### Root review and repository gate in progress

Root independently read the full changed production/test/diagnostic scope and verified all six
LF hashes. Fresh SPEC review reported0 findings. Fresh Standards review reported0 hard and0
actionable heuristic findings on the same freeze. Neither review is native timing acceptance.
Root Windows focus:87tests/69pass/18skip/0fail/0cancel,3103.55ms. Scoped two-mjs lint has0errors
and0warnings. Candidate secret scan:1596tracked+32explicit/1599unique/848COPY inputs passed;
history scan399commits passed. Working logical helper digest is
58b2de5ff7cdce8e60bd454b4b9d55236c973bf85734d39c9bc685577ed3e035, not an installed artifact.

Fresh full Windows gate20260906-active30 is running on pinned parent/Bash Node22.23.2 with
concurrency2, frozen-source checks and approved local execution outside the known Windows
child-termination sandbox restriction. Lint0/8651ms and check0/23858ms passed with sources
unchanged. Unit is pending; session4407/runner42668. No commit, publication or deploy for30 yet.

Full gate subsequently finished successfully; session4407 closed0 on 2026-09-06 at01:53Omsk.
Unit3312tests/3184pass/128platform-skip/0fail/0cancel/0todo, TAP3813804.8152ms,
runner3814322ms. Frozen sources remained unchanged. Check covered574JavaScript files and
165inline handlers/106names. The previous full Windows permission failure is historical;
this fresh complete run passed, with no test/source/deadline change to hide that failure.
Original native Linux acceptance is separate and remains pending publication of this source.

Pre-publication diagnostic consumers were additionally checked without changing their source.
One combined512MiB disposable Linux run (session56439) reported66/65pass/1fail/0skip,
50317.686793ms. All11rollback,38recovery and12observer contracts passed. The component
matrix alone failed during fixture setup with status1; its other four contracts passed.
The recovery installer contract explicitly retains its immutable installed generation until
environment disposal (ci133-recovery-only.test.mjs:422). Combining independent native jobs
therefore shares retained state and the same bounded tmpfs. Resource interaction is the
supported hypothesis; the suppressed inner error does not independently prove ENOSPC.

The unchanged five component contracts then ran alone in a fresh otherwise identical512MiB
container, matching their GitHub job isolation:5/5,0fail/skip/cancel,8181.176734ms, enclosing
command closed0. The real matrix passed and retired its own fixture. df showed identical
121912KiB used /402376KiB available before and after. No source, assertion, deadline or memory
limit was relaxed and no retained fixture was manually removed. The combined failure remains
recorded, not rewritten as green. These finite checks do not clear the actual Linux flock run.

### Root publication and native acceptance — 2026-09-06 02:26 Omsk

Committed as a1ae9854be4a1c91ca37a473008ad14d9bbfcefd and published by ordinary non-force
push to the authorized prototype/aisy-today-visual-v1 branch. Exact remote HEAD was verified.
The same push included the already reviewed local diagnostic commits76c02f2 and dd1e5f9.
All six frozen source hashes remain unchanged. No archive or live deployment was produced.

Native11 run33988906529 is terminal failure, not deployment clearance:

- Full job101367460239:7m56s. Component contracts5/5,13932.249488ms, actual component CLI0
  and fixture_removed1; observer12/12,1005.062674ms. Original flock fails at line999 waiting
  for recovery120013ms (config-json-complete,upCountmissing,treepresent). Deploy build59465ms,
  clean deploy173797ms; rollback tree90041ms, clean rollback144987ms. Test442162.447588ms.
  The failure prevents the later recovery-lock and killed-build assertions from running;
  they have not been accepted by this full run.
- Reduced rollback job101367460057:success3m1s, contracts11/11,23703.283632ms.
  Original barrier reached91988ms; child closed0 at147055ms, helperCompletedCleanlytrue.
- Reduced recovery job101367460225:failure4m31s, contracts38/38,24184.026477ms.
  Original barrier fails120024ms, lastPhaseup-complete/upCount1. Later recovery barrier197775ms;
  child fully exited/closed1 at237423ms, expected restore evidence present, independent
  finalStateverified-current, proofFailureStagenull, helperRecoveredAsExpectedtrue.
  That later functional success does not overwrite the original timing failure.

Canonical CI135 run33988906525/job101367460224 remains running at the last read02:23Omsk;
PostgreSQL step completed25s, canonical unit gate in progress. Exact PG totals have not yet
been read for this run. Prior CI134 totals must not be attributed to CI135. Do not rerun/cancel.

Read-only contract provenance: commit1649d28e46783102485dac8a8bd93c8009ccc876
(`test: allow supervised staging setup`,2026-09-03) changed this test's wait30s to120s.
Current production has TRANSACTION_SECONDS1800, RECOVERY_SECONDS600 and COMMAND_SECONDS60;
those are different budgets from the test barrier. Root requirements search found no explicit
120s deployment SLA. The separate backup RTO4h is not a deployment-barrier requirement.

The optimization is implemented, independently reviewed and measured, but native acceptance
is not green. Status needs-info records the next decision: request owner approval to change
only the real-flock test barrier observation budget from120s to300s, retaining every existing
lock/identity/final-state/error assertion and production deadline. This is a proposed exception
to the current spec, NOT approved or implemented. Accepting a longer test observation means
this test would no longer enforce arrival within120s; it does not prove production recovery
latency acceptable or guarantee subsequent assertions will pass. No additional speculative
production rewrite, new ticket, test relaxation or deployment is authorized by this note.

### Owner decision and canonical CI135 final result — 2026-09-06 05:20 Omsk

The preceding proposal is now superseded by the owner's explicit «разрешаю»: ticket31 changes
only the recovery-barrier observation120→300s, with all other waits/assertions and production
limits retained. No additional approval is pending for that isolated change. Native acceptance
of this optimization remains outstanding; status in-progress no longer means awaiting consent.

CI135/run33988906525/job101367460224 terminal failure38m59s. Unit3284tests/3216pass/1fail/
67skip/0cancel,2272251.716113ms; PostgreSQL51/51,0fail/skip/cancel,15609.205964ms, temporary
PG resources retired. Sole failure is real-flock scenario534433.772077ms, AggregateError
"lock integration scenario and cleanup both failed". Nested causes are absent from TAP; do
not label this independently as the exact120s signature. Deploy build77259ms/exit221612ms;
rollback tree116380ms/exit185163ms; recovery start logged, no barrier/exit afterward.
Lint/check passed; later release build/browser/performance stages never ran. npm audit's
production high-level gate passed but reported3moderates in qs/body-parser/express; this is
not a zero-vulnerability result and no dependency change is part of ticket31.
