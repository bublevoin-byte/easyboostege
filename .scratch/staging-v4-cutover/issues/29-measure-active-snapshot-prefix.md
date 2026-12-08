# 29 — Measure repeated active-snapshot file-prefix cost

Status: done
Blocked by: 28 — completed local measurement; no dependency on its publication.
Spec: .scratch/staging-v4-cutover/spec.md#measure-the-repeated-active-snapshot-file-prefix

## What to build

A fixed local measurement of the full existing active-snapshot verifier and its ordered file-only
prefix, with exact source/provenance and synthetic-state proof, followed by a bounded next
composition proposal if the measured cost warrants it. No production optimization in this slice.

## Boundaries

- Baseline76c02f2f02586f2f352328f99fd93f73ec6eefbe; production common17bc4b78 unchanged.
- Existing ci126 candidate fixture and ci137/ci131 installed descriptor bootstrap are prior art.
- Three full and three prefix measurements; exact real functions/order, all statuses retained.
- Capture runtime/store/PostgreSQL authority outside timing; source-identical15helpers+binding.
- Source-check exact prefix before Compose/Docker; don't assume manual copied snippets match.
- Minimal environment, synthetic fake Docker/readiness only, candidate before/after verification.
- Fixed no-argument CLI and bounded rows/lifetime/private errors; no uncertain fixture deletion.
- No production/default tests/workflows, hash cache, lower guards or higher original120s limit.
- Root owns spec/PROGRESS/checkpoint/reviews/commit/native; worker owns only files below.

## Files

- `.scratch/staging-v4-cutover/debug/ci138-snapshot-timing.mjs` — new small fixed diagnostic.
- `.scratch/staging-v4-cutover/debug/ci138-snapshot-timing.test.mjs` — new finite contracts.
- This issue — exact evidence, source hashes and next proposal.

## Definition of Done

- [x] Finite CLI/result failures observed RED then GREEN, original tests untouched.
- [x] Full snapshot and exact file-prefix timing measured three times each on real installed chain.
- [x] Synthetic candidate/archive/metadata preserved; complete child outcomes proven.
- [x] Windows/Linux focused checks, source provenance and limits recorded.
- [x] Concrete bounded next composition proposal justified by measurements, or rejected honestly.
- [x] Root reviews/checkpoint/local commit; no readiness or deployment clearance claim.

## Ranked hypotheses

1. Repeated pure-file subprocess admissions cost enough to compose: measured prefix is substantial.
2. External Docker/readiness dominates instead: full snapshot greatly exceeds the measured prefix.
3. Fixture setup/proof contaminates timing: explicit timestamps and exact source split expose it.

Readiness ticket28 corrected measurements38.4–39.1s vs~0.97s; native10 full rollback112.6s passes,
then recovery120.0s fails; separate recovery finalState verified-current onlyat263.0s. The next
optimization must not claim those delays fixed without a genuine unchanged native pass.

## Implementation and accepted measurement — 2026-09-06

Only the two diagnostic modules and this issue changed in the worker's scope. The fixed CLI
accepts no arguments and refuses non-Linux execution before fixture creation. The measurement
uses the ci126 candidate fixture, ci137 immediate fake readiness commands, and an independently
installed descriptor-backed Node/supervisor chain. All15 production helper files are byte-identical;
the sixteenth helper is verified against exactly one existing trusted-command-directory binding.
The original helper source closure is verified again before and after each three-iteration case.

The file prefix is extracted from the installed `verify_active_snapshot` source and compared
with its exact expected declaration/body up to `compose_file=...`. Only its function name and
closing brace are new. It therefore calls the same real functions, in the same order, retaining
all shell comparisons and `return 1` boundaries. The full case invokes the unchanged function.
Runtime, active/transaction marker, release-store and PostgreSQL authority capture precede the
timestamps in each separately supervised case. No actual flock, transaction, deploy or rollback
is entered. The synthetic Docker/readiness commands have no network and return immediately.

One private observation adapter calls the exact original `run_bounded` declaration/body once
with unchanged arguments, records a static operation label and actual return status, and returns
the same status. This adds one shell wrapper and one builtin append per measured child; its
cost is included. All27 completions per full snapshot and all6 per prefix must succeed. The
sequence verifier accepts either completion order only within each of the three real pipeline
pairs. Every other stage and every iteration retain exact ordering. Full snapshots also require
three actual correctly shaped first-attempt curl calls across their three iterations; prefixes
require zero. Counts alone do not qualify a failed or timed-out command as successful.

