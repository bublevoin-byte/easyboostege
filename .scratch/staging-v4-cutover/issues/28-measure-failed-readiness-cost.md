# 28 — Measure failed-readiness supervision cost

Status: done
Blocked by: None — bounded measurement is independent of ticket27 native feedback.
Spec: .scratch/staging-v4-cutover/spec.md#measure-failed-readiness-supervision-cost

## What to build

A fixed, local-only component diagnostic measuring the real installed readiness function
through descriptor-backed command supervision for ready-first and failed-candidate cases.
The measured60probe/59interval path must be proven, not assumed. No production optimization.

## Boundaries

- Follow existing ci131 component bootstrap/provenance pattern and hermetic preparation.
- Keep real production common/readiness/run-bounded/supervisors unchanged, all60attempts.
- Counts in fake curl/sleep are observational and retain existing fake return behavior.
- Fixed no-argument CLI, bounded rows, error/timeout priority, no raw streams/paths.
- No actual local Linux flock/deploy/recovery, network, downloads, VPS, workflow changes.
- Root owns spec/PROGRESS/checkpoint, reviews, commit/push and native observations.

## Files

- `.scratch/staging-v4-cutover/debug/ci137-readiness-timing.mjs` — new fixed diagnostic.
- `.scratch/staging-v4-cutover/debug/ci137-readiness-timing.test.mjs` — finite contracts.
- This issue — measurements, exact commands/hashes, limitations and handoff.
- Read-only prior art: ci131-protected-boundary-timing and ci133-recovery-only diagnostics.

## Definition of Done

- [x] Fixed CLI rejects arguments; finite contracts retain unexpected failures and timeouts.
- [x] Corrected observation adapter remeasured through real installed/source-verified inherited-chain readiness without a release.
- [x] Corrected measurement proves1curl/0interval/status0 and60curl/59interval/status1 plus every supervised return status.
- [x] Bounded nonsecret evidence distinguishes expected readiness failure from harness failure.
- [x] Focused Windows/Linux checks and corrected actual cached Linux measurement recorded.
- [x] No production/old tests/workflows/deadlines changed; exact source digests recorded.
- [x] Root independent review and local checkpoint/commit recorded; no readiness clearance.

## Ranked hypotheses

1. Repeated protected launches dominate this loop. Prediction: failed-minus-ready is substantial
   even when all59 fake intervals return immediately and60probes fail without network.
2. Other recovery checks dominate. Prediction: this component takes little time compared with
   the ~65s first-up-to-recovery interval; retain that distinction rather than optimizing it.
3. Supposedly immediate intervals are not the intended fake commands. Prediction: actual
   recorded59interval executions are absent or elapsed approaches the configured real wait.

Baseline headc1663754a7d887b8d304b762e7270e9c47598e7e. Native9initial120002ms timeout,
first-up106098ms, latebarrier173817ms, helperclosed1at208624ms. Ticket27 fakeimage-ls fix
is published. Native10 final-only recovery feedback now confirms `verified-current`,
`proofFailureStage=null`, `helperRecoveredAsExpected=true`: its initial barrier still failed
at120012ms, firstup132388ms, late recovery218461ms, and the expected helper closed1at263014ms.
The separate full native10 observation passed rollback at112608/180787ms and then failed the
original recovery barrier at120022ms. CI133 failed the original rollback barrier at120027ms,
with deploy79384/229185ms and recovery unreached. Root owns those run records. They do not
already attribute readiness cost or clear the original120s gate.

## Implementation and measurement — 2026-09-05

The initial implementation and measurements below preceded independent review. Review found
that inner probe timeouts could be folded into ordinary exhausted readiness despite exact call
counts. The observation correction and current frozen hashes are recorded at the end; root
owns the corrected real measurement and re-review. Status stays `in-progress` until root
records those checks and the checkpoint/commit. No commit or push
was performed by this ticket agent; root owns the remaining final checklist item.

The smallest verified component setup reuses the ci126 candidate fixture, without ci133's
post-rollback state transformation. It verifies the candidate archive/tree, protected metadata,
environment, images and empty transaction/barrier state before installation and after each
settled case. The private curl retains ci133's exact failed-candidate predicate and return
behavior. Its existing counter records each actual call; added bounded append records verify
the exact readiness arguments and curl/interval order. Fake sleep retains immediate status0.
The ready case must contain exactly `curl`; the failed case must contain59 actual `curl,
interval` pairs followed by one actual `curl`, with curl-count60. Missing, extra or invalid
arguments fail the diagnostic independently of readiness's expected status1.

