# 35 — Repair the confirmed staging controller lifecycle failure

Status: in-progress
Blocked by: None — ticket34 native15 and canonical CI139 first-cause evidence captured on9bfaf7d; final local/full/native verification of35 is underway.
Spec: .scratch/staging-v4-cutover/spec.md#owner-approved-controller-disposal-repair--2026-09-06

## What to build

Repair the specific cause confirmed by ticket34's actual native run. The existing owner
approval covers production-helper repair locally and in CI; no additional internal-step
approval is required. It does not authorize live server changes or deployment.

Native15 fulljob101496645993 on9bfaf7d now confirms the1025-command capacity mechanism:
three original disposal causes point to `posix-session-supervisor.js:2266:11`, which in the
exact published source throws `POSIX session tombstone reservation namespace is exhausted`.
Recovery exits125/no signal at167494ms, phaseup-complete/count1/treepresent, stderr2480bytes.
The unchanged full scenario fails1/1 after577254ms; deploy and rollback complete first.
Repair this accumulation at the genuine maintenance/retirement boundary. Do not enlarge
limits, forward maintenance capabilities blindly, or treat absence alone as reclamation authority.

## Boundaries and ownership

- One fresh implementation worker owns the smallest implicated existing helper boundary,
  its additive public-behavior regression and focused evidence. Confirm exact files at claim.
- Root owns specification/checkpoint/PROGRESS, independent reviews, full frozen gate and
  already-authorized branch publication. Preserve unrelated tracked/untracked work.
- Preserve session absence, root/source/claim identity, no-replace publication, durability,
  recovery handoff, quota/concurrency protections and the genuine quiescent maintenance lease.
- Session absence alone is not permission to reclaim retained recovery evidence. No pathname
  cleanup, fabricated authority, concurrent root sweep or inherited secret logging.
- No new timers, weakened/skipped tests, retries to manufacture green, dependency changes,
  archive packaging, live connections, helper installation, recovery or deploy.

## Definition of Done

- [x] Native first cause and relevant confirmed throw site from34 are recorded at claim.
- [x] A minimized real public-API/CLI regression reaches that same cause and is RED before repair.
- [x] Smallest cause-backed repair makes the regression GREEN without internal-controller mocks.
- [x] Existing conflicting/foreign/ABA/unproven-state protection and recovery evidence tests pass.
- [x] Independent Standards and Spec reviews pass on the frozen candidate.
- [x] Mandatory pinned lint/check/test passes before the single scoped commit; full Windows
  process tests use approved outside-restriction execution, not the known taskkill restriction.
- [ ] Unchanged actual native scenario and canonical CI pass, including stages reached only
  after the unit gate; logs and exact candidate SHA distinguish acceptance from diagnostics.
- [ ] Remaining owner deployment and real-user acceptance work is explicitly handed off.

## Comments

Created from evidence-led decomposition of ticket34. This is not an additional product feature
or an expansion of the owner's permission. Do not claim launch readiness from this ticket alone.

### Implementation claim and minimized RED — 2026-09-06

Worker controller_lifecycle35 claims `scripts/staging-command-supervisor.js`,
`scripts/staging-transaction-supervisor.js`, `scripts/posix-session-supervisor.js`,
and additive `test/staging-controller-lifecycle.test.js`. Baseline helper sources remain
9bfaf7d7d7221753d6e0fcd18d32967295d99040 at RED. No commit, publication, full suite or live action.

The real test copies unchanged helper modules into a private generation, acquires an actual
fd8 flock in a Python process that execs Node (preserving its live kernel holder PID), runs
two public transactions and finite real supervised commands. One actual completed command's
retained payload supplies a bounded pre-existing filesystem replay of1023 occupied slots;
every replayed payload binds its actual inode and is validated by the public retirement
cleanup API without maintenance authority. No internal controller, verifier, lease or
filesystem operation is mocked. First transaction succeeds; second reaches the same original
`POSIX session tombstone reservation namespace is exhausted` throw at2266:11, exits125,
and fails the required status0 assertion. Test duration4997.719735ms, runner5151.927178ms.

Exact RED command (PowerShell, approved outside restriction):

```powershell
docker run --rm --network none --user 1000:1000 --init --mount 'type=bind,source=C:/Users/Ригер/Desktop/Repetotor/Приложение репетитор/server,target=/repo,readonly' --mount 'type=bind,source=C:/Users/4FE4~1/AppData/Local/Temp/easyboost-ci124-linux-runtime-08f4c66031ef4de6ab02c402b93fd3d6/node,target=/runtime/node,readonly' --env PATH=/runtime:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin --env BASH_ENV= --env ENV= --workdir /repo --entrypoint /usr/bin/timeout 44f22c911346 45 /runtime/node --test test/staging-controller-lifecycle.test.js
```