`verifyFixture` checks candidate tree bytes, marker, both retained archive/checksum pairs,
protected permissions, backup, image/container state and absence of transaction/temporary-release
residue before and after. A separate fixed inventory also compares device/inode, mode, owner,
link count, size, mtime and ctime before and after for active payload/protected entries, retained
pairs, both input archives and fake image/container state. Captures, state checks and source
proof are outside reported timing. No private paths, arguments, records, command streams or
error text are emitted by the CLI.

### Finite RED/GREEN evidence

The pre-agreed public seams are result/CLI, finite child settlement, reporting, installed-source
prefix selection and the observation adapter. Pinned Windows command:

```powershell
& 'C:\Users\4FE4~1\AppData\Local\Temp\node-v22.23.2-win-x64\node.exe' --test '.scratch/staging-v4-cutover/debug/ci138-snapshot-timing.test.mjs'
```

The initial result test failed RED with the missing module, then passed1/1. The next real finite
result test failed RED with `Missing expected exception` on an incomplete two-row sequence,
then passed2/2 after exact sequence/settlement/bound checks. Full-snapshot contracts then failed
RED because only prefix was supported, and passed3/3 with exact27-command settlement and inner
failure priority. CLI/report/wait contracts and source/observer contracts each failed RED on
their missing exports before implementation. They then passed8/8.

One initial real-container run exited1 at `full` and supplied no accepted timings. Inspection
found an observer label using the wrong Compose helper filename. A real finite Bash contract
for the actual `verify-staging-compose.js` command reproduced RED: `other` instead of
`compose-contract` (7pass/1fail). The label correction passed8/8. The final source was then
frozen and all accepted measurements below reran against that corrected observer. No old test
or assertion was removed or weakened to obtain these results.

Final worker Windows8/8:1190.7241ms. Final cached Linux8/8:644.085887ms. Both module syntax checks,
explicit scoped ESLint (`--no-ignore` for the two `.mjs` files) and `git diff --check` passed.
Cases cover missing/extra/reordered rows, wrong cases/statuses, malformed/excessive observations,
missing/extra/misordered supervised results, actual child23, inner23/124 folded into outer1,
signals/incomplete settlement, stderr/private payload rejection, preserved literal arguments,
and reporting failure that cannot erase the original failure. Row validation precedes output.
The finite deadline test waits for its naturally exiting child after timeout and sends no signal.

### Actual six measurements

Corrected cached-container session97771 ended0. The same command first ran Linux8/8 and printed
both frozen diagnostic SHA256 values, then invoked the fixed no-argument measurement:

| Case | Iteration | Elapsed ms | Child status | Verified supervised completions | First-ready curl calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| full | 1 | 8380.36 | 0 | 27 | 1 |
| full | 2 | 8109.42 | 0 | 27 | 1 |
| full | 3 | 8071.46 | 0 | 27 | 1 |
| prefix | 1 | 2134.22 | 0 | 6 | 0 |
| prefix | 2 | 2065.53 | 0 | 6 | 0 |
| prefix | 3 | 2094.47 | 0 | 6 | 0 |

All children fully settled; state and protected metadata remained verified candidate. Full and
prefix are separately timed invocations, not additive components or native hardware predictions.
The measured file prefix costs about2.1s against about8.1s for a full snapshot on this fixture.
This supports a bounded file-check composition experiment; it does not identify all pre-up
delay, measure achievable savings, or clear any original120s native barrier.

Reproduction from the repository working directory, using the already cached image/runtime:

```powershell
docker --context desktop-linux run --rm --pull=never --network none --read-only --user 1000:1000 --tmpfs /tmp:rw,exec,mode=1777,size=512m --mount 'type=bind,source=C:\Users\Ригер\Desktop\Repetotor\Приложение репетитор\server,target=/workspace,readonly' --mount 'type=bind,source=C:\Users\4FE4~1\AppData\Local\Temp\easyboost-ci124-linux-runtime-08f4c66031ef4de6ab02c402b93fd3d6,target=/runtime,readonly' --workdir /workspace 44f22c911346 /bin/bash --noprofile --norc -c 'set -eu; cp /runtime/node /tmp/node; chmod 755 /tmp/node; /tmp/node --test .scratch/staging-v4-cutover/debug/ci138-snapshot-timing.test.mjs; sha256sum .scratch/staging-v4-cutover/debug/ci138-snapshot-timing.mjs .scratch/staging-v4-cutover/debug/ci138-snapshot-timing.test.mjs; exec /usr/bin/timeout --signal=KILL 450 /tmp/node .scratch/staging-v4-cutover/debug/ci138-snapshot-timing.mjs'
```