The hermetic installer creates a real immutable helper generation and a separate private Node
authority. A retained fd9 bootstrap enters the installed real `runSupervisedCommand`, which
supplies the inherited chain authority to the sourced unchanged common shell. The shell binds
protected runtime authority before timing; only `wait_for_readiness` lies between timestamps.
Its real `app_port`, runtime revalidation, `run_bounded`, and supervisors execute unchanged.
No deploy, rollback, transaction workspace, reservation or actual flock operation is invoked.

Source closure correction: `HELPER_BUNDLE_FILES` actually has16 entries:15 source-identical
helpers plus `staging-helper-bundle.js` with the existing trusted-command-directory fixture
binding. The generation also contains its generated `package.json` and manifest. Thus the
report truthfully says `verified_helper_files:15`; the inherited assumption of18 source helpers
was inaccurate. The complete installed generation is verified before and after both cases.

### Historical results before inner-status review

| Run | Ready-first | Failed-candidate | Failed minus ready | Outcome |
| --- | ---: | ---: | ---: | --- |
| First measured source |1004.47ms|38632.75ms|37628.28ms|diagnostic0; inner statuses unobserved|
| Source frozen before review |970.73ms|38689.32ms|37718.59ms|diagnostic0; inner statuses unobserved|

Both runs reported ready status0 with1curl/0interval, failed status1 with60curl/59interval,
`child_settled:true` and `state:verified-candidate` for both cases. The second run followed only
indentation cleanup and corrected retained-fixture reporting for a partial preparation failure;
the timed path did not change. This is not an optimization comparison. Review then identified
that these counts and outer status1 alone cannot prove every intended inner curl returned1.
These are historical observations, not the corrected diagnostic's acceptance evidence.

The historical extra~37.7s is substantial despite all59 synthetic intervals returning immediately
and no network probes. It supports hypothesis1: repeated guarded launches and the surrounding
readiness component cost matter here. It does not isolate the supervisors from every other
operation in the loop, predict native elapsed time, or explain the entire native recovery gap.
The~65s/~86s native phase intervals include other work. Hypothesis2 is not supported as a claim
that readiness is negligible in this local environment; hypothesis3 is contradicted by actual
59 observed interval invocations with exact argument2 and immediate fake behavior. Final
attribution remains pending the strengthened inner-status measurement below.

### Bounds and evidence

The no-argument CLI rejects caller paths, commands, environment flags and an owner mode with64;
non-Linux normal invocation returns69. Child environments are newly constructed allowlists.
Only four bounded JSON rows escape on success: two fixed measurement rows, provenance and
component-only result. Streams and errors stay private. Unexpected child23 remains23, signals
retain their status, incomplete settlement is124, and a failed report turns diagnostic0 into1.
The failed-readiness1 becomes diagnostic0 only after exact counts, argument/order proof,
verified state and complete real supervisor/child settlement agree.

New diagnostic-only bounds are180000ms for each outer command and240000ms for the whole
disposable run. Production60attempts,2s intervals,10s curl supervision and every original
transaction/recovery/test deadline are untouched. A stalled or uncertain fixture is retained
for disposable-container lifecycle retirement; no signal-by-numeric-PID or recursive fixture
cleanup runs in the benchmark. The only explicit retirement during setup removes the settled
installer's separate owned Node input, matching ci131. The finite fake-command test removes
only its own temporary fixture after all synchronous command children have settled.

### Validation and exact commands

TDD RED was observed for the absent module, then the unsupported failed-result contract, then
missing CLI/report/wait exports. GREEN covered those seams. The added fake-command behavior
test caught an incorrect observational argv count (7 instead of6); the real six curl arguments
then passed without changing fake command return behavior. At this pre-review stage,
Windows7/7 and Linux7/7 passed;
both new sources also pass `node --check`. Root owns repository-wide lint/check, the previously
recorded full suites and independent review; no repeat of the full Windows suite was performed.