Linux Node22.23.1 is diagnostic only, not the pinned native acceptance runtime. A preliminary
read-only-container/tmpfs attempt encountered a different baseline deadline fingerprint
refusal: tmpfs changes directory.size when a retirement claim is added. That attempt is
NOT the target RED. Temporary diagnostic logging in the disposable fixture copy was removed;
the target RED uses unchanged modules and disposable container overlay storage, with offline
networking and read-only repository/runtime mounts. The actual full native test is unchanged.

### Root-approved causal design boundary before implementation

Readonly contract inspection and worker agree: installed fd8 does not survive transaction
SIGKILL in the outer wrapper, so its reacquisition alone does not prove old leaf writers absent.
Do not sweep at entry, even with an installation-scoped root. Scope new leaf-command storage to
the existing outer transaction identity, route only non-authorizing root metadata to leaf CLI,
and reclaim only at proven whole-operation settlement using genuine maintenance. Preserve
abandoned roots, explicit legacy recovery authority, no-replace/durability and fixed quotas.
Root updated the corresponding spec decision. Worker claims exact source/test paths and adds
RED/GREEN evidence below. No extra product feature or broad supervisor redesign is approved.

### Worker implementation and focused evidence — 2026-09-06

The candidate routes ordinary installed command CLI controls to a deterministic sibling root
bound by exact path/dev/ino in the existing outer control.json. It forwards no maintenance
capability. A genuine fd8 maintenance closure binds/reclaims that root only after outer
wrapper close, writer egress, session absence and successful DISARM; no entry sweep runs.
Explicit recovery preserves the outer handoffs while recovering each retained leaf through
its own existing session-absence/recovery protocol, then uses an additive completed-retirements-only
sweep. A private optional original leaf recovery key is hash-checked against its directory;
legacy no-routing control records remain accepted. Unknown files, replaced roots and lost
binding records fail closed. No quota, production timer, dependency or full-native-test changes.

Additional causal regressions:

- Deleted control.json binding after a real leaf CLI command: normal completion retained
  the operation, but explicit recovery incorrectly returned0 before the no-legacy-downgrade
  guard. RED827.007ms, GREEN737.440ms. Both original outer identities and leaf payload stay
  retained after the guard.
- Pre-existing nonempty unbound deterministic root: a genuine foreign completed retirement
  was incorrectly adopted into a newly published outer binding even though creation failed.
  RED267.063449ms, GREEN207.362093ms after refusing before binding publication and retaining
  exact root validation around publication.
- The independent real crash diagnostic first failed its own overlap precondition (old
  controller had already exited); that attempt is NOT a passing isolation result. The next
  attempt established overlap and exposed a real recovery latch for unretired leaf startup
  evidence. After the narrow explicit-leaf recovery integration, root's diagnostic03 used
  the actual default runSupervisedCommand route: PASS1575ms, next transaction0, distinct
  roots, old root/claim byte+inode snapshot unchanged while old controller and target live,
  six captured identities absent after resumption, and explicit recovery0 with empty leafroot.
  Diagnostic03 source hashes were POSIXd029a8028c438e743f361de48c8b0f83dcedd70064dd1c6f6b388277401c9718,
  command52e2501d0cbb679415867c2084bfc95880ba8687b616a803e9658d783e1cdb8e,
  transactione49cfb83b8bb7495f094b07160ebb8552b6dc482517162734a6ba82fcd141e71.
  It is independent diagnostic evidence, not final native acceptance.
- The additive permanent crash regression uses the actual command CLI, genuine fd8 holder,
  exact captured PID/start-time signals, real SIGSTOP/SIGKILL overlap, public leaf absence
  inspection, and existing explicit transaction recovery. It passed1535.472952ms individually.
- Public durable reserved-deadline recovery exercises the legacy early-deadline branch and
  scoped leaf reclamation, PASS376.895429ms. This was postpatch positive coverage, not a claimed
  causal RED. A subsequently added refusal variant produced RED644.104001ms: after its deadline
  is already retired, a leaf refusal still reports a non-null deadline path. That narrow
  authority-report correction is pending the current review freeze.

Exact focused Linux command (all seven tests, disposable offline overlay; diagnostic Node22.23.1):

