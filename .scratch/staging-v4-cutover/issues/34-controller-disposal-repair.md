# 34 — Expose the first staging command disposal cause safely

Status: done
Blocked by: None — owner approved production-helper repair locally and in CI after ticket33.
Spec: .scratch/staging-v4-cutover/spec.md#owner-approved-controller-disposal-repair--2026-09-06

## What to build

Add a bounded, nonsecret first-cause CLI diagnostic and confirm the cause in the actual
native installation/rollback/recovery scenario. The real 1025-command reproduction below
establishes a capacity failure mechanism, not its identity with the native failure.
Cause-backed lifecycle repair continues in ticket35 under the existing owner permission;
completion of this diagnostic ticket does not mean deployment is repaired.

## Boundaries and ownership

- One fresh implementation worker owns this ticket's code/tests and appends focused evidence.
- Root owns spec/PROGRESS/checkpoint, environment preparation, independent reviews, full gate
  and scoped publication. Existing four dirty evidence documents and untracked work preserved.
- No hypothesized fix before a red-capable actual loop. A green simple case is not a repro.
- No new timers, weakened tests, production packaging, live/server access or dependency install.
- No worker commit/push or full suite. Frozen baseline8a3edded97931c4047031330261fe31d7eebec8d.

## Files

- scripts/staging-command-supervisor.js — bounded first-cause reporting in the CLI catch only.
- test/staging-command-supervisor.test.js — additive real CLI filesystem regression.
- .scratch/staging-v4-cutover/debug/ci139-controller-disposal.mjs — bounded isolated repro only.
- This ticket — claim, reproduction and red/green evidence.

## Definition of Done

- [x] Real-command comparisons and exact invocations distinguish evidence from hypotheses.
- [x] CLI diagnostic omission regression is RED then GREEN through a real finite child and filesystem.
- [x] First-cause chain is bounded and emits only allowed names/codes and known source locations.
- [x] No raw nested messages/stacks, arbitrary paths, arguments, environment or authority values leak in the new CLI diagnostic.
- [x] Actual native/CI first cause is captured and handed to ticket35; no guessed lifecycle repair.
- [x] Existing timers, statuses, ownership and recovery assertions remain intact.
- [x] Targeted tests, lint/check and independent reviews pass on frozen source; owner-approved diagnostic-only publication exception applies (see below).
- [x] Full CI outcome and actual native causal evidence are recorded; interrupted local unit run is not a pass.
- [x] Scoped commit/publication and actual native/CI evidence recorded truthfully.

## Learned decomposition

The original broad repair ticket is split after real evidence: ticket34 observes the actual
native cause, ticket35 repairs it with a fresh implementation worker and a separate commit.
The source change here must not alter allocation, cleanup, quotas, exit status, timers or proof.
Follow the first AggregateError branch before cleanup retries, with finite depth/node/output
bounds. Identify static throw sites by allowlisted supervisor basenames and line/column only;
never serialize arbitrary nested messages, which may contain recovery authority JSON.

## Comments

Native14 recovery125/no signal at167732ms, CI138 at171504ms, up-complete/count1/treepresent,
stderr2147bytes; both first messages are controller-disposal errors, then workspace recovery
guard, generic spawn error, marker failure. CLI discards nested cause/errors. The first
disposal follows absence proof; workspace corruption/process exhaustion are not established.

Local baseline Node22.23.2 Windows; installed cached Linux runtime22.23.1 is a distinct
diagnostic environment, not native CI22.23.2 acceptance. Docker daemon was stopped; root starts
the already installed Desktop hidden, without downloading images. Use only confirmed cached
image/runtime, read-only source/runtime mounts, --network none and a new private test tmpfs.
Do not run the full flock scenario locally: known fdinfo PID0 environment limitation.

Read-only seam review found runSupervisedCommand with a real supplied createPosixSessionControl
and finite Node child preserves the original rejection.errors[0].cause. Test whether this
reproduces; do not presume. Existing CLI success cases and real fd9 sanitized-chain test are
starting points. All previous source/ticket evidence remains intact.

### Worker diagnosis — 2026-09-06

Claimed by controller_repair34. Read implement, diagnosing-bugs and TDD with tests/mocking
references; the owner-approved real supervised-command/controller boundary is the test seam.
No applicable product ADR or root CONTEXT.md exists for this operational helper boundary.

The diagnostic is `.scratch/staging-v4-cutover/debug/ci139-controller-disposal.mjs`.
Runs use cached Linux Node22.23.1 (diagnostic only), image44f22c911346, uid1000:1000,
network none, read-only repo/runtime mounts and private executable512MiB tmpfs at /tmp.
No live connection, dependency installation or production change occurred during these probes.