Windows from the server repository:

```powershell
& 'C:/Users/4FE4~1/AppData/Local/Temp/node-v22.23.2-win-x64/node.exe' --test .scratch/staging-v4-cutover/debug/ci137-readiness-timing.test.mjs
& 'C:/Users/4FE4~1/AppData/Local/Temp/node-v22.23.2-win-x64/node.exe' --check .scratch/staging-v4-cutover/debug/ci137-readiness-timing.mjs
& 'C:/Users/4FE4~1/AppData/Local/Temp/node-v22.23.2-win-x64/node.exe' --check .scratch/staging-v4-cutover/debug/ci137-readiness-timing.test.mjs
```

Linux contracts and measurement command, using only the existing cached image and runtime:

```powershell
& 'C:/Program Files/Docker/Docker/resources/bin/docker.exe' --context desktop-linux run --rm --pull=never --network none --read-only --user 1000:1000 --tmpfs /tmp:rw,exec,mode=1777,size=512m --mount 'type=bind,source=C:/Users/Ригер/Desktop/Repetotor/Приложение репетитор/server,target=/workspace,readonly' --mount 'type=bind,source=C:/Users/4FE4~1/AppData/Local/Temp/easyboost-ci124-linux-runtime-08f4c66031ef4de6ab02c402b93fd3d6,target=/runtime,readonly' --workdir /workspace 44f22c911346 /bin/bash -c 'set -eu; cp /runtime/node /tmp/node; chmod 0755 /tmp/node; /tmp/node --test .scratch/staging-v4-cutover/debug/ci137-readiness-timing.test.mjs; exec /tmp/node .scratch/staging-v4-cutover/debug/ci137-readiness-timing.mjs'
```

First measurement used the same Docker invocation, with only the final fixed diagnostic command
after `chmod`; its finite Linux tests ran in a separate identical disposable container.
Docker context metadata required the established relevance escalation after a read restriction;
the approved run still had no network, downloads, host writes or production Docker operations.

### Exact SHA-256 provenance

- Baseline HEAD: `c1663754a7d887b8d304b762e7270e9c47598e7e`.
- Diagnostic frozen before review: `f19e4055b63725928afa9c2b7345b00c3fad0a77eb241f5a54d7688ff88b8ffa`.
- Tests frozen before review: `8098b0870d0091ddbe9f555160ccf20cee94192bc0528fb7763477a6aed7cba5`.
- First measured diagnostic: `91ee214fdd7c7df88d44b8174261d68a05832f1e884b96a949d50af168e913b1`.
- Runtime in both runs: Node `v22.23.1`,124835376bytes,
  `93956de2e59480474a7b46571da1651180b1a050cdf32641ebec4ce6e478e068`.
- First installed bundle: `82a4ad10fff6a7a81c72972a564bd8d002fc381cb243c677f31f83b66a574571`.
- Final installed bundle: `f705c1f4c7af78dbc6b1ad3702c00c391b00e03172a6ef697e027e55357d8b60`.

The two bundle digests differ because the trusted-command-directory binding includes each new
private fixture directory. All15 unchanged helper bytes match the source digests below in both
runs; bundle verification includes the generated boundary/manifest and the private binding.