```powershell
docker run --rm --network none --user 1000:1000 --init --mount 'type=bind,source=C:/Users/Ригер/Desktop/Repetotor/Приложение репетитор/server,target=/repo,readonly' --mount 'type=bind,source=C:/Users/4FE4~1/AppData/Local/Temp/easyboost-ci124-linux-runtime-08f4c66031ef4de6ab02c402b93fd3d6/node,target=/runtime/node,readonly' --env PATH=/runtime:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin --env BASH_ENV= --env ENV= --workdir /repo --entrypoint /usr/bin/timeout 44f22c911346 90 /runtime/node --test test/staging-controller-lifecycle.test.js
```

Individual edge RED/GREEN commands use that same container/runtime/mount/environment command,
replace90 with30, and insert `--test-name-pattern 'deleting the recorded'`,
`--test-name-pattern 'a new outer control'`, or `--test-name-pattern 'a resumed reserved'`
between `--test` and the test path. The individual real CLI crash command uses45 and
`--test-name-pattern 'a crashed transaction'`.

The seven-test snapshot passed7/7, no skips,30752.218466ms: capacity25885.779983ms;
real CLI crash1654.544686ms; explicit recovery877.951158ms; binding-loss832.899095ms;
unbound-root200.287005ms; reserved-deadline351.180461ms; unknown/ABA809.738825ms.
Exact raw SHA256 snapshot (the later deferred-refusal test change is NOT in this passing hash):

| File | SHA256 |
| --- | --- |
| scripts/posix-session-supervisor.js | 94d883e576b67dffe0ba01f10ad5387c99006e698a14cbaaed805abb4f231a06 |
| scripts/staging-command-supervisor.js | 52e2501d0cbb679415867c2084bfc95880ba8687b616a803e9658d783e1cdb8e |
| scripts/staging-transaction-supervisor.js | e76a27fb1b0405c3e5640fd54fae4c75cabf6b4541a665f0e26ca1aaa92191ed |
| test/staging-controller-lifecycle.test.js | d7b4f020867bef46c51754100d8fae729045185c99031a2d2df2400f323a494b |

Focused Windows command, approved owned process teardown, PASS exit0 on the same helper snapshot:

```powershell
$controllerTestPath = [Environment]::GetEnvironmentVariable('Path')
Remove-Item Env:Path
$env:PATH='C:/Users/4FE4~1/AppData/Local/Temp/node-v22.23.2-win-x64;'+$controllerTestPath
& 'C:/Users/4FE4~1/AppData/Local/Temp/node-v22.23.2-win-x64/node.exe' --test --test-reporter dot test/release-command-supervisor.test.js test/staging-command-supervisor.test.js test/staging-transaction-supervisor.test.js test/staging-quiescent-maintenance.test.js
```

These four unchanged existing test files contain219 cases (earlier TAP run209pass/10platform
skips/0fail); current rerun used the dot reporter and exited0. Scoped ESLint on the three helpers
and additive test passed. Pinned check-syntax passed575 JavaScript files; inline-handler check
passed165 handlers/106 names. `git diff --check` passed, with only standard LF/CRLF warnings.
No full suite, commit, publication or live action was performed by this worker.

The optional bounded real-command diagnostic sets
`EASYBOOST_TEST_CONTROLLER_REAL_COMMANDS=342`, uses the same offline container with outer
timeout540 and the capacity test-name pattern. It ran1026 actual supervised commands across
two operations (342 then684; neither operation exceeds1024), PASS311482.537ms test /
311645.319ms runner. This ran on the earlier copied implementation snapshot before the later
binding and crash-recovery edges, and is NOT final frozen-candidate acceptance. The historical
single unmaintained1025-command loop remains expected fail-closed; no quota was enlarged.

Remaining limits under review: completed operation roots are intentionally left empty and
reused for the same deterministic key; distinct operation keys retain distinct empty roots.
An earliest leaf-constructor crash before control.json/key publication can retain a genuine
empty/unpublished prefix whose original key is not discoverable. The current implementation
refuses rather than inventing ownership; this case is not covered by the READY-stage positive
crash result. Final review/freeze and unchanged exact native/canonical CI acceptance remain
root-owned and pending. Owner deployment and real-user acceptance remain separate.

### Combined review corrections and final worker freeze — 2026-09-06

The first frozen review pass returned Standards0hard/0heuristic and one SpecP1: a retained
reservation-only leaf retirement could be moved into a newly allocated slot before its
original reservation was replayed. The added real public-boundary regression creates the
actual source/claim/reservation, then fails only the external no-replace helper using the
real `/usr/bin/false` process. RED569.905319ms: explicit recovery125 instead of0. No internal
controller, filesystem or lease mock is used. After the correction it passed611.058795ms.