- One finite actual Node command: status0, proof absent,229ms. This passes and is not a repro.
-100 repeated same-key/same-root real commands: status0/proof absent,100root entries,14122ms.
  This proves retention accumulation, not its relationship to the actual native/CI failure.
-20 real fd9-authorized outer commands with a sanitized-chain nested real command each:
  all status0/proof absent,40root entries,42979ms. Also not a repro. This comparison had an
  outer60s timeout and55s launcher bound; no internal controller was mocked.

Provisional falsifiable candidates, reported to root before production changes:

1. Retained-slot accumulation: a simple same-root actual command fails at fixed capacity,
   while smaller/fresh-root runs pass; its first nested error must identify quota/namespace.
2. Retirement claim/publication conflict: the first nested cause identifies a claim,
   publication or identity validation independent of the number of retained slots.
3. Inherited authority boundary: real raw-fd9/sanitized-chain commands fail where the same
   finite simple command passes. The passing20-pair comparison currently weakens this one.

The full native14/CI138 scenario remains the actual red symptom but its nested cause is not
yet captured. A green reduced probe cannot establish that the production bug is repaired.
Next bounded comparison:1025 simple real commands, hard outer240s budget, sparse100-call
progress, stop on first failure. Private fixture cleanup is permitted only after all spawned
controllers prove absence; otherwise isolated container teardown owns the private tmpfs.

Bounded comparison completed red on the actual1025th supervised finite command,188406ms,
before its240s outer limit. At1000: status0/proof absent,1000root entries,182734ms. First failure:

```text
iteration1025; proof absent; rootEntries1026
error: bounded staging POSIX session controller disposal failed; owned-session controller disposal failed
error.errors[0]: bounded staging POSIX session controller disposal failed
error.errors[0].cause: POSIX session tombstone reservation namespace is exhausted
error.errors[1].cause.code: POSIX_SESSION_RETIREMENT_CLAIM_REQUIRED
error.errors[1].cause.cause.code: POSIX_SESSION_PUBLICATION_CLEANUP_REQUIRED
error.errors[1].cause.cause.cause: POSIX session entry handoff destination already exists
```

Exact invocation (PowerShell, owner-authorized local Docker execution):

```powershell
docker run --rm --network none --read-only --user 1000:1000 --tmpfs '/tmp:rw,exec,nosuid,size=512m,mode=1777' --mount 'type=bind,source=C:/Users/Ригер/Desktop/Repetotor/Приложение репетитор/server,target=/repo,readonly' --mount 'type=bind,source=C:/Users/4FE4~1/AppData/Local/Temp/easyboost-ci124-linux-runtime-08f4c66031ef4de6ab02c402b93fd3d6/node,target=/runtime/node,readonly' --workdir /repo --entrypoint /usr/bin/timeout 44f22c911346 --kill-after=5s 240s /runtime/node .scratch/staging-v4-cutover/debug/ci139-controller-disposal.mjs 1025 simple
```

No fabricated filler, fake controller, quota modification, early evidence deletion or
production change was used. This confirms candidate1 for the bounded reproduction and
explains how its secondary disposal retry obscures the original failure. It does not yet
establish the unprinted first cause in native14/CI138, and188s is not the requested fast
minimal feedback loop. A bounded causal CLI diagnostic is still needed for that match.

### Focused implementation handoff — 2026-09-06

Root narrowed this ticket to causal disclosure and actual native/CI confirmation, with the
eventual cause-backed lifecycle repair assigned to a fresh worker under35. No quota,
retirement, authority, wrapper, timer, status or release lifecycle implementation changed.

`scripts/staging-command-supervisor.js` adds38lines: only its CLI failure report now follows
the first original failure branch to the exact disposal wrapper, then emits at most four
cause records. Error names and codes are fixed allowlists; source output is restricted to
the two known supervisor basenames and bounded numeric coordinates. Raw nested messages,
stacks, arguments, paths, environment and recovery authority values are never emitted.
Original top-level error reporting and125/127 selection remain unchanged. The marker is
`[staging-command-disposal-cause]`; it is intentional bounded product diagnostics, not a
temporary unrestricted debug log. Source coordinates must be interpreted on frozen source.

`test/staging-command-supervisor.test.js` adds62lines at the actual CLI boundary: a finite
real child creates one unreadable retained entry, permitting wrapper proof publication but
causing real EACCES during retirement inspection. Assertions preserve original127/no signal,
the original doubled disposal top message, first EACCES rather than retry claim failure,
bounded output, known source coordinates, omitted synthetic private values and retained
control evidence. This permission fixture explicitly requires an unprivileged Linux UID;
Windows and UID0 are genuine unsupported fixture environments. Cleanup runs only after the
127/disposal result establishes the absence-proof path; otherwise evidence is retained.