| Source file under `scripts/` | SHA-256 |
| --- | --- |
|posix-session-supervisor.js|f486eeed31ca1ea1f167a1b6b446a2ebad79e78f95fe28ad2405dc0810c17237|
|staging-bounded-stream.js|fdbe37a59f955e7853196e2788c7a1e1c4a87c47e1d7329cf370d9518c68034b|
|staging-command-supervisor.js|f2c667f41623e99fad6559a7322090a5d961e46d8a473b7e4c7f659b226bfbd7|
|staging-cutover-host-lock.js|2c7563a0e25a7b25a2dee471998c0c9c6e268a76b886b28d7c69b05429f3c065|
|staging-cutover.sh|8ea50b1ccb435638a89530d1a7c264d3746b4494a763b7c646dc2778e5c662f3|
|staging-deadline-control.js|263e046b960e6f48ee31327467fe006c61f9abf0075f9700e20b74836a654c50|
|staging-deploy.sh|7a0e252e021ddb13e5e7614a3347ab37b567fd384216e8a8b15a44bac94ef2e7|
|staging-helper-bundle.js (unmodified source; installed fixture binding differs)|77ce7a19d40b5fee568764cda71215608bfd9bf724d2be85673068ac5961f6d8|
|staging-quiescent-maintenance.js|e31dc9c405e5c63aed22d857fb21f50519ab1a802dfa1eb6aa3bf6f821d8a75d|
|staging-release-archive.js|c5b526146b88ff2eb9b94922dee0d685944680877312061be11c033df1d41b4c|
|staging-release-common.sh|17bc4b780913d632bff2b814c514ad4c82d70d95a3d282592c4edfb62aefaaa3|
|staging-restart-app.sh|70359598c5ad30eafc583252b95f32f7aa7830ec30f9d159d8e723d10d2d6b99|
|staging-rollback.sh|85aeff1f0d81b575e9b7a78d767539b66291f89e93f51988d77ea9eded2fe153|
|staging-runtime-authority.js|daed4f7d3d309a848d20b803a85890bceccd774d782f702f63499db1601600bd|
|staging-transaction-supervisor.js|36be2b0ff447a4648357667438cad6b4df37426b5d342c390dd42682b3666e16|
|verify-staging-compose.js|d5852d3982be6124f4eeab4576bd62e3893bd276aa3efa05700f2ba6cf115e90|

### Handoff limitations

This is a local installed component measurement, not native end-to-end deployment/recovery.
No native or release readiness clearance is claimed. Production optimization is deliberately
deferred to a separate decision/ticket based on this evidence. Root owns source review,
repository checks, checkpoint, final tracker status, commit/push and further native observation.

## Review correction — observe every inner completion

The SPEC finding was reproduced before the fix: a real finite child ended1 with a syntactically
valid failed-readiness row and a supplied60curl/59interval/state proof, but a trace containing
one silent curl124 was ignored. The new result assertion failed RED (`Missing expected
exception`,7passed/1failed). Source confirms `wait_for_readiness` intentionally collapses any
failed curl into not-ready and finally1; fake entry counts therefore did not independently prove
the supervisors' returned statuses. Root added the explicit observation-adapter allowance under
the spec's final `Review clarification — inner command outcomes` section.

The corrected owner installs a private observation adapter after real authority binding and
before the clock starts. It captures `declare -f run_bounded`, prefixes only its declaration
name, and asserts that the resulting declared function equals the original declaration/body
with only that name prefix. The adapter calls this exact body once with unchanged `"$@"`,
records its actual returned status in a private bounded log, and returns that same status.
Logging adds a shell-function call and a builtin append to each measured invocation; its cost
is included in the new timings, not removed or hidden. All source and installed production
helper bytes, real supervision, command arguments and deadlines remain unchanged.

The independent result seam now requires exactly two successful `other` operations for the
real app-port runtime verification/read, then either curl0, or59 `(curl1, interval0)` pairs
and one final curl1. Missing/extra/misordered/invalid outcomes fail. Any unexpected inner124
keeps timeout124 even if outer readiness returned1 and emitted private error text; other
unexpected inner23 keeps23. Outer unsettled/signal/unexpected-status priority still precedes
auxiliary evidence. A valid result adds only `supervised_statuses:verified` to its static row.

All original seven contracts remain, with the added trace proof supplied explicitly; three
contracts were added. A real Bash finite adapter contract checks unchanged arguments including
spaces/metacharacters and exact returned0/1/23/124 using a real finite command child. It also
folds124 into outer1 and proves rejection using the actual captured status log. This synthetic
delegate is confined to that adapter contract; the measured baseline always delegates to the
verified installed production function. A second RED/GREEN step proved inner timeout priority
must survive private stderr, rather than become a generic reporting failure.

Corrected focused results: Windows10/10pass (1432.9567ms), cached Linux10/10pass
(659.890535ms), both source `node --check` commands pass. Windows used the same fixed command
above. Linux used the same cached readonly/network-none Docker command, with final shell body
`set -eu; cp /runtime/node /tmp/node; chmod 0755 /tmp/node; exec /tmp/node --test .scratch/staging-v4-cutover/debug/ci137-readiness-timing.test.mjs`.

Current frozen hashes for root re-review and corrected real measurement:

- Diagnostic: `afcf2fe6e55e44fcf73f3946807499757e41ec68b75dd9397442d389d5bc7afe`.
- Tests: `d9bc2065433a5d4aff9f1e4dd1de6f044a1640c9bc68f2484c41cd46bc71a759`.
- Production source/runtime hashes are unchanged from the table above.

### Corrected real measurement — supersedes both pre-observer runs

Root remeasured the exact refrozen sources above in the cached offline Linux environment,
session49856, and the diagnostic exited0. This is the accepted component measurement after
the review correction; the earlier two measurements remain historical and do not supply the
new independent inner-status proof. The observation overhead is included without subtraction.

| Corrected case | Elapsed | Readiness status | Actual curl / interval calls | Settlement and state | Inner outcomes |
| --- | ---: | ---: | ---: | --- | --- |
|ready-first|963.68ms|0|1 / 0|closed; verified-candidate|verified|
|failed-candidate|39063.30ms|1|60 / 59|closed; verified-candidate|verified|

Corrected failed-minus-ready:38099.62ms. The status proof independently verified the two app-port
helper successes and every real supervised curl/interval result in exact order. Thus the
expected readiness1 is accompanied by60 actual supervised curl1 results and59 interval0
results, rather than a hidden timeout or other failure. This supports a substantial~38.1s
additional cost for the full locally supervised failed-readiness path. It does not isolate all
overhead to one helper, establish native end-to-end success, or clear the original120s gate.

Exact corrected installed bundle:
`e20fcdb05fece3d29317ee6765b21cabe3dd5dc3b88f36100532d275810057fc`.
Node remains `v22.23.1`,124835376bytes,
`93956de2e59480474a7b46571da1651180b1a050cdf32641ebec4ce6e478e068`.
Reported common/runtime-authority/command-supervisor source digests remain respectively
`17bc4b780913d632bff2b814c514ad4c82d70d95a3d282592c4edfb62aefaaa3`,
`daed4f7d3d309a848d20b803a85890bceccd774d782f702f63499db1601600bd`,
`f2c667f41623e99fad6559a7322090a5d961e46d8a473b7e4c7f659b226bfbd7`.
All15 source-identical helpers and the complete installed generation again verified. The
current corrected module/test hashes are exactly the two frozen hashes immediately above;
no source changes followed the root run. The combined Linux command documented above is the
fixed reproduction command for these corrected sources.

Root independently recorded corrected Linux10/10pass (715.884457ms), Windows10/10pass
(1365.6756ms), scoped lint for both new `.mjs` files passing, and secret checks passing
(1590tracked/27explicit/1594unique/848DockerCOPY). SPEC re-review has0 findings; Standards
re-review remains pending at this handoff. The three measurement checkboxes are now restored.
Root owns the remaining review/checkpoint/commit checkbox and final tracker status. No commit,
push, production optimization, altered production deadline or release clearance was performed
or claimed by this ticket agent.

### Root final gate and frozen control repeat

Both final independent reviews now report0findings (SPEC and Standards), including the inner
status correction. Root reread the full sources and final correction. A second corrected root
measurement (session21016, exited0) emitted both exact source SHA256 values before invoking
the fixed diagnostic: ready969.09ms and failed38418.00ms, delta37448.91ms. Actual1/0 and60/59
calls, every inner status, closed children and candidate state verified again. Installed bundle
a238c7c7c9be5e25ad457727714af41fd070cfdf59dce35c8a5c400a665d37ce; the unchanged runtime/source
digests match the preceding table. Per-fixture binding explains the different bundle digest.
The combined evidence supports~38–39s for this local failed-readiness loop, not an optimization
or native barrier pass. The exact control command is the documented Docker command with
sha256sum of both new sources before the final fixed diagnostic invocation; tests were already
independently run in session49856. No source edits followed the afcf/d9bc freeze.

Root lint/check573JS165handlers106names pass (session63019closed0), plus scopedmjslint2 and
Windows10/10/Linux10/10/secrets as above. Prior fullWindows23 and canonical native CI remain
the applicable whole-suite evidence: the former has the documented environment-only refusal,
the latter still fails original timing. This diagnostic changes no default-suite source/tests.
One scoped local commit is the completion checkpoint; publication and timing repair are separate.