The component supervisor is bounded180s per case; the whole CLI has420s and the enclosing
container450s. These are diagnostic lifetime limits only. Original production60s checks and
all default120s assertions remain unchanged. Output is at most8 rows of2048bytes; each private
status observation is bounded4096bytes. The input Node copy is retired only after the installer
fully settles and inode/ownership/hash independence is verified. Benchmark fixture cleanup is
solely disposable container retirement; no guessed-PID signal or uncertain directory deletion.
Docker context access required the normal sandbox escalation to read existing local metadata;
the approved container command had no network, pull, host writes or deployment.

### Frozen provenance

| Item | Exact identity |
| --- | --- |
| Git baseline | `76c02f2f02586f2f352328f99fd93f73ec6eefbe` |
| ci138 module | `44b60b7956a622bd9105db4e8598742515fb2abc12dc8d191f6ae41a7af81ea1` |
| ci138 tests | `0a556779a2c7e93b6acd7837af186bd152cce5e4cd5abee69a94d948c142f21f` |
| Linux Node | `v22.23.1`,124835376bytes,`93956de2e59480474a7b46571da1651180b1a050cdf32641ebec4ce6e478e068` |
| Cached image | `sha256:44f22c911346d64eb74edc2af1355825d17d70d91c4fb30294581596293b2360` |
| Installed fixture bundle | `38b024fe656b96e71c54dde7f5567ade3900f58d3b62bde8d7e69baf497c1af4` |
| Extracted prefix declaration/body | `080a820e3de32569158606071bf7fa900147d215bf32bbcf650bab622ed71a32` |
| Ordered original-source closure | `2aade2a05ac29f21afe88968d6ccedc239915d9246d5bbf3fdf764e9858269ab` |

The installed bundle digest includes the private fixture's exact trusted-command binding and
will differ in another fixture. The original-source closure is SHA256 of the ordered JSON
filename-to-digest map in `HELPER_BUNDLE_FILES` order. All source members were frozen as follows:

| Source helper | SHA256 |
| --- | --- |
| posix-session-supervisor.js | `f486eeed31ca1ea1f167a1b6b446a2ebad79e78f95fe28ad2405dc0810c17237` |
| staging-bounded-stream.js | `fdbe37a59f955e7853196e2788c7a1e1c4a87c47e1d7329cf370d9518c68034b` |
| staging-command-supervisor.js | `f2c667f41623e99fad6559a7322090a5d961e46d8a473b7e4c7f659b226bfbd7` |
| staging-cutover-host-lock.js | `2c7563a0e25a7b25a2dee471998c0c9c6e268a76b886b28d7c69b05429f3c065` |
| staging-cutover.sh | `8ea50b1ccb435638a89530d1a7c264d3746b4494a763b7c646dc2778e5c662f3` |
| staging-deadline-control.js | `263e046b960e6f48ee31327467fe006c61f9abf0075f9700e20b74836a654c50` |
| staging-deploy.sh | `7a0e252e021ddb13e5e7614a3347ab37b567fd384216e8a8b15a44bac94ef2e7` |
| staging-helper-bundle.js | `77ce7a19d40b5fee568764cda71215608bfd9bf724d2be85673068ac5961f6d8` |
| staging-quiescent-maintenance.js | `e31dc9c405e5c63aed22d857fb21f50519ab1a802dfa1eb6aa3bf6f821d8a75d` |
| staging-release-archive.js | `c5b526146b88ff2eb9b94922dee0d685944680877312061be11c033df1d41b4c` |
| staging-release-common.sh | `17bc4b780913d632bff2b814c514ad4c82d70d95a3d282592c4edfb62aefaaa3` |
| staging-restart-app.sh | `70359598c5ad30eafc583252b95f32f7aa7830ec30f9d159d8e723d10d2d6b99` |
| staging-rollback.sh | `85aeff1f0d81b575e9b7a78d767539b66291f89e93f51988d77ea9eded2fe153` |
| staging-runtime-authority.js | `daed4f7d3d309a848d20b803a85890bceccd774d782f702f63499db1601600bd` |
| staging-transaction-supervisor.js | `36be2b0ff447a4648357667438cad6b4df37426b5d342c390dd42682b3666e16` |
| verify-staging-compose.js | `d5852d3982be6124f4eeab4576bd62e3893bd276aa3efa05700f2ba6cf115e90` |