Diagnostic omission RED:214.44ms, assertion `the first disposal error must remain visible
through the CLI` failed before the implementation. GREEN:214.32ms after implementation;
final guarded-cleanup/explicit-UID-precondition version GREEN214.12ms. An earlier discarded
fixture denied the whole control root and obstructed proof publication (status125); this was
the wrong seam and was not reported as the diagnostic RED.

Focused validation:

- Linux Node22.23.1 diagnostic container: full staging supervisor file34pass/0fail/1Windows-only
  skip,13094ms, using `--init`, `/runtime` on PATH and empty BASH_ENV/ENV. Before the final test
  cleanup/precondition amendment; final amendment separately reran the real regression.
- Pinned Windows Node22.23.2: full same file29pass/0fail/6POSIX skips,1257ms, with normalized
  PATH casing and authorized outside-restriction process cleanup. Before that final amendment.
- Final pinned Windows syntax checks and scoped ESLint passed for both changed source/test.
  Earlier diff whitespace check passed. No full repository gate, review, commit or push by worker.
- First whole-file Docker attempt21pass/13fail/1skip was an environment failure: Node absent
  from PATH, image BASH_ENV pointed at inaccessible /root/.bashrc, and no init process reaped
  descendants. Correcting only container arguments produced the green full-file result;
  no existing assertion, skip or timer was changed. One mistyped runtime mount invocation
  could not execute Node; corrected before collecting the diagnostic GREEN result.

Final frozen SHA256 bytes (all worker processes/containers complete):

```text
scripts/staging-command-supervisor.js
8f633820ae9aa4feb0f3e9379116465172584506cd5ce600ffb4774e30376ca6
test/staging-command-supervisor.test.js
63005fd72a64e60d6a5076e2af4b428a5469c17807b2a38a134ef9968bbb2aa1
.scratch/staging-v4-cutover/debug/ci139-controller-disposal.mjs
acffafcc43c6bb24375a41fc39be82bfd1dc12226a5d05ae81a24660af59616d
```

Root owns independent reviews, pinned full gate, authorized-branch publication and actual
native/CI cause capture. The1025-call namespace failure and the fast EACCES disclosure test
do not establish the first nested cause of native14/CI138; operational repair remains open.

### Independent frozen-candidate review — 2026-09-06

Baseline8a3edded97931c4047031330261fe31d7eebec8d, working-tree source/test diff; no new commits.
Fresh read-only reviewers verified frozen source/test hashes, independently of the worker.

#### Standards

0 hard violations;0 actionable Fowler heuristic findings. CLI traversal is bounded to8
search nodes and4 reported causes, each stack sampled at most16384characters. Names/codes,
two source basenames and numeric coordinates are allowlisted. Lifecycle, absence proof and
exit selection remain unchanged. The additive real permission fixture preserves existing
tests and checks retained evidence before cleanup; unrelated failure/timeout keeps it.

Qualification: the isolated debug harness is not the production CLI formatter. It prints
controlled synthetic-command error messages with64hexredaction and aggregate siblings with
a depth cap, so paths may appear and total output lacks the CLI's explicit bound. No actual
secret disclosure was demonstrated; do not claim it has the CLI's nonsecret formatting
guarantee or use it against live data. It remains a private disposable diagnostic only.

#### Spec

0 actionable findings. The first-original-branch traversal matches the scoped requirement;
searching a secondary cleanup failure would broaden rather than fix that contract. The
real CLI fixture covers first EACCES precedence, bounded fields, omitted private values,
original status/message and retained evidence. No missing implementation or scope creep.
Native cause capture, full gate and publication remain pending acceptance, not a done repair.

Summary: Standards0hard/0heuristic; Spec0actionable; no review blocker. No lifecycle fix or
native acceptance is inferred. Root next runs one mandatory pinned full gate on frozen code.

### Owner-approved diagnostic publication exception — 2026-09-06

Owner explicitly answered «разрешаю» to allowing diagnostics-only changes on the separately
authorized branch after focused tests and review, without awaiting the full local suite;
full CI remains mandatory and behavior fixes/deployment retain their complete gates.
AGENTS.md now records this narrow exception. This ticket changes CLI reporting only and is
eligible; ticket35's lifecycle repair is not eligible.