Explicit leaf recovery now preflights all root entries and source controls before mutation:
exact retirement slots only, known directory records, hash-bound original keys, allowed
record names and unchanged durable claim fingerprints. A reservation-only source must
match its original device/inode and byte/entry accounting. The existing exact retirement
cleanup API replays that original durable reservation before any new recovery-baton adoption;
the already-retired source is then excluded from generic leaf recovery. Unreserved leaves
still require their own existing absence/recovery proof. A foreign injected file prevents
even partial reservation replay; the test compares the entire leafroot byte/inode snapshot.

The other correction changes only error-role reporting in the historical early-deadline
branch: once deadline retirement completed, a later leaf refusal emits a null deadline
directory and keeps the live session handoff. The new public refusal assertion was RED
644.104001ms before this correction, then the success/refusal pair passed582.107552ms.
The original legacy early-deadline ordering is unchanged.

The final worker snapshot is frozen; no more source/test edits are planned:

| File | Raw SHA256 |
| --- | --- |
| scripts/posix-session-supervisor.js | e26df040275c368e82a255d011270a56a8a41d88b3fd805b1ef6726cee961a45 |
| scripts/staging-command-supervisor.js | 52e2501d0cbb679415867c2084bfc95880ba8687b616a803e9658d783e1cdb8e |
| scripts/staging-transaction-supervisor.js | 7507acdc051d0ca8a1665852b1c6e278d6dcf01efdc820e4ac766e3492764711 |
| test/staging-controller-lifecycle.test.js | 51c696f96767eb6fbb9b67bf8031d096c70a8f10c432ddedec62645e1d9d30e6 |

Same exact Linux command above (`timeout90`, unfiltered additive file) passed8/8, no skips,
53086.43316ms. Per-test milliseconds: capacity47898.72789; real CLI crash1527.223556;
completed recovery698.160318; original reservation plus foreign preflight659.412513;
binding loss687.576698; unbound root170.182585; reserved deadline success/refusal548.078027;
unknown/ABA756.70961. The reserved-slot individual command uses the same container command
with timeout30 and `--test-name-pattern 'original reserved slot'`.

The same pinned four-file Windows command passed again (exit0, dot reporter). Scoped ESLint
passed on all four frozen files. Final pinned `node --check` passed for the changed POSIX,
transaction and additive-test files; preceding whole check-syntax575 and inline165/106 pass
remain recorded above. Final `git diff --check` passed. Worker sessions18055 and90936 finished;
no worker test remains running. Root was notified to start its final1026 real-command run,
changed-hunk re-review and mandatory frozen gates only after this focused run completed.

The previously stated earliest unpublished/no-key prefix and empty-root retention limits
remain explicit; no unknown-prefix deletion or invented recovery key was added. This is a
bounded confirmed lifecycle repair, not a claim that every conceivable crash prefix now
recovers automatically. Final native/canonical CI and deployment readiness are not claimed.

### Final independent reviews — root verification

Both readonly changed-hunk re-reviews preserve the exact final e26/52/7507/51c source/test
hashes above (diagnostic f7c726bba7570b1b889e826e89c6016f24b52147e3be1bddaf599ec5a809d499).
Standards:0 hard violations/0 actionable heuristic findings. Spec:0 remaining findings,
previous exact-reservation P1 resolved. The already-retired deadline now reports truthful
absence, and earliest unpublished/keyless-prefix limitation is explicit rather than claimed
automatic recovery. This review result does not substitute for the running long diagnostic
or mandatory full behavioral/native/canonical gates. No commit or deployment clearance yet.

### Final root gates — 2026-09-06

The final frozen 1026-real-command run passed: 342 + 684 actual commands, one selected test,
1 pass / 0 fail / 0 skip, 282491.355549 ms test / 282655.620944 ms runner. This uses the
recorded offline cached Linux Node22.23.1 runtime and is not native22.23.2 CI acceptance.

Mandatory pinned Windows Node22.23.2 gate `20260906-lifecycle35-final` completed with exit0:
lint 12930 ms; check 27516 ms (575 JavaScript files, 165 handlers / 106 names); full unit
3326 tests / 3189 pass / 137 environment-platform skips / 0 fail / 0 cancelled / 0 todo,
4101647.783 ms TAP / 4102042 ms unit-stage wall time. All frozen inputs remained unchanged
after each stage. Owned runner session53450 is closed. The full Windows gate was not waived.

Final independent review hashes remain as recorded above; the exact 12-path manifest covers
all 9 tracked modifications plus 3 new files, with an empty index before publication and
unrelated untracked work excluded. Candidate secret scan passed 1608 unique files, including
1605 tracked + 12 explicit candidate files and 848 Docker COPY inputs; diff-check passed.
Root proceeds to the already-authorized branch publication and actual native/full canonical
CI. No replacement archive, server action, live recovery or deployment is implied by this gate.