### Smallest concrete next composition proposal — not implemented

Keep `reverify_compose_authority` and `reverify_release_store_identity` as they are. They both
set the shell's `authority_violation` on failure, which affects recovery ownership. Combining
all six commands would require preserving the failure phase even under supervisor timeout;
the current measurement does not justify adding a broader failure-phase protocol.

Instead, propose one fixed `verify-active-release-files` operation for the remaining four
admissions in this measured prefix, in exactly this order:

1. Read the real canonical active marker with `readCanonicalShaFile`, then compare expected SHA.
2. Verify the retained release archive/sidecar pair with the existing real primitive, including
   its metadata, content digest and archive inspection; retain the active role and exact paths.
3. Hash the independently supplied expected archive again and compare its SHA; do not reuse
   the retained-pair digest or cache content merely because the path/digest was seen earlier.
4. Run the real `verifyReleaseTree` against the active app tree and expected archive.

This fixed composition would reduce six supervised admissions to three while leaving every
logical check and both authority-setting boundaries present. Its arguments would describe only
the fixed app/store/expected-SHA/expected-archive relationship, with no arbitrary command list,
environment passthrough or general batching framework. All four current tail failures already
map to1 without setting `authority_violation`; the caller must preserve that behavior and the
existing command/supervisor bound. File primitives must still perform all their own fresh
reads, metadata checks and archive validation. Compose, Docker, PostgreSQL and readiness remain
after this file prefix with their existing order, arguments, attempts and authority checks.

Required RED/GREEN regressions before any production implementation: wrong/absent/malformed
marker; wrong expected SHA; unsafe retained archive/sidecar type, links, ownership, mode or
bytes; mismatching or changing independent archive; traversal/unsupported archive entries;
active-tree missing/extra/changed entries; and failures at each stage proving no later stage
or Docker/readiness side effect runs. Include original first-failure order, unchanged
`authority_violation`, ordinary1 versus supervised23/124/signal outcomes at their existing
caller mapping, rejected arity, output/report failure, and real installed descriptor/source
binding. Finite corruption tests must prove repeated checks re-read content after replacement,
without any hash cache. Re-run the same fixed component comparison and unchanged native tests
after implementation; no savings estimate or120s repair claim precedes those measurements.

The measured2.07–2.13s prefix makes that small composition worth evaluating. It does not measure
the isolated four-check tail or predict how much of its cost can be removed. If the required
order/status/security equivalence cannot be demonstrated, keep the existing implementation.

Root owns independent reviews, whole-repository checks, checkpoint, final status, commit/push
and native/public readiness evidence. No commit, production optimization or deployment was
performed by this worker; this issue remains in progress until root's completion checkpoint.

## Review correction — retain recognized failure before auxiliary validation

The independent SPEC review identified oneP2: strict parsing of the entire private trace
preceded extraction of its nonzero statuses. A settled outer1 with a complete `curl124` or
`curl23` observation could therefore degrade to generic1 when another trace line was malformed
or excessive. The new finite contract reproduced this first:8passed/1failed, because the
malformed-line assertion did not retain the observed status. No test was weakened.

The corrected result seam performs a failure-only scan of at most4096bytes before strict
validation. It recognizes only complete lines with the fixed observer's labels, iterations1–3
and canonical statuses1–255. It retains124 priority, otherwise the first recognizable nonzero.
Missing/malformed/extra/reordered/oversized data can still never produce success. The actual
private-file reader also reads at most4097bytes and checks the same bounded prefix for a known
failure before rejecting excessive content, so this priority is not confined to supplied test
strings. File type, ownership, mode, no-follow and inode checks still precede observation use;
valid results still require complete private-file metadata and exact shape/sequence proof.
No clocked Bash, installed bootstrap, production helper or measurement path was changed.

Added finite combinations cover23 and124 with malformed text before or after the valid line,
invalid status text, an incomplete final line, excessive arbitrary payload or repeated rows,
and conflicting23/124 observations. A failure beyond the bounded prefix cannot qualify the
oversized trace as success. The original8 contracts remain alongside the new ninth contract.

Final corrected Windows9/9 passed1193.2082ms; cached Linux9/9 passed732.821788ms. Scoped ESLint
for both `.mjs` files passed again. Root owns its independent final reviews and repository gates.

The corrected frozen hashes, superseding the two diagnostic hashes in the earlier table, are:

- Module: `bfc6cf8578733c6c6b52cb76ff2851d757759126a3098011d66d8b29fc606b5a`.
- Tests: `69769e4bc41ecf3b3150236060963f3e7cccb742f59c2a538fe9364e472ac96e`.

Before this correction, root independently repeated the original frozen measurement in
session72984, closed0: full8072.27/8002.97/8245.78ms and prefix2056.38/2103.87/2220.58ms,
Linux8/8 at736.58558ms. Its fixture bundle was
`58766d84f6affa6c7f625ea0fcde2823f52773c6e16ae7b96f577facb1ede4c6`.
Those earlier successful rows remain historical control evidence. A fresh measurement on the
corrected bfc6/6976 source pair follows; no production/source-closure hashes changed.

### Final corrected measurement and worker handoff

Session23685 printed the final bfc6/6976 hashes before invoking the fixed CLI, then closed0.
This is the final measurement for the reviewed implementation:

| Case | Iteration | Elapsed ms | Status | Verified supervised completions | First-ready curl calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| full | 1 | 9736.30 | 0 | 27 | 1 |
| full | 2 | 9160.98 | 0 | 27 | 1 |
| full | 3 | 8369.15 | 0 | 27 | 1 |
| prefix | 1 | 2056.47 | 0 | 6 | 0 |
| prefix | 2 | 2266.80 | 0 | 6 | 0 |
| prefix | 3 | 2368.81 | 0 | 6 | 0 |

Its installed fixture bundle is
`79024d2fa2249bda35bde9f7d15ade77842337f59119e2343d8b919664f68122`.
Node version/bytes/SHA, all original helper/source digests, prefix digest and source-closure
digest exactly match the earlier provenance table. All three full invocations independently
proved first-attempt readiness; all six invocations fully settled with successful exact inner
sequences and unchanged candidate/archive/protected metadata. Fixture retirement remained
the disposable container lifecycle. No code edit followed the final bfc6/6976 freeze.

The final command was the reproduction command above with the already completed test
invocation omitted: it copied only the cached Node to `/tmp`, printed both module hashes,
and ran the no-argument CLI under the same450s container bound. Final Linux9/9 was recorded
separately immediately before this measurement. Both syntax checks and diff whitespace check
also passed after the review correction.

The final observed range is2.06–2.37s for the prefix and8.37–9.74s for a full snapshot. Earlier
controls are retained without choosing the fastest run or subtracting separately measured
values. This variation does not establish a runtime regression or a native timing prediction.
It continues to support evaluating the fixed four-check tail composition proposed above,
with actual savings and unchanged security/status/native behavior still to be demonstrated.

Root reports the final SPEC review has0 remaining findings. Standards has0 hard violations
and1 nonblocking heuristic: a post-parse nonzero guard repeats the bounded failure scan for
valid traces. Root explicitly accepted retaining that diagnostic guard; it is not reported
as zero total review observations. Root will record the disposition and its independent gates.

Worker ownership is now released: the issue and two files are ready for root's final checkpoint
and commit. The final root-owned completion checkbox/status remain pending. No production,
default-suite, workflow, timeout or readiness-clearance changes were made by this worker.

## Root completion checkpoint — 2026-09-06

Final frozen source is bfc6/6976 above, with LF bytes confirmed before staging. Root read the
complete initial files and all corrected parser/private-reader/test sections; independently
ran Windows 9/9 (1279.0683ms) and scoped lint for both modules. Repository lint/check passed,
573 JavaScript files and 165 inline handlers / 106 names. Secret history passed 398 commits.
The pre-final candidate scan passed 1593 tracked + 30 explicit files / 1597 unique reads and
848 Docker COPY inputs; a final scan precedes the scoped commit.

Spec review: zero remaining findings, prior P2 corrected. Standards: zero documented violations
and one nonblocking duplication heuristic. The root accepts the explicit post-parse nonzero
guard in this diagnostic; no production code depends on this duplication. This disposition
does not combine the two review axes or claim zero total observations.

The existing full-suite evidence is retained because all production/default-test inputs are
unchanged: CI134 has 3197 pass / 1 original rollback timing failure / 65 skip; PostgreSQL 51/51.
Earlier full Windows23 and its restricted taskkill refusal remain recorded, not relabeled green.
Corrected real measurements are in the final table; previous runs remain historical controls.
This ticket is complete as a measured diagnostic and bounded proposal, not as a timing repair.
The current local commit contains only this ticket's two new modules, issue, spec and staging
PROGRESS. No push, packaging or server action is part of this completion.