Local session67789 ran pinned lint0/15224ms and check0/23526ms, then part of the unit suite.
Root safely stopped only its verified process tree after the owner's decision: PID12600,
exact runner label20260906-diagnostic34-authorized, pinned executable and birth13:06:05.296588UTC.
All34 known old/current descendant PIDs, including two already-exiting taskkill warnings,
were then absent. Session closed1 by operator stop, NOT a full-suite failure or success.
Last emitted top-level result2631 was successful; no emitted `not ok` lines. Logs and private
test fixtures were preserved; no filesystem cleanup, server action or unrelated process kill.
All three frozen source/test/debug hashes still match the reviewed candidate.

Next is exact candidate secret scan, scoped commit, history scan and ordinary authorized
prototype-branch push, then parallel native/canonical CI. No archive or live action permitted.

### Published diagnostic candidate

Commit9bfaf7d7d7221753d6e0fcd18d32967295d99040 (parent8a3edde), exactly12 scoped paths.
Source/test hashes still8f633820/63005fd7. Candidate scan1605unique passed; history404commits
passed before ordinary non-force push. Remote prototype/aisy-today-visual-v1 SHA verified.
CI139/run34036950859/job101496645847 and native15/run34036950895/fulljob101496645993
are running from9bfaf7d. Reduced rollback job101496646029 and recovery job101496645876 are
separate comparisons, not full acceptance. First native cause and all final outcomes pending.
No new archive, helper installation or live operation. Do not mark deployment repaired.

### Actual native15 first cause captured

Fulljob101496645993 on exact9bfaf7d completed with1test/0pass/1fail,577254.100249ms scenario,
577329.488795ms TAP. Component5/5 and observer12/12 pass. Deploy exits0 at222338ms; rollback
exits0 at185381ms. Recovery exits125/no signal at167494ms,up-complete/count1/treepresent,
stderr2480bytes. The complete raw log was opened through GitHub's normal View raw logs UI;
no signed URL or recovery authority is persisted here.

All three original disposal records are Error/code null/source posix-session-supervisor.js:2266:11.
Root verified that exact published throw site is `POSIX session tombstone reservation namespace
is exhausted`. This matches the real1025-command reproduction and satisfies ticket35's causal
dependency. The failure is no longer merely a suspected capacity issue. No lifecycle fix is
claimed. Canonical CI139 remains running and will be collected alongside repair35.

Native15 reduced comparisons on the same commit, read from terminal job UIs:
- rollback job101496646029 succeeds3m19s: barrier101742ms, helper0/no signal at162920ms;
  equivalence checks pass, fixture retained for dedicated-VM lifecycle.
- recovery job101496645876 fails4m31s solely against its unchanged120s observation bound:
  deadline120022ms, late recovery barrier196390ms, expected helper1/no signal at235677ms,
  verified-current/expectedEvidence/helperRecoveredAsExpected true. This comparison deliberately
  starts with fresh supervisor control roots. It is not full acceptance and no timer is changed.
The isolated comparison can finish recovery; accumulation in the full shared-root sequence
remains the confirmed repair target, not an unproven universal single-command defect.

### Canonical CI139 terminal result — diagnostic ticket complete, repair35 active

Run34036950859/job101496645847 on exact9bfaf7d failed35m25s. PostgreSQL51/51,0fail/skip,
15606.276536ms with migrations001–058 and disposable cleanup. Pinned Node22.23.2 confirmed;
the separate GitHub Action runtime deprecation warning does not change the project runtime.
Production dependency audit passes its high-severity gate but reports3moderate vulnerabilities;
no dependency update is part of this repair. Lint/check pass (568tracked JS,165handlers/106names).

Canonical unit3290tests/3222pass/1fail/67skip/0cancel,2058567.408774ms. Sole failed test2788
is unchanged real Linux flock scenario,463531.530168ms. Deploy0/177252ms and rollback0/148917ms
precede recovery125/no signal at134947ms, up-complete/count1/treepresent,stderr2480bytes.
All three original cause records again point to posix-session-supervisor.js:2266:11, confirming
namespace exhaustion independently of native15. Later release-wrapper build/artifact/browser/
performance/history steps and subsequent mobile/Firefox/WebKit/quality jobs were not reached.
No full release acceptance is claimed. Raw journal opened via normal GitHub View raw logs UI;
only bounded nonsecret outcomes retained here, no signed URL or authority JSON.

Ticket34 is done as diagnostic delivery in commit9bfaf7d: first native/CI cause is known and
handed to fresh worker35. Lifecycle repair35 has a genuine5-second RED and is in implementation;
no new repair commit, archive, install or deploy yet. Continue work, not a pause checkpoint.
