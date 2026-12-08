# Staging v4 cutover

## Post-reboot continuation — 2026-09-09

### Problem Statement

After the owner paid the VPS rental, access returned but the host had rebooted.
The old app and database are healthy and the persistent journal/typed guard and
bridge bytes survive. The accepted delivery profile intentionally refuses the
now-missing original volatile control roots. The user needs the same interrupted
metadata transition completed safely, then the already-built new app deployed.
Payment and health200 do not establish that metadata transition has finished.

### Solution

Add a separately reviewed, explicitly post-reboot continuation boundary, without
changing the accepted same-boot R2 contract. Use the original frozen command and
persistent transition evidence plus a positive different-boot proof; never
pretend replacement empty roots are the original recovered allocations.
First implement and test locally. No live use until acceptance and independent
review. Existing one-time deployment authority remains scoped to aisy.space,
preserving all data and unrelated sites; it does not waive these safety checks.

### User Stories

1. As the owner, I want the interrupted installation resumed after a verified
   reboot, so that a temporary billing outage does not require deleting data.
2. As the owner, I want the former release journal preserved until its exact
   transition finishes, so that no lock cleanup silently abandons work.
3. As the owner, I want the old working app and database unchanged during this
   metadata-only repair, so that existing services remain available.
4. As the operator, I want changed-boot evidence distinguished from a same-boot
   missing-root case, so that accidental removal cannot masquerade as recovery.
5. As the operator, I want the original command and archive bytes verified, so
   that alternate paths, inputs or helper generations cannot gain authority.
6. As the operator, I want live, foreign, ambiguous and partially prepared state
   to refuse before mutation, so that concurrent work is not overwritten.
7. As the owner, I want a durable, exact result and retained evidence, so that an
   SSH disconnect cannot be mistaken for completion or trigger a blind retry.
8. As the owner, I want the existing same-boot guards and tests preserved, so
   that supporting this host state does not weaken previous protections.

### Implementation Decisions

- Keep default recovery, same-boot adapter, old R2 capsule/profile and immutable
  installed generation unchanged. A new profile is explicitly a boot transition,
  not a recapture of the old profile's root or uploaded-file identities.
- The pinned prior owner must be bound to the unchanged persistent typed journal,
  original operation and prior boot. Prove the current kernel boot differs and
  remains the expected observed boot at every relevant continuation boundary.
- Positive read-only typed-chain verification and the real installed maintenance
  lease remain required. Every original claim must be dead; PID alone is not proof.
- Preserve the original complete nine-argument command, helper digest, all
  persistent pins, archive digest and historical modes. Archive byte restoration
  is distinct from identity restoration; never claim the old upload inode survived.
- New control namespace provisioning, if needed, belongs to an explicit durable
  boot-transition record with exact ownership, absence/no-clobber checks and
  refusal on foreign or ambiguous pre-existing state. It is not proof of old
  controller settlement. Do not invent alternate root paths or ignore old controls.
- Only the existing journaled cutover may adopt/finalize its typed guard. Do not
  call a generic cleanup, standalone acquire/release or production recovery as a
  substitute. Preserve real supervision and final pair/marker/runtime postchecks.
- Prefer the existing highest capsule/metadata-entry seam. No general retirement
  redesign, broad refactor or new product/auth/dependency behavior.

### Testing Decisions

One tracer-bullet regression through the actual verified delivery continuation
and supervised historical metadata entry: retained typed journal + known previous
boot + absent old volatile roots -> exact transition completes. Prove RED first
against the accepted R2 behavior; the live read-only prerequisite already fails
on changed /tmp device. Use real Linux maintenance/controller/cutover producers;
an injected kernel boot boundary must be labelled simulated, not a real VPS reboot.
Add same-boot missing-root, wrong boot, changed command/archive, live/mixed owner,
changed journal/persistent pin and foreign new namespace refusals at public seams.
No mocks of internal acceptance returning true, no weakened old refusal tests.
Mandatory lint/check/full tests and required CI before any runtime change is used
on the server. Separate final live acceptance from local fixture success.

### Out of Scope

No server reboot, lock/journal deletion, immutable-generation replacement,
unrelated site mutation, data migration, AI calls, dependency upgrades, DNS/VK
changes or live bootstrap during local implementation. Do not claim deploy ready
or pupil acceptance from this repair alone.

### Further Notes

#### Data-only OS-tool amendment — 2026-09-09

Fresh server verification found Ubuntu unattended security updates completed
at07:04:53, after the first postpayment observation. Package-manager evidence
attributes replacements of curl and Python to those completed updates; no
application, journal, guard, helper or private-Node authority change is inferred.
The old pins correctly refuse. Do not disable integrity checks or rewrite R2.

For this single delivery, preserve the original R2 approval/profile bytes and
prepare a separately named approval derivative. Its only semantic change may be
the exact verified `tools.curl` replacement inode and SHA256. Python is outside
that approval schema: its separately authenticated launcher pin must match the
verified updated interpreter. Record old/new package versions and identities,
prove package verification, and independently compare the complete derivative.
The new transition explicitly binds the derivative digest and a distinct unused
delivery root/unit. Its `approval.json` is therefore the reviewed derivative,
NOT the original R2 approval. All transaction/runtime/Node/directory pins and
original nine arguments remain unchanged. No mismatching preparation/unit may
be overwritten or cleaned. Frozen continuation runtime/tests are unchanged;
full local/CI and fresh exact live verification remain mandatory.

Read-only source of current state: postpayment receipt in this feature's artifacts.
Current accepted app source and CI remain cdf01bdf/CI150. New admission behavior is
not automatically accepted merely because that earlier source passed CI.

## Interrupted owner cutover postcheck — 2026-09-08

Owner completed accepted d7 helper installation, private backed-up environment
publication and two host parent directories. SSH closed during metadata cutover;
postcheck finds partial journaled bridge state, dead typed cutover owner and retained
launcher controls (target signal SIGPIPE). App/PG/volume remain unchanged healthy.
Do not replay owner-prepare, delete locks/journals, restart app, or call recovery on
speculation. Issue54 diagnosis confirmed the generic host-guard/typed-cutover
dispatch conflict in an isolated actual-branch RED. Owner's subsequent «делай»
authorizes the bounded local repair and real regressions below, not live execution.
Any eventual resume must retain original nine cutover arguments and complete the
launcher-control recovery before resuming the matching journaled operation. Owner
launch should be independent of the SSH terminal; existing systemd service mode was
read-only verified, but no unit/command has been created or launched. Prior handoff HOLD.

### Issue54 bounded repair — 2026-09-09

Repair the same protocol-dispatch mistake at control recovery and supervised
resumption. A typed guard is admissible only after a read-only positive proof of
its canonical owner/adoption chain, dead current owner, unchanged private paths,
canonical matching journal and exact original nine-argument cutover command.
The command must address staging-cutover.sh in the digest-named historical
generation of the same proven installed root. Filename alone, absent generic
association, or a caller-supplied protocol label is never sufficient authority.
Keep generic guard handling unchanged; reject mixed, foreign, live or ambiguous
state. Preserve all real session/deadline absence and completion proofs. Recovery
must leave typed guard and journal intact; only the existing cutover owner-adoption
path may resume them. Read-only validation must not settle adoption publications.

Use real Linux installed-maintenance fd8, controller/session/deadline and typed
guard producers for regressions. A supervised failing fixture with retained real
controls is sufficient to prove dispatch; do not claim it reproduces the unknown
cause of the SSH disconnect. Prove subsequent supervised entry reaches actual
typed adoption, with original arguments unchanged, and add refusal cases.

Delivery look-ahead: ordinary installation correctly refuses an active journal,
and the old installed launcher also misdispatches typed guards on a new run.
Do not weaken either installer guard, replace immutable generations, change the
current pointer, or remove journal/locks. Assess a separate verified run-only
owner repair capsule using the repaired supervisor for both recovery and one
supervised invocation of the exact original installed cutover entry. Its existing
prepareMaintenance seam may use a real adapter bound to the original pinned
maintenance.lock/root, never injected success/absence proofs. Default installed
operation continues deriving its root from the immutable module location; no
arbitrary environment/CLI trust-root override is introduced. Capsule acceptance
requires source/generation/Node verification and the real recovery/resume contour
before handoff; a design draft is not executable approval.

Independent review refinement: journal/typed owner bind the archive digest but
not its original pathname. Therefore a default direct typed run MUST refuse;
accepting a different canonical archive path could allocate new controls while
the old controls remain. Resumption requires an explicit continuation assertion
from the verified capsule's trusted maintenance adapter. That assertion pins the
original complete command, app/host paths, both original control roots and their
allocation identities from the approved postcheck/profile, not invocation argv,
environment or an empty replacement root. It must re-prove the real maintenance
lease and absence of the original control allocations; actual recovery retains
its default session/deadline settlement. Then the supervisor revalidates the
typed journal/owner before launch. No boolean skip flag or generic CLI trust-root
override is acceptable. The immutable capsule profile allows a new process to
repeat real recovery and continue after a crash between recovery and launch;
an in-memory-only proof that permanently blocks such retry is not acceptable.
Do not redesign POSIX retirement retention/cleanup to implement this repair.

Required gates remain independent Standards/Spec review, lint, check, full npm
test and new full CI before owner use. No diagnostic-only exception. UI, data,
provider calls and live service state remain outside this repair.

## Цель

Без потери работающего staging и PostgreSQL volume завершить первый переход с legacy release state
на проверяемый `immutable-archive-v4`, после чего штатные deploy/rollback снова должны работать.

## Наблюдаемое исходное состояние

- На staging работает pre-v4 code tree и контейнеры; readiness остаётся зелёным.
- `.release-sha256` относится к старому `git archive`, но `rollbacks/releases/` не был создан/заполнен.
- v4 helper установлен, а неуспешная попытка оставила authenticated deadline/session recovery residue.
- Старый archive не является canonical v4 archive, а старый `compose.staging.yml` не соответствует v4
  local-only image/guarded-context contract.

## Инварианты

- Ни recovery, ни cutover не удаляют staging PostgreSQL container, volume, network, данные или backup.
- Обычный deploy не угадывает legacy state и продолжает fail-closed без explicit cutover.
- Все mutable operator paths находятся под существующими release/host locks и bounded supervisor.
- Любая authority/identity/byte mismatch останавливает операцию до мутации либо оставляет точную
  recovery authority; broad/glob cleanup запрещён.
- Успех заявляется только после exact archive+sidecar+marker/store, stable/running image и readiness proof.

## Recovery collision

Issue 01 устраняет зацикливание authenticated deadline/session retirement, не ослабляя identity checks и
не превращая ручное удаление `/tmp` control namespaces в допустимый runbook.

## Adopt legacy staging

Issue 02 добавляет отдельный one-time cutover entrypoint. Operator передаёт canonical bridge archive,
его full SHA, наблюдаемый legacy marker SHA и SHA legacy Compose. Bridge обязан совпасть с live tree во
всех именах/байтах кроме exact `compose.staging.yml`; новый Compose проходит v4 validator. Команда
доказывает running app/PostgreSQL image identities, привязывает уже работающий app image к stable tag,
атомарно публикует bridge archive+sidecar+marker и не вызывает Compose `down`, `up` или DB migration.

## Не входит

- Production deploy, перенос или публикация секретов.
- Откат/down-migration PostgreSQL.
- Удаление старого staging ради clean first-deploy.
- Ослабление canonical archive, release-store, Compose, image или recovery проверок.

## CI repair после run 33870937009

Исходная точка: `944b9b8`; 11 падений Linux CI объединены в 9 причин. Цель — устранить
подтверждённые ошибки в существующих operator seams, сохранив контракты и работающий staging.

- Transaction supervisor сохраняет точную retirement authority, возвращённую POSIX `dispose()`,
  во всех трёх путях завершения. Неполное transaction recovery возвращает status 125 и authority.
- Standalone POSIX/deadline cleanup сохраняет прежний контракт логического завершения с retained
  evidence; transaction cleanup/completion использует явное строгое требование reclaim, в том числе
  при повторном retirement/publication recovery. Ранее подтверждённые отсутствующие стороны
  сохраняют `null`, а не получают новый путь. Глобальная замена standalone контракта или ослабление
  identity/ownership checks запрещены.
- Cutover вычисляет корректный 64-символьный hex nonce и проходит существующие Linux
  success/refusal/roll-forward сценарии.
- Тестовые assertions соответствуют закреплённому Node 22.23.2 и действующему runbook. Linux
  fixtures используют приватный безопасный Node, правильный displaced inode path и полную
  PostgreSQL container/volume authority. Проверки отказа и защиты остаются обязательными.
- Проверки: существующие CLI/operator и exported supervisor seams; новые регрессии только для
  подтверждённых ошибок. Focused checks, независимый Standards/Spec review, lint/check/npm test
  перед коммитами; Linux CI обязателен перед следующим deploy.

Вне объёма: issue 05, изменение UI/БД, ручное удаление recovery evidence и запуск живого deploy.

## Disk-backed release workspace — preflight 2026-09-05

Read-only preflight подтвердил отдельный blocker настоящего deploy: `/tmp` — tmpfs размером
982 MiB, 778 MiB свободно. Уже известная пара candidate/bridge требует 900201716 свободных байт
на temporary device после замораживания двух archive copies; даже перенос upload не доказывает
admission. Root filesystem имеет около 4490 MiB свободного места. Действующий staging здоров.

Issue 09 — узкая совместимость существующего release workflow с этим storage layout:

- Большие приватные workspaces deploy/rollback размещаются на диске, обслуживающем staging,
  а не в глобальном RAM-backed `/tmp`. Предпочтителен уже защищённый persistent runtime root,
  если его сохранность через tree replacement и независимость от backup files доказаны кодом.
- После чтения lifecycle выбран existing captured `$app_dir/rollbacks`: workspace — приватный
  sibling `releases/`, не часть retained archive inventory. `clear_release_tree` сохраняет весь
  `rollbacks/`; backup pruning работает только в `backups/`. Read-only VPS probe подтвердил
  `rollbacks/` на disk device 64769, root:root 0700, available 4490 MiB.
- Сохраняются private ownership/mode, exact captured directory identity, bounded cleanup,
  capacity admission/reservations, locking и восстановление предыдущей версии.
- До создания workspace проверяется безопасная authority родителя. Symlink/rebound/unsafe mode
  должны приводить к отказу; чужие файлы, настоящие backups и recovery evidence не удаляются.
- Не добавлять общую систему storage или произвольный небезопасный environment override.
  Сначала использовать существующие helpers/seams. First-deploy и rollback не должны регрессировать.
- Добавить поведенческие регрессии на существующем operator seam; проверить normal/failure/recovery,
  отсутствие больших workspace в `/tmp` и сохранность соседнего backup sentinel.
- Локальные общие gates, независимые review и Linux CI остаются обязательными. Existing helper
  candidate `aa670f75` относится только к issues 06–08; после issue 09 нужен новый exact artifact.

Не входит: remount/reconfigure `/tmp`, изменение сервисов VPS, root-wide cleanup, уменьшение
запасов места, сжатие/урезание release inventory ради обхода admission, DB migration/restore,
production deployment или переработка отложенного issue 05. Установка новых helpers — только owner action.

## Linux lock-fixture backup stream — CI 122

CI run 33932297652 at b2b0b0f passed the build lock exclusion, then the first deploy in
`staging-release-lock.integration.test.js:557` exited 1 before active-state mutation. The fixture
has no `compose exec ... pg_dump` response; the production deploy requires a nonempty bounded
backup stream for its active predecessor. A diagnostic that executes the exact generated fake
Docker script with the production pg_dump argument tuple reproduces status 0 / zero bytes.

Issue10 is restricted to this existing test fixture and its verification: provide a deterministic
nonempty synthetic backup response for the exact approved pg_dump command, retain every real-flock,
identity, exclusion, recovery and cleanup assertion, and add a fast regression at the fixture seam.
Confirm the first deploy can continue beyond backup, and require actual Linux CI for the complete
real-flock scenario. Do not weaken production backup checks, change timeout/lock protocols, claim a
synthetic payload is a valid PostgreSQL restore backup, or modify issue09's production files.

## Bounded Windows test-fixture timeout — local gate

The frozen 09/10 common Windows gate exposed an existing test-harness liveness defect in
`test/postgres-restore-supervisor.test.js`. Its watchdog fault case exceeded the15s fixture deadline;
all test bodies subsequently reported, but its Node worker retained open handles and did not exit.
The unchanged isolated watchdog case passed. A minimal exact-`runBashFixture` probe with a finite
8s child sleep rejects at the1s timeout but keeps the Node worker alive for8136ms, reproducing the
missing bounded local fixture settlement independently of real database logic.

Issue11 is restricted to this local behavioral test harness and regression tests. Preserve the
original timeout error and all existing assertions; settle the exact test-owned child/process resources
within a bound, or report settlement uncertainty without hanging the test worker. Do not hide live
children by merely unref-ing handles, increase existing deadlines, weaken remote restore authority,
or change production scripts. Use existing process-lifecycle seams where suitable; no new generic
process framework. During the active frozen 09/10 gate, work only in a separately named diagnostic
copy that is outside the npm unit-test glob. Integrate into the real test file only after root releases
the source freeze. A final full gate remains required for the integrated version.

## Observable Linux lock lifecycle — CI123 diagnostic loop

### Problem Statement

The owner still cannot install the verified release: CI123 now gets past its first successful
deploy but times out before the rollback tree barrier. Its432379ms failure contains empty stderr,
so it does not distinguish slow installed preflight, build, activation or test dispatch. The
generated-fixture sequence passes locally; Docker Desktop also reports PID0 for an exited flock
recorder even in the host PID namespace under an unprivileged probe. Neither is an exact red loop.

### Solution

Make this existing integration scenario report a small, bounded, test-owned phase/timing snapshot
when a barrier fails, and emit a few lifecycle milestones during the actual scenario. This builds
the missing diagnostic feedback loop. It is not a claimed fix for the rollback timeout.

### User Stories

1. As the owner, I want the failed test to name the last completed phase so that repair is based
   on evidence instead of another guessed production change.
2. As the maintainer, I want elapsed time from the actual child start so that slowness can be
   separated from dispatch failure without increasing the barrier deadline.
3. As the maintainer, I want bounded captured output and fixture state before cleanup so that
   teardown does not erase the only evidence.
4. As the owner, I want the same safety assertions and resource cleanup to run so that diagnostic
   work does not make a failing deployment appear successful.
5. As the owner, I want no live server access or secret values in diagnostics.

### Implementation Decisions

- Change only the existing real-flock integration test and its test-local helpers/fast regressions.
  Reuse its generated fake Docker and existing barrier directory; no production abstraction,
  workflow change, package/dependency change, configurable diagnostic service or new operator mode.
- Record a fixed allowlist of synthetic phase names around existing build/config/up operations;
  no arbitrary command arguments, environment values, database output or secret-bearing text.
- Capture existing stdout/stderr only under a strict small output limit on failure, as the current
  test already captures stderr. Include monotonic child elapsed time, last observed phase and
  existing activation-count/tree-barrier state before the common cleanup. Keep errors honest if
  diagnostics cannot be read; never mask the original failure or skip cleanup.
- Preserve every original assertion, default120000ms barrier deadline, operation ordering,
  command tuple, image/container/lock authority and process-settlement behavior. Milestones
  must not wait for consumer input or alter the fixture's activation/recovery gates.

### Testing Decisions

Use the existing generated-fixture lifecycle and barrier-wait seams. New fast tests must first
show that a stalled finite test-owned child lacks the required diagnostic, then prove that the
failure includes bounded phase/timing/state evidence without changing the failure verdict. Cover
normal dispatch, missing diagnostic data and retained cleanup behavior. The full actual Linux
scenario still must run in CI; local fixtures are not proof of its cause or success.

### Out of Scope

No guessed production fix, timeout increase, guard bypass, public API/UI change, PID0 workaround,
VPS instrumentation, install/recover/cutover/deploy, new CI pipeline or issue05 redesign.

### Further Notes

This is a bounded continuation under the owner's autopilot request, not a declaration that the
remaining failure is only cosmetic or that more changes will be necessary. Root owns review,
common gates, authorized branch publication and the actual CI observation. Once the exact stalled
phase is known, choose only the repair justified by it and remove temporary instrumentation.

## Observable host-lock settlement — CI123 diagnostic loop

### Problem Statement

Two additional CI123 failures stop the same release: the unchanged successful-release and typed
retention scenarios report100ms timeouts. Sixty focused repetitions on WindowsNode22.23.2 and
sixty on localLinuxNode22.23.1 all pass. Injecting125ms of durable-I/O latency into the actual
unchanged test cases reproduces both exact timeout messages; this demonstrates sensitivity but
does not establish that the actual GitHub runner had this latency.

### Solution

Report whether the timed-out operation had settled successfully, together with its elapsed time
and a safe classification of any underlying error. Keep the existing failure and every deadline.
This supplies discriminating evidence in the next actual CI run instead of guessing a repair.

### User Stories

1. As the owner, I want to distinguish a slow successful operation from a failed lock mutation.
2. As the maintainer, I want evidence captured at the existing call before fixture cleanup.
3. As the maintainer, I want the original exception and timeout behavior preserved exactly.
4. As the owner, I want no database, live server, secret or production behavior change.

### Implementation Decisions

- Restrict changes to the two failing host-lock integration test call sites and a small test-local
  evidence seam. Record a fixed action label, monotonic elapsed time, existing settled/succeeded
  boolean flags and allowlisted cause classification. No arbitrary paths, arguments or environment.
- Diagnostic failures must not mask or replace the original operation error. Pass the same error
  object through. Do not retry the mutation, swallow errors, adjust100ms/5ms deadlines or alter
  any original assertion/order/ownership/inode/link/retention/cleanup requirement.
- Do not change the production lock module, test runner, workflow or unrelated scenarios.

### Testing Decisions

Use the real exported bounded release/retain operations and existing test-local callback seam.
First prove missing evidence with a finite deliberately slow action; then assert exact rethrow,
settlement flags and bounded classification after instrumentation. Cover success, underlying
failure and diagnostic failure. Preserve the existing intentional5ms deadline test unchanged.
Focused tests, independent reviews and one integrated root gate precede a scoped commit.

### Out of Scope

No claimed repair of unobserved CI I/O, deadline increase, fake clock bypass, production change,
generic tracing framework, retry loop, live server instrumentation or deployment.

### Further Notes

Ticket13 is disjoint from ticket12. Both are diagnostic preparation for the same next CI; neither
clears0898f55 for installation. The tagged scratch latency probe remains diagnostic-only.

## Installed preflight timing — CI124 diagnosis

### Problem Statement

CI124 repeats the exact rollback barrier timeout while the two100ms host-lock cases pass. The
new evidence shows successful first deploy build barrier107453ms and completion329976ms; rollback
times out120007ms after its start, last phase config-json-complete, no activation count, no output.
Configuration checks may repeat, so the single last phase does not identify the entire earlier path.

### Solution and User Stories

1. As the owner, I want the cost of the actual installed helper preflight measured, so the next
   repair addresses observed behavior instead of increasing a deadline by guesswork.
2. As the maintainer, I want a fast reproducible command at an existing verifier/operator seam,
   so each proposed cause can be falsified without another blind full-CI cycle.
3. As the owner, I want lock, identity, archive, runtime and cleanup protections preserved.
4. As the owner, I want no server instrumentation, paid service or source mutation for diagnosis.

### Implementation and Testing Decisions

- Diagnosis only. Reuse actual installed-helper generation/runtime verification and the existing
  integration fixture or its narrow exported seams. Prefer small fixed local inputs and existing
  cached runtimes. Keep throwaway probes explicitly tagged under a local debug directory.
- First produce an executed fast red-capable timing/phase loop on the relevant actual path;
  distinguish observed bottleneck from an exact reproduction of the whole CI failure. State
  limitations if the local Linux PID0 behavior prevents faithful installed execution.
- Compare one variable at a time and record exact invocations, durations and evidence. Do not
  select a production repair or rank speculative causes without a usable feedback loop.
- Do not bypass process identity/real-flock guards, fabricate PID evidence, raise deadlines,
  remove assertions or duplicate a whole production module just to make a probe run.

### Out of Scope

No implementation fix, production/test/workflow edits, new dependency or runtime installation,
network/VPS actions, commit or push from the diagnosis worker. Root owns any later justified
repair specification, fresh implementation ticket, review and common gates.

## Native Linux diagnostic feedback — CI124

### Problem Statement

The sole CI124 failure is a real-flock rollback tree-barrier timeout. Local bounded descriptor
and inherited-chain profiling is now available and passes, but Docker Desktop reports a different
flock owner identity and cannot faithfully execute the whole scenario. Waiting for the entire
canonical suite before seeing each diagnostic result makes this repair unnecessarily slow.

### Solution and User Stories

1. As the owner, I want the exact failing Linux scenario observed early on the same native runner
   class as CI, so the repair is based on actual runtime evidence.
2. As the maintainer, I want a short separate diagnostic job without changing the required release
   gate, so diagnostic success can never be mistaken for release clearance.
3. As the owner, I want no deployment, server access, credentials, dependency changes or weakening
   of any lock, identity, archive, deadline or original test assertion.
4. As the maintainer, I want a small bounded read-only profile of owned child-process stages,
   so a repeated timeout identifies where time was spent without printing arguments or environment.
5. As the maintainer, I want measurement limitations stated, so sampled residency is not presented
   as CPU time or proof of a root cause.

### Implementation Decisions

- Add a separate native-Linux diagnostic workflow, restricted to pushes on the already-authorized
  prototype branch and relevant diagnostic/lock changes. Keep the canonical workflow byte-for-byte
  unchanged. Read-only repository token; no secrets, SSH, deploy steps or global settings.
- Use the existing pinned Node version and existing exact integration test with all assertions
  and its original120000ms barrier deadlines unchanged. No patched copy of production code.
- A diagnostic-only runner may spawn only that fixed test invocation and sample its proven owned
  descendants through Linux process metadata. Do not read process environments; never emit full
  argv, paths, user content or command output beyond the original test's own output.
- Emit only fixed allowlisted helper/tool categories and bounded counts/timing summaries. Unknown
  or disappearing processes are omitted or classified as unknown; never infer authority from a PID
  alone. Sampling must not signal children or replace the original test's exit status.
- Bound the diagnostic job independently. State that snapshots measure sampled process residency,
  include nested/overlapping processes, and do not establish the CI124 cause by themselves.

### Testing Decisions

Keep all existing tests intact. Test the runner's narrow observation/aggregation boundary using
finite synthetic processes and classification/identity-change/missing-process cases. Demonstrate
that test failures retain their exit status, raw arguments are never serialized, output stays
bounded, and sampling does not leak a timer after the child exits. Existing full local gates remain
historical evidence; required integration checks and independent reviews precede publication.

### Out of Scope

No production fix, timeout increase, PID0 acceptance, generic profiler framework, extra packages,
VPS work, deployment, changes to main/production-hardening or publication of local recovery data.

## Native bounded-command timing baseline — diagnostic1

### Problem Statement

The exact rollback tree timeout also reproduces in the isolated native diagnostic job: successful
deploy304610ms then rollback still absent at120021ms. Category residency cannot distinguish CPU,
durable-publication or repeated command startup costs. Existing fast local component measurements
exercise real descriptor/inherited authority but have not run on the same GitHub runner class.

### Solution and User Stories

1. As the owner, I want a short measurement of actual bounded helper commands on native Linux,
   so we can compare the same path with the already measured local baseline before selecting a fix.
2. As the maintainer, I want component measurements separated from the full failing scenario,
   so a green component cannot be mistaken for deployment readiness or an exact reproduction.
3. As the owner, I want no additional runtime installation, server access or weakened guard.

### Implementation Decisions

- Reuse the existing local descriptor/inherited-chain timing approach at real exported control,
  invocation and supervision boundaries; no patched production module, fake authority or bypass.
- A fixed Linux-only diagnostic command measures a small declared matrix of real no-op commands,
  repeat/nesting variants and existing common helper/Compose validation. Accept no arbitrary CLI
  command, environment dump or server input. Synthetic fixture data stays in one private temporary
  directory; validate its scope and clean only owned artifacts with normal production settlement.
- Run this short baseline as an early step in the existing separate diagnostic workflow before
  the unchanged real-flock scenario. Keep canonical CI and existing product/test inputs unchanged.
- Emit bounded fixed-category numeric timings/status only. Retain a clear component-scope disclaimer;
  measured overhead is not a chosen cause. Existing sampling and original scenario remain intact.

### Testing Decisions

Run the exact component baseline on the cached local Linux runtime, then the published native job.
Check fixed invocation, finite execution, real authority/status assertions, safe owned cleanup and
bounded output. Reuse already tested production seams instead of adding a profiling framework.
Independent reviews and fresh common checks precede publication; root owns full gate reuse evidence.

### Out of Scope

No production repair, changed deadline/assertion, dependency installation, new remote service,
canonical workflow change, live host action, mutable recovery data or machine-wide tracing.

## Rollback-only feedback-loop minimisation — native diagnostic2

### Problem Statement

Two isolated native runs reproduce the original rollback/tree120-second timeout, but each first
spends305–325seconds completing a successful fixture deployment. The native component matrix
is green and around1.5times slower than local; it cannot establish the cause of the full timeout.
We need a smaller real rollback invocation before choosing or implementing a production change.

### Solution and User Stories

1. As the owner, I want diagnosis to reach the failing rollback directly, without repeating the
   already successful deployment setup whenever that setup is not load-bearing.
2. As the maintainer, I want the prepared synthetic state checked against the original scenario's
   post-deploy contract, so a shortcut cannot manufacture an unrelated missing-state failure.
3. As the owner, I want existing security guards, tests, server state and deployment permissions
   unchanged; an unsuccessful minimisation must be recorded honestly rather than called a fix.

### Implementation Decisions

- Build one fixed local diagnostic attempt using existing hermetic release/installer/fake-Docker
  fixture seams and the actual installed rollback launcher, without changing production modules.
- Prepare only synthetic state equivalent to the successful first deployment: active candidate
  tree/marker, both canonical retained archives and sidecars, image/container/release fixture state,
  protected metadata and generation binding. Prove the equivalence requirements explicitly.
- Retain the original tree-barrier expectation and120000ms bound. Record timing and verdict
  separately from later process settlement. Do not increase deadlines, accept PID0, fake authority,
  disable hashing, patch scripts or seed any live application directory.
- All writes and cleanup belong to a new private disposable fixture. Preserve exact child failure
  and evidence on uncertain settlement. Accept no arbitrary command or production path input.
- Native publication remains a separate root decision after the attempt and independent reviews.
  The diagnostic workflow, sampler and canonical CI stay unchanged for this local attempt.

### Testing Decisions

Run fixed fixture/equivalence contracts and the finite local cached-Linux attempt, without repeating
the known full Docker Desktop exited-flock PID0 failure. Distinguish a real matching timeout from
environment refusal, setup error, green barrier, and incomplete cleanup. If the setup cannot be
removed safely, deliver the concrete evidence and retain the existing native reproduction.

### Out of Scope

No production optimisation or architectural rewrite, weakened test, new workflow push, live host
work, dependency download, generic profiler, whole-machine process control or readiness claim.

## Native rollback-only diagnostic execution

### Problem Statement

The reduced rollback fixture is now locally reviewed, but Docker Desktop refuses maintenance-lock
evidence before the native failure. Another local attempt cannot establish whether removing the
successful-deployment prefix preserves the original timeout. Native Linux is already available
through the authorized diagnostic branch's GitHub Actions workflow.

### Solution and User Stories

1. As the owner, I want the reduced real rollback attempted on native Linux to shorten diagnosis.
2. As the maintainer, I want exact barrier timing and launcher outcome separate from settlement.
3. As the owner, I want a failed diagnostic confined to its disposable test machine, never my VPS.
4. As the maintainer, I want the existing full reproduction and canonical release gate unchanged.

### Implementation Decisions

- Add one independent standard GitHub-hosted Ubuntu job, not a Docker container, self-hosted
  runner or live server. Pin the same22.23.2 runtime. Its total job bound is6minutes.
- Reuse the fixed reviewed rollback-only command and its focused contracts. No generic command
  interface, extra parameters, new supervisor or alternate production implementation.
- The actual rollback is the last user-defined step in its dedicated job. Retain the private
  fixture and any uncertain descendants for outer disposable-machine retirement; never equate
  launcher exit or pipe closure with independent proof that all descendants have settled.
- Clarify the diagnostic's lifecycle label/documentation for either the existing disposable local
  container or this dedicated hosted VM. Do not change its120000ms tree assertion,210000ms outer
  lifetime,30000ms settlement budget, fake-Docker inputs or production safety authorities.
- Checkout has no persisted credentials; contents-read permission only. No environment secrets,
  npm installation, Docker service, server network requests, uploads, deployment or artifact reuse.
- Preserve the existing component/sampler/full-scenario job and canonical workflow byte-for-byte
  apart from the diagnostic workflow's added job and its exact reduced-script path trigger.
- Root owns review, scoped commit/push to the authorized branch and collection of the native
  result. Red, green, environment refusal and incomplete settlement are evidence, not clearance.

### Testing Decisions

Existing finite-child/status/equivalence diagnostic contracts are the test seam. Run focused
contracts and syntax/lint after the lifecycle wording change; review the workflow configuration
and execute the exact reviewed command on the new native job. Preserve the original scenario's
independent result. Record native outcome once, including stage, timing, status and limitations.
No unchanged full local suite repetition; existing input equality must be checked by root.

### Out of Scope

No production optimization, raised deadline, weakened assertion, dependency change, VPS action,
process-control framework, recovery authority mutation or claim the application is ready to deploy.

### Runner evidence

GitHub documents a fresh hosted runner image per job, with standard Ubuntu runners using VMs:
[GitHub-hosted runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners).
This outer disposal boundary is not evidence of the production helper's own successful cleanup.

## Reduced rollback phase progression after the unchanged assertion

### Problem Statement

The first native reduced rollback exceeds120seconds after build-complete, rather than the full
scenario's config-json-complete snapshot. Its launcher is still unsettled after150seconds. This
does not distinguish slow forward progress from a stopped operation or prove the cause.

### Solution and User Stories

1. As the owner, I want measured phase progression before selecting a production change.
2. As the maintainer, I want the original120second failure preserved even if completion is late.
3. As the owner, I want this extra observation bounded and restricted to the disposable native job.

### Implementation Decisions

- Keep the actual tree assertion at120000ms, original full test, every production helper/guard,
  prepared fixture, invocation and workflow unchanged. A late tree or clean exit never erases the
  frozen initial failure or turns the diagnostic green.
- Observe only the existing allowlisted fake-Docker phase file and tree marker. Capture a bounded
  timeline of observed phase-file updates, not raw command arguments or internal authority data.
  The same phase name can recur at different rollback sites; sampled modification metadata may
  distinguish observed rewrites, but cannot establish exact call counts or capture every fast write.
  Use a low-rate bounded poll (at most once per500ms), a fixed maximum16rows and explicit omitted
  count; one report must fit the existing2048byte line cap. This is sampling, not exact CPU timing.
- After capturing the initial assertion, release the same fixture barrier and allow up to180000ms
  of further observation/settlement. Raise only the disposable diagnostic process's outer watchdog
  to330000ms, still inside the existing6minute dedicated-job limit. These are evidence-collection
  budgets, not production timeouts or a relaxed120second assertion. The outer bound takes priority.
- Track any late tree appearance and final phase separately from initial snapshot and actual
  launcher exit/pipe settlement. Preserve exact child failure and uncertain-descendant evidence;
  do not signal or erase unproved descendants. No new supervisor, generic profiler or command CLI.

### Testing Decisions

Use the existing real child/observer seam with finite synthetic children that advance the existing
phase file and create a late tree marker. Test the same orchestration used by the actual command
with a short injected observation budget only through its module test seam, never CLI/env input.
Prove a late successful child cannot erase the earlier failed assertion, nonzero exit is retained,
and timeline/output bounds hold. No120second local retry; native publication remains root-owned.

### Out of Scope

No production fix, altered canonical or full-test deadline/assertion, dependency download, VPS
mutation, machine-wide process control, arbitrary trace output or premature cause/readiness claim.

## Attribute successful bounded-command overhead before changing production

### Problem and diagnostic phase decision

Native ticket19 now reproduces the exact120second timeout in the reduced real rollback, then
observes late tree144073ms and clean helper234109ms. This is slow forward progress on that run,
not a proven deadlock. The original assertion itself cannot fail in seconds; requiring its full
120seconds for each component experiment is not a useful tight loop. Explicitly retain that
unchanged native scenario as the red-capable final validation, while using the already executed
real bounded-command component (seconds, not minutes) for attribution. This is a justified
performance-branch refinement of diagnosing-bugs phase1, not a bypass of original validation.

### User stories and ranked predictions

1. As the owner, I want the next production change selected by measurements, not another guess.
2. As the maintainer, I want to separate useful child work from per-command admission/settlement.
3. As the owner, I want investigation confined to synthetic local fixtures without touching the VPS.

Ranked, potentially cumulative hypotheses announced to the owner before experiments:
- Repeated command-supervision overhead: nearly-empty true commands still consume substantial
  time, and sequential/nested totals grow with command count/depth. Existing matrix supports
  investigating this pattern but does not attribute its cost to one function.
- Repeated runtime/file verification: measured CPU/file work in real authority construction and
  validation accounts for a material part of the empty command's cost. A bounded CPU/timing
  profile should show that work rather than treating sampled process residency as CPU usage.
- Fixed waits during child settlement: wall time after useful child completion exceeds measured
  CPU/work and aligns with actual supervisor wait sites. Existing lifecycle seams should separate
  these costs without substituting fake success, bypassing guards or signalling unknown processes.

### Deliverable and boundaries

Use the existing installed real bounded-command/component setup and finite true/Node children to
attribute startup/invocation/settlement cost. Prefer existing seams and read-only profiling; add
only a narrowly scoped local debug probe if necessary. Do not build a general profiler, additional
workflow, process-control framework or production logging. Any added observer must have bounded
output/lifetime and preserve real child errors; test that seam before claiming its evidence.
Record exact commands/runtime/provenance, measurements, limitations and the best-supported next
fix proposal in ticket20. No production edits in this ticket, raised deadline, weakened tests,
dependency/network installation, arbitrary environment dump, full Docker Desktop rollback retry,
VPS actions, publication by the worker or claim of readiness. Root retains scope/review/publication
and original native validation. Do not repeat unchanged full suites or unchanged failed attempts.

## Verify each retained release pair in one bounded operation

### Problem Statement

Ticket19's real reduced rollback reaches its tree barrier only at144073ms against the unchanged
120000ms assertion and completes at234109ms. Ticket20 measures a real recurring inherited-chain
near-empty command at285–301ms; seven separate supervised commands currently implement one
retained archive/sidecar verification. This repeats six times before the reduced fixture's tree
copy. These source-derived counts and local timings justify a composed-operation experiment,
not a promise that this change alone clears the native timeout.

### Solution and User Stories

1. As the owner, I want release verification to avoid repeated command startup while retaining
   every archive, checksum, ownership and identity check.
2. As the maintainer, I want one purpose-specific read-only operation, not a general batch-command
   framework, daemon or authority cache.
3. As the owner, I want malformed, replaced, linked or changed files to fail closed before any
   image or live-tree action exactly as the existing release callers require.
4. As the maintainer, I want all original tests and120second assertions retained, with new tests
   covering the composed operation and a real finite comparison before native validation.
5. As the owner, I want local validation and branch publication distinguished from live deploy;
   this work does not authorize an agent to install or deploy on the VPS.

### Implementation Decisions

- Add one retained-release-pair verification interface to the existing runtime-authority module:
  archive path, expected canonical SHA and role. The sidecar path is derived from the archive.
  The fixed CLI accepts only these arguments; no user-selectable command list, stages, limits,
  callback, cache, filesystem bypass or environment switch.
- Reuse the existing private-file capture, canonical SHA reader, archive validator, and final
  private-file verification implementations. Preserve this order: archive capture (mode0600,
  maximum512MiB), sidecar capture (mode0600, maximum65bytes), canonical sidecar read, compare both
  declared and initially captured digest to expected SHA, full canonical archive inspection,
  final archive identity/bytes verification, final sidecar identity/bytes verification. An invalid
  expected SHA also fails closed. No captured authority is reused across separate invocations.
- Keep shell path/existence/symlink prechecks, every existing caller and its relative transaction
  ordering, but replace that seven-process body with one supervised call. No archive/tree/store/
  snapshot check elsewhere is removed or skipped.
- Use one existing60second command bound for the whole operation; both current command and archive
  inspection bounds are60seconds. This intentionally tightens seven separately bounded commands
  into one60second total budget, never lengthens a deadline. The archive validator retains its
  own existing bounds. Do not add a second nested supervisor or a subcommand launcher.
- Normal verification errors return1 and success returns0 with no authority payload on stdout.
  The shell returns the real supervised operation status on timeout/infrastructure failure.
  This changes the old internal distinction where the first six stages normalized failures to1
  while the last returned raw status. Existing release callers already map any nonzero result to
  their established fail-closed transaction outcome; prove that mapping remains unchanged. Do not
  claim stage-by-stage raw status equivalence. No timeout/cancellation becomes success.
- Keep existing buffer/file/archive limits. Retain only small capture records across phases, not
  a second long-lived full-archive buffer. Assess peak-memory implications of composing formerly
  separate processes; no maximum-archive-size or resource-ceiling increase is permitted.

### Testing Decisions

Use the new operation through its actual module/CLI and the actual shell caller seam. Existing
files and tests remain present and unweakened (repository contract overrides any skill suggestion
to delete old shallow tests). Prefer real small canonical archives and real filesystem mutations
over mocked successful validators. Show RED before implementation, then GREEN for valid pair,
noncanonical/mismatched SHA, malformed/oversized input, mode/link/owner/identity refusal where the
platform supports it, and archive/sidecar drift between capture and final reproof. Test shell
composition uses one bounded command and retains nonzero status/caller fail-closed mapping without
waiting60seconds. Keep any test seam internal; no production fault-injection CLI or env flag.

Run a finite real before/after pair-verification comparison using the already available cached
Linux helper fixture and inherited chain, preserving guard code and recording exact source,
runtime, whole-operation timing and measurement limits. No Docker Desktop actual rollback retry
because its known flock/PID0 limitation is unrelated. Do not rely on a timing threshold assertion
in routine unit tests or present local milliseconds as a native projection.

Root owns fresh focused gates, independent reviews, full local lint/check/test after production
freeze, safe authorized-branch publication, and unchanged native reduced/full CI evidence.
No unchanged diagnostic-only full-suite repeats. Native improvement is not proven until observed.

### Out of Scope

No supervisor/runtime-authority hash removal or cache, broader batching/refactor, new process
control, new workflow, dependency change/download, raised120s or other deadline, deleted/weakened
existing test, VPS upload/install/recovery/cutover/deploy, archive overwrite, or readiness claim.

## Measure remaining protected-boundary startup cost

### Problem Statement

After the measured retained-pair optimization, native diagnostic5 still observes the original
120s empty-output rollback timeout. Its reduced tree arrives at140046ms and clean settlement
at217413ms. The full original scenario is shorter at378334.633317ms but still fails the same
assertion. The owner needs the next change chosen from evidence, not another speculative patch.

### Solution and User Stories

1. As the owner, I want the remaining delay attributed to a small repeated operation before
   another production change and hour-long local gate.
2. As the maintainer, I want real guarded component timings and clearly labelled source-derived
   call counts, so neither sampled residency nor static call counts masquerade as native CPU time.
3. As the owner, I want every protected-runtime, marker, workspace and reservation check retained.
4. As the maintainer, I want finite reproducible diagnostic output with failure status preserved.
5. As the owner, I want the ongoing canonical CI result preserved and no live-server experiment.

### Implementation Decisions

This is diagnosis only: do not edit production helpers or existing tests/workflows. Reuse the
installed hermetic helper and real inherited authority chain in a small private local fixture.
Measure three narrowly selected existing boundaries: compose-authority reproof, workspace
reproof, and reservation verification. The fixed probe may expose only these known operations,
never a caller-provided command, path, environment or process selector. Three repetitions per
operation are sufficient; setup/capture/cleanup must be separate from operation timing.

Ranked falsifiable hypotheses:

1. Repeated protected-boundary process starts dominate useful filesystem work. Prediction:
   the real guarded boundary is much slower than executing its same read-only primitives in
   one process, with no omitted validation. First establish its actual unmodified baseline.
2. Reservation JSON-field reads and repeated workspace checks contribute disproportionate
   startup. Prediction: the verified source call tree and corresponding real component show
   materially more command boundaries than the small amount of state being checked.
3. Loading the archive module slows unrelated authority operations. Prediction: a finite
   equivalent unrelated operation with exact pre-ticket21 versus current source differs
   consistently; isolate this only if it can be done without changing repository files or
   executing an unverified mixed helper generation. Otherwise explicitly leave it unmeasured.

Count the successful reduced pre-tree call path from exact current source, including nested
calls and fixed two-archive/three-reservation fixture conditions. Label static counts as static,
include call-site provenance, and state uncertain branches. Do not present sample residency as
CPU time or extrapolate a guaranteed native completion time. Identify the smallest supported
next purpose-specific composition and its invariants; root will separately specify any fix.

Use only cached offline Linux runtime/fixture resources already recorded. Failed or uncertain
fixtures are preserved for disposable-container retirement; cleanup requires exact ownership
and identity. Fixed output bounds and child deadlines remain real. No signals to unproven PIDs.

### Testing Decisions

Use the actual installed helper and existing exported primitives, not successful fake validators.
Diagnostic contract tests must cover finite child nonzero status, bounded reporting and refusal
of arbitrary input. Record exact commands, hashes/runtime and measurements. Original120s feedback
cannot run in seconds by definition, and Docker Desktop has a separately proven PID0 refusal;
therefore use seconds-scale components for attribution, explicitly not as an exact-bug regression.
Original native feedback must still be rerun after any future production fix, not repeated now.

### Out of Scope

No production edit, caching/removal of authority proofs, new batching daemon, deadline increase,
existing test deletion/weakening, existing diagnostic/workflow edit, package download, VPS action,
new release archive, unchanged full-suite repeat, or claim that the original bug is resolved.

## Compose the measured protected-state boundaries

### Problem Statement

The retained-pair repair reduced native work but did not satisfy the unchanged120s rollback
barrier. Canonical CI129 also fails only that barrier. Ticket22 measured approximately1.02s
for Compose reproof,0.70s for workspace reproof and2.73s for three-reservation verification.
Their successful reduced pre-tree path contains100 selected guarded starts. The owner needs
less repeated process startup without losing any filesystem or recovery protection.

### Solution and User Stories

1. As the owner, I want the existing protected checks executed with fewer process launches,
   so deployment preparation can progress faster without changing its safety conditions.
2. As the maintainer, I want three named operations, not a generic caller-controlled batch.
3. As the owner, I want every transaction boundary rechecked freshly, never cached.
4. As the maintainer, I want missing authority, drift and supervisor failure to retain their
   current fail-closed ordering and authority_violation/recovery behavior.
5. As the maintainer, I want existing GNU identity records and non-Linux behavior preserved.
6. As the owner, I want measured local improvement followed by unchanged native feedback,
   not a promised120s result extrapolated from static counts.

### Implementation Decisions

One coherent repair covers the three measured read-only boundaries in the existing runtime
argument/CLI and shell caller seams. Keep all call sites and mutation placement unchanged.
Each composed invocation uses the existing inherited-chain run_bounded60s guard; replacing
several separate60s calls with one60s operation tightens the aggregate bound, never raises it.
No new stateful service, cache, generic operation array or subprocess command interface.

Compose reproof: reuse protected-runtime, optional active-marker and optional transaction-marker
primitives in exactly that order with their current path bindings, sizes, metadata and JSON
identity comparisons. The normal populated-authority case should require one guarded start.
An empty authority currently returns1 without setting authority_violation, whereas a failed
proof sets it to1. Preserve ordering for combined failures; retaining the unchanged sequential
fallback when any capture is empty is acceptable. Do not prevalidate later captures ahead of
an earlier proof when that changes causal behavior.

Workspace reproof: preserve initial capture and the GNU stat device/inode/fullmode/uid/gid/
permissions record; do not change the shared identity helper or cutover consumers. For Linux,
a named operation may verify protected runtime then a direct private workspace child of the
captured rollback root and compare the exact existing record from native BigInt lstat fields.
Prove equivalence against actual GNU stat, including full mode and special permission bits;
exact0700/current owner, no-follow directory type, device/inode/group and existing record
comparison all remain mandatory. Do not use lossy Number conversion for device/inode. Existing
non-Linux shell behavior remains the fallback because Node/GNU stat Windows metadata differs.
The runtime verifier itself must reject non-Linux use of this Linux record interpretation.
Missing capture/invalid-parent cases must retain earlier runtime-proof/failure-flag ordering;
the existing path may remain as a fallback. Do not recapture an identity to forgive drift.

Reservation reproof: retain preceding workspace reproof. Replace only the subsequent bounded
JSON size parsing and verification of the three known temporary/live/store slots with one
fixed-purpose operation. Preserve slot order, empty-path skips, first-match record association
when paths repeat, safe integer/minimum64MiB headroom validation, exact captured JSON comparison,
owner0600/no-follow/single-link/stable descriptor proof and actual size/allocated blocks proof.
No allocation, truncation or removal moves into this verifier. A reservation-only failure still
returns1 without newly setting authority_violation; a preceding workspace failure retains its
existing flag. Do not expose arbitrary command lists or accept unsafe numeric coercions.

For the populated Linux success path this can reduce selected starts from100 to39: Compose
30to10, workspace52to26, reservation-only18to3. These are source-derived counts and a hypothesis,
not native measurements or a guarantee that the approximately20s barrier gap disappears.

### Testing Decisions

Use TDD at real module/CLI and actual shell boundary seams, as in the retained-pair ticket.
Prefer real protected files/directories/reservation metadata mutations. Cover valid populated
and optional-absent cases, missing and malformed captures, identity/bytes/owner/mode/link/type
and parent changes, special mode bits, record equality, invalid/underflow/nonnumeric capacity,
empty/duplicate reservation slots, and ordering/authority_violation behavior for finite guard
statuses1/23/124/125/137. Check GNU stat equality on actual Linux without changing old tests.
Only new tests are added; all existing production tests and workflows stay byte-identical.

After production freeze, run the unchanged ticket22 finite guarded diagnostic on the same cached
Linux22.23.1/container fixture for three observations per boundary. Compare to the recorded
pre-change ticket22 baseline and disclose that these are separate runs, not interleaved timing
or native CPU measurements. Verify exact source/bundle/runtime provenance; no Docker Desktop
actual rollback retry because of its known PID0 refusal. The probe itself must not be modified
to accommodate the repair. Root owns focused gates, independent two-axis reviews, one complete
fresh pinned local lint/check/test gate, authorized-branch publication and original native/CI
feedback. Failed native feedback remains a failure regardless of faster local components.

### Out of Scope

No new supervisor/daemon, authority cache/removal, deadline increase, changed original test or
workflow, dependency/network download, shared GNU record-format migration, unrelated archive
refactor, source-generation bypass, VPS mutation, archive packaging or deployment readiness claim.

## Minimize the newly reached recovery deadline feedback

### Problem Statement

Native6 on the published protected-boundary repair passes the formerly failing rollback tree
barrier at111700ms and completes that rollback. The unchanged original test then reaches its
next operation and fails waiting for recovery at120010ms. Repeating successful deployment and
rollback before every recovery observation costs several minutes. The owner needs a narrower
feedback loop before another production change, not a relaxed deadline or an assumed cause.

Subsequent canonicalCI130 on the same4e3b02c still fails the earlier rollback/tree barrier at
120004ms (phaseconfig-json-complete), despite both isolated native6 paths passing it. Stable
rollback acceptance is therefore still outstanding. This recovery diagnostic addresses an
observed later failure without dismissing the earlier canonical failure or claiming repair.

### Solution and User Stories

Create a diagnostic-only recovery attempt using independently verified post-rollback fixture
state and the real installed deploy helper, with original failed-readiness/recovery semantics.

1. As the owner, I want the next failure observed without redoing two already successful operations.
2. As the maintainer, I want the prepared state proven against the original fixture and archives.
3. As the maintainer, I want the recovery marker, not the stale tree marker, to determine progress.
4. As the owner, I want the original120s failure preserved even if recovery succeeds later.
5. As the maintainer, I want expected recovered helper exit1 distinguished from arbitrary failure.
6. As the owner, I want uncertainty and late processes reported without erasing active evidence.
7. As the maintainer, I want a bounded native diagnostic alongside unchanged original tests.
8. As the owner, I want measured feedback before any additional production repair.

### Implementation Decisions

This is Phase1 feedback construction only. The existing exact native command is red-capable and
agent-run, but takes511s; its120s time-based symptom cannot honestly become a seconds-long exact
local loop. Local Docker Desktop already refuses real flock ownership with PID0 before this bug.
Do not retry that known environment or pretend a finite contract fixture is the real reproduction.
Build and verify a shorter native path, and record that native execution remains required before
hypothesis testing or a production fix. The full original test remains authoritative.

Use the established fixture factories and installed-generation verification. Prefer reuse of
existing exported diagnostic preparation utilities without changing them. Start from a fresh
private fixture only, with real current/candidate archives and two retained verified pairs.
Reconstruct the state immediately after successful rollback: current source/marker/stable image/
running container, the prior synthetic backup history, protected file/directory metadata and
no active transaction, recovery-required state, reservations or host-operation lock. Account for
the original removal of up-count/curl-count and its retained tree/release-tree markers. A stale
tree marker is expressly not proof that this recovery operation advanced. Verify byte/mode/
identity/store inventories against real archive verification before starting the timed operation.
Expose a concise equivalence report and disclose any deliberately omitted inert fixture history.

Invoke only the real installed deploy helper with the fixed candidate tuple and the original
failed-readiness/recovery fixture behavior. No caller-supplied command, arbitrary path, script or
environment input is allowed through the CLI. Fixture setup is outside the unchanged120000ms
recovery-barrier observation. Report the fixed allowlisted phase and bounded byte counts, not
raw process arguments, environment, file identities, PIDs or child streams. Use a bounded phase
timeline (at least500ms spacing, at most16rows) only to locate progress, never as a CPU profile.

When the recovery barrier appears, release its exact owned fixture barrier so the actual helper
can settle. The intentional failed release normally exits1 after verified prior-state recovery.
Diagnostic success requires on-time recovery barrier, child closed with expected status1 and
the expected verified-prior-state diagnostic plus independent final source/marker/image/container
proof. Unexpected status0 must fail; other nonzero statuses and signals must remain distinguishable.
A late barrier or later expected exit1 cannot turn an initial120s timeout green. Missing/invalid
evidence cannot mask an original failure. Report-write failure must not mask a known nonzero result.

Bound later observation/settlement separately and retain a hard outer watchdog. Keep the entire
native job within six minutes including fixture setup and focused contracts. If settlement is
unproved, preserve the fixture and report124/uncertainty; do not delete active state or signal
unproved numeric process identities. Disposal belongs to the private diagnostic environment.
The new job may be added to the existing prototype-only diagnostic workflow after review, but
the two existing jobs, their deadlines, commands and the canonical workflow stay unchanged.

### Testing Decisions

Use real temporary files/archive verification for prepared-state and final-state proof, and real
finite children for the observation/result seam. Test current-state reconstruction, missing or
contradictory metadata, stale-tree-only non-success, on-time expected exit1, late expected exit1,
unexpected exit0/23, signals, launcher exit with inherited pipes, bounded unsettled children and
report-write failure. Exercise the actual CLI result seam rather than only a detached mapper.
Pin local Node22.23.2; Linux focused contracts may use the established offline cached fixture.
Do not execute the actual Linux recovery on the known incompatible local flock environment.
Root owns fresh independent reviews, exact-source provenance, focused gates, publication to the
authorized branch and actual native feedback. No green production or deployment claim follows
from diagnostic contracts. Existing production/default-test bytes remain unchanged.

### Out of Scope

No production helper changes, original-test edits, raised limits, weakened cleanup or identity
guards, new daemon/cache, dependency download, unrelated local environment repair, VPS access,
artifact packaging, paid provider action, workflow rerun/cancellation or installation.

## Match recovery diagnostic metadata to the real helper umask

### Problem Statement

Native7's reduced recovery reproduces the original120s timeout at120020ms. It later reaches
the recovery barrier at199258ms and closes the real helper with expected status1/restoration
diagnostic at238706ms, but the independent final-state proof fails. The diagnostic currently
constructs frozen files0444 and expects recovered files0644. The actual deploy/rollback shell
uses umask077; a root-run offline Linux probe through the real canonical archive producer and
extractor confirms extracted0600 and frozen0400. This is a separate diagnostic-contract defect,
not the cause or a repair of the original production timing failure.

### Solution and User Stories

Correct the diagnostic's exact metadata model and protect it with a real masked-extraction
regression. Preserve the timeout failure and every other independent proof requirement.

1. As the owner, I want a genuine restoration distinguished from a mistaken test expectation.
2. As the maintainer, I want prepared file permissions derived from actual helper behavior.
3. As the maintainer, I want finite successful fixtures to reproduce the real extraction mask.
4. As the owner, I want late recovery to stay a failed timing check even when restoration verifies.
5. As the maintainer, I want incorrect broad permissions rejected, not accepted as alternatives.
6. As the owner, I want this diagnostic correction kept separate from production changes.

### Implementation Decisions

Reuse the existing prepared-state and finish-attempt seams. The imported rollback-only base
fixture is independently checked using its existing model before conversion; do not modify that
older diagnostic in this slice. Transform only the new recovery fixture to the actual frozen
0400 current-file model and require0600 after real recovery. Marker0600, directories0700 and
all retained identity/inventory/byte checks remain exact and unchanged. No acceptance ranges.

Use a real canonical archive and extraction in a finite isolated child with inherited umask077
to establish the model, avoiding process-global umask changes in a concurrent test runner.
Finite recovered fixtures must derive actual source bytes/modes from this real extraction path
instead of forcing the expected mode with chmod0644. Keep the existing28 behavioral contracts
and their assertions; update only expectations shown wrong by real helper behavior, add explicit
regressions rejecting0444 prepared and0644 recovered current files. Preserve all result status,
expected diagnostic, closed-child, auxiliary124, stale-marker and bounded-output contracts.

Do not add general-purpose logging or new production seams. If another final-state assertion
fails after this correction, retain the failure and report it rather than broadening the scope.

### Testing Decisions

First add/run a real masked-extraction comparison that fails against the published diagnostic.
Then correct the model and run all focused contracts on pinned Windows22.23.2 and cached offline
Linux22.23.1; POSIX mode assertions skip explicitly on Windows. Use existing short finite-child
test seams only. Do not rerun real local Linux flock/recovery in the known incompatible container.
Root owns independent two-axis review, exact LF/source provenance, existing full-gate evidence,
publication to the authorized prototype branch and native feedback. The original120s check and
full canonical CI remain authoritative; a correctly failed diagnostic is not deployment clearance.

### Out of Scope

No production/default-test or workflow edits, modified archive semantics, deadline increases,
authority bypass, real local recovery, external downloads, VPS mutation, release packaging or
deployment. No claim that the native final-state mismatch is exclusively this defect until a
corrected native run proves all remaining final-state assertions.

## Identify the exact rejected recovery final proof

### Problem Statement

Native8 on ea00224 still fails the unchanged120s recovery observation at120017ms. The real
helper later closes with expected status1 and restoration evidence at242164ms, but independent
finalState remains not-proven with auxiliary null. Correct0400/0600 diagnostic permissions
were necessary but insufficient. The current catch discards which proof failed, so another
correction would be speculation. The precise rejected proof is not yet known.

### Solution and User Stories

Report one static, allowlisted proof-stage identifier at the existing final result seam, without
publishing error text, paths, file values, environment, tokens or child streams.

1. As the owner, I want to know which independent check rejects restoration before another fix.
2. As the maintainer, I want the first failing proof distinguishable from later unexecuted checks.
3. As the owner, I want the original timeout and failure status retained, not hidden by diagnostics.
4. As the maintainer, I want every existing metadata, identity, byte and inventory proof preserved.
5. As the owner, I want logs to contain fixed diagnostic labels only, never private file contents.
6. As the maintainer, I want a real finite file mismatch to prove the reporting through the CLI seam.
7. As the owner, I want unsettled children to remain status124 even if reporting fails.
8. As the maintainer, I want success, skipped proof and a failed proof distinguishable.

### Implementation Decisions

Reuse the existing finish-attempt, current-state verification and fixed Docker proof seams.
Introduce bounded stage metadata only; do not catch-and-continue inside proof assertions.
Keep the original order and all assertions, expected modes0400/0600, statuses, timing limits,
auxiliary settlement precedence and output limits. A failed proof may expose its static stage,
not its Error.message, stack, expected/actual values, dynamic filenames or command arguments.
Use a finite source-owned vocabulary with a safe unknown fallback; success and a proof not
attempted must not carry a failure label. Cover each distinct current-state assertion group and
the four fixed Docker inspections closely enough to avoid a second broad uninformative label.
Do not add callbacks permitting tests to replace the actual proof. Changes stay diagnostic-only.

### Testing Decisions

At the existing finish-attempt seam, first demonstrate RED for a real finite restored fixture
whose file metadata/content/inventory is deliberately mismatched. Then assert nonzero result,
the exact first failing static stage and absence of a private sentinel from all emitted rows.
Cover representative early and late file proofs and Docker proof failures, with all prior31
contracts retained. Assert success/no-attempt labeling, raw-error non-disclosure, bounded output
and unchanged auxiliary124/report-failure priority. Run focused pinned Windows and cached offline
Linux contracts; no real local flock/recovery in the known incompatible container. Root integrates
reviews, existing full-gate evidence, authorized prototype publication and native feedback.

### Out of Scope

No correction of the newly revealed proof or production timing in this slice; first report the
observed cause. No assertion weakening, production/default-test/workflow edits, deadline increase,
dependency download, VPS mutation, release packaging, deployment or readiness declaration.

## Make the hermetic Docker reference probe truthful

### Problem Statement

Native9 first rejects temporary-release-absence after all earlier restoration proofs pass.
The real helper probes exact image references using image-ls, while the shared hermetic Docker
factory lacks that command and returns empty success by default. A root-run23ms Linux repro
builds a candidate, successfully inspects its exact ID, then receives empty image-ls output.
This contradicts the state just created and makes production cleanup treat the owned tag as absent.
It is a proven fixture protocol defect, not yet evidence that the original120s timing is fixed.

### Solution and User Stories

Make the existing hermetic image lifecycle answer the production reference probe consistently,
then prove an owned reference is actually removed instead of bypassing the final absence proof.

1. As the owner, I want a failed recovery check to reflect the app/helper rather than a lying fixture.
2. As the maintainer, I want a built exact reference visible to both inspect and list.
3. As the maintainer, I want an absent reference represented by successful empty list output.
4. As the owner, I want cleanup to remove only the owned temporary reference.
5. As the maintainer, I want removal observable by the same listing and the backing state.
6. As the owner, I want stable image/container state preserved when a temporary tag is removed.
7. As the maintainer, I want both current and candidate synthetic releases covered.
8. As the owner, I want all original concurrency, timing and restoration assertions retained.

### Implementation Decisions

Repair the shared hermetic Docker factory, not production helpers or only a diagnostic wrapper.
Reuse the current synthetic lifecycle model and implement the exact fixed image-ls query used
by the real reference probe, with truthful present/absent semantics and bounded explicit matching.
Preserve existing command behavior unless a minimal consistency correction is demonstrably
required for this lifecycle. Do not add a general Docker emulator or permissive success for
malformed listing requests. Do not remove the independent temporary-release-absence assertion.
No timing, readiness-attempt, authority, cleanup ownership or canonical test relaxation.

### Testing Decisions

Add short default-suite contracts alongside the factory that invoke its real generated Bash.
First run RED before changing the factory: build/inspect/list disagree. Then cover both releases,
empty-before-build, present-after-build, absent-after-owned-removal, stable/container retention
and malformed/unsupported list shape failure. Reuse the existing finite lifecycle test style.
If feasible, invoke the unchanged real remove-owned-reference function with a finite direct
command adapter to demonstrate its probe/remove/reprobe sequence; this is not supervisor proof.
Keep every old test/assertion unchanged. Run focused Windows and cached offline Linux contracts,
plus both existing reduced diagnostic contract suites. Do not retry actual local Linux flock
in the known incompatible environment. Root owns full canonical native feedback, independent
reviews and authorized branch publication; no deployment clearance until genuine gates pass.

### Out of Scope

Production changes, performance optimization, broader test-architecture refactor, relaxed old
assertions or increased120s deadline, workflow changes, dependencies, VPS mutation, packaging
and deployment. If a new proof fails, report it rather than widening this slice.

## Measure failed-readiness supervision cost

### Problem Statement

The original recovery barrier still exceeds120s after genuine earlier optimizations. Source
shows60 readiness probes and59 supervised intervals for a failed candidate. The hermetic sleep
returns immediately, so the cost may be repeated supervision rather than intentional waiting.
Native9 phase progression spans106098ms first up to173817ms recovery, but this is not a direct
measurement of readiness alone. The next performance correction must be based on an actual
component measurement, not an inferred per-command multiplication.

### Solution and User Stories

Provide a local-only fixed diagnostic that measures the unchanged readiness function under
the real installed descriptor-backed supervision chain, without a deploy or rollback.

1. As the owner, I want the delay attributed before another production change.
2. As the maintainer, I want first-attempt readiness separated from a fully failed candidate.
3. As the maintainer, I want actual curl and interval counts to verify the exercised path.
4. As the owner, I want all60 attempts and existing deadlines preserved during measurement.
5. As the maintainer, I want real installed-source provenance, not an unguarded substitute.
6. As the owner, I want the measurement confined to disposable synthetic state.
7. As the maintainer, I want unexpected child failure distinct from expected readiness failure.
8. As the owner, I want no claim of native end-to-end success from a local component benchmark.

### Implementation Decisions

Reuse the established component diagnostic bootstrap and verified hermetic fixture. The fixed
public CLI accepts no arguments, uses an allowlisted minimal environment and network-free
fake commands. Invoke the unchanged common readiness function through actual installed
descriptor-backed run-bounded calls; do not replace production supervision or reduce attempts.
Prepare and verify all synthetic state before timing. Measure one ready-first and one
failed-candidate case, recording elapsed time, expected return status and actual probe/interval
counts. Counting in the private fake commands may add bounded observation but must preserve
their existing return behavior. Never publish state contents, arbitrary paths or command streams.
Report only bounded static labels, counts, durations and source digests. Unexpected helper
failure, missing counts, timeout or reporting error must remain nonzero. Preserve uncertain
private fixtures for disposable-environment retirement; no signal-by-guessed-PID cleanup.

### Testing Decisions

Use finite child/result tests for exact output shape, count/status mismatches, bounded output
and error priority. Then run the real fixed component on the already cached offline Linux
runtime, with the established immutable-source verification, minimal environment and no host
writes. An expected failed readiness result is valid measurement only when independently
verified60 curl/59 interval calls and complete child settlement agree. Record the baseline
and actual source hashes; do not alter production in this ticket. No actual local flock run.

### Out of Scope

Optimizing readiness, PostgreSQL authority or supervisors; changing production/default tests/
workflows; relaxing120s original barrier or any guard; full deployment/recovery, dependencies,
network calls from the fixture, VPS mutations, packaging or deployment.

### Review clarification — inner command outcomes

The original readiness function intentionally treats any failed probe as not-ready, including
a supervised timeout. Exact fake-call counts alone cannot distinguish those failures from the
intended synthetic curl status1. The component diagnostic must independently observe each real
bounded curl/interval completion and reject an unexpected status even if unchanged readiness
folds it into its final1. A private observation-only shell adapter may call the exact original
run-bounded implementation one-for-one with unchanged arguments and return the same status;
it must not replace supervision, shorten attempts, alter installed/source helper bytes or hide
the observation overhead. Verify the exact expected count/order/status sequence and remeasure
after adding this observation. Cover silent inner timeout/unexpected failure folded to final1
with finite RED/GREEN contracts before claiming the diagnostic complete.

## Measure the repeated active-snapshot file prefix

### Problem Statement

Readiness alone costs~38–39s in the local failed path, but native activation can already exceed
120s before that loop starts. The repeated active-snapshot verifier also launches several pure
file/metadata checks separately before its Docker/readiness checks. No direct measured saving
has yet been established for combining those checks. Avoid broad supervisor or timeout changes.

### Solution and User Stories

Measure the complete unchanged active-snapshot verifier and its exact ordered file-only prefix
under the same installed inherited supervision. Use the evidence to identify a bounded next
production composition, not to declare this diagnostic a repair.

1. As the owner, I want delays before activation addressed as well as readiness retries.
2. As the maintainer, I want actual unchanged snapshot behavior measured on verified synthetic state.
3. As the owner, I want archive, marker, tree and protected metadata checks retained.
4. As the maintainer, I want the file-only portion separated from external Docker/readiness work.
5. As the owner, I want a concrete measured next proposal, not a generic command runner.
6. As the maintainer, I want unexpected failure, timeout or incomplete settlement to remain failure.
7. As the owner, I want no network or live-server operation in these measurements.
8. As the owner, I want previous default tests and their120s assertions untouched.

### Implementation Decisions

Reuse the existing verified candidate fixture and installed descriptor-backed source-provenance
pattern. Capture runtime, release store and PostgreSQL authority before timing. All production
helpers remain byte-identical. Measure three full snapshot invocations, plus three invocations
of the exact ordered file prefix: composed runtime/marker authority, release-store identity,
exact active SHA marker and comparison, retained release pair, expected-archive SHA comparison,
and real active-tree verification. Execute the same real functions and preserve their order and
failure behavior; verify the measured prefix agrees with the current source at the split before
Compose/Docker checks. This is an observation seam, not a replacement production function.

Use a fixed no-argument local CLI, bounded private state, minimal allowlisted environment and
the existing immediate fake external commands. Independently verify candidate state before and
after, known successful child settlement, source closure and real first-attempt readiness for
each complete snapshot. Any observation overhead must be explicit. Never emit raw arguments,
private paths, authority records, streams or errors. No guessed-PID cleanup. Keep at most a small
fixed number of rows and an enclosing disposable-container deadline.

### Testing Decisions

Finite public-result/CLI contracts first: reject incomplete sequence, wrong case/status, malformed
or excessive output, unexpected command failure and timeout; output errors cannot erase failure.
Run the fixed measurement with existing cached offline Linux only. Record exact source/runtime
digests and all measured values; full and prefix measurements are separate runs, not additive
timings or hardware-normalized native predictions. Conclude with the smallest concrete next
composition proposal and its required security/order/status regression tests if worthwhile.

### Out of Scope

Production edits, optimizing readiness or supervisors, hash caching, timeout/attempt/guard changes,
workflow changes, actual local flock/deploy/rollback, downloads, VPS mutations and packaging.
No new general-purpose fixture framework or architecture rewrite. Root owns native results,
independent reviews, checkpoint and publication. Prior whole-suite evidence is retained; this
diagnostic-only slice does not repeat the long Windows suite.

## Compose the measured active-release file checks

### Problem Statement

The verified local file prefix costs about 2.06–2.37 seconds per snapshot, with six separate
supervised command admissions. Four adjacent file checks can share a single process while
retaining their real filesystem work. This is a modest measured opportunity, not an assertion
that the original native 120-second timeout will be resolved by it alone.

### Solution and User Stories

Use one fixed active-release-files verification operation for that four-check tail. Leave the
two preceding authority checks and all following external runtime checks in their current places.

1. As the owner, I want less process-launch overhead without dropping integrity checks.
2. As the maintainer, I want the active marker checked before inspecting retained files.
3. As the owner, I want the retained archive and its checksum to receive all existing proofs.
4. As the maintainer, I want the separately supplied expected archive hashed afresh, not cached.
5. As the owner, I want missing, extra, linked or modified application files still rejected.
6. As the maintainer, I want authority-violation and recovery decisions to remain unchanged.
7. As the owner, I want unsuccessful verification to stop before Docker or readiness work.
8. As the maintainer, I want a real installed-chain comparison, not a process-count prediction.
9. As the owner, I want the original tests, deadlines and owner-only deployment gate retained.

### Implementation Decisions

The fixed operation accepts only the app directory, retained release store, expected SHA and
independent expected archive required by existing callers. It performs, in order: the existing
canonical active-marker read and SHA comparison; the existing retained-pair verifier with its
active role, exact archive/sidecar relationship, private metadata, content and archive checks;
a fresh independent expected-archive digest comparison; the existing real active-tree verifier.
Do not substitute one archive digest for another or reuse previous successful verification.
Prefer existing real primitives. Any small bounded digest reader must preserve regular-file,
fresh-byte and fail-closed semantics; no generic command batching interface or injected command.

Keep the initial Compose/runtime/marker authority reproof and release-store identity reproof
unchanged and outside the composition. They set authority_violation on failure; the four-check
tail does not. All tail failures keep the existing shell mapping to 1, including timeout or
signal outcomes from the enclosing unchanged supervisor. The aggregate uses the existing
60-second command limit, never a larger sum. Docker, PostgreSQL, readiness, final marker/store
checks and every other caller remain ordered and unchanged. No cached authority or hash proof.

The existing fixed snapshot diagnostic may recognize exactly the old and the new source
shapes so the same measured seam can compare before and after. It must bind the selected
observation sequence to the verified installed source, require all actual inner statuses and
state proofs, and preserve every old rejection case. Keep old-shape finite coverage and add
new-shape coverage. This is a narrow source-shape evolution, not permission for arbitrary
layouts, commands, environment inputs or success based on guessed command counts.

### Testing Decisions

Pre-agreed seams: the real file-verifier module/CLI on disposable canonical files, its public
shell caller with finite supervised outcomes, and the fixed installed snapshot measurement.
Follow RED then GREEN in small vertical slices. Test success and exact CLI arity; absent,
malformed or mismatched active marker; retained archive/sidecar unsafe type/link/mode/owner,
bytes and canonical archive contents; independently mismatched or replaced expected archive;
tree missing/extra/changed/linked entries. Prove fresh checks on subsequent calls, first-failure
order and that failure cannot run later external checks. Prove both initial authority failure
flags and tail nonzero mappings (ordinary failure, 23, 124, signal) remain unchanged.
Use real filesystem/archive primitives, not mocks of those internal collaborators.

Retain all existing default tests and original 120-second assertions unchanged. If a diagnostic
source-string assertion evolves, preserve its exact old-shape rejection coverage and add the
new exact shape rather than accepting arbitrary text. Run focused Windows/Linux tests and the
same fixed installed measurement after freeze. Root performs independent two-axis review,
repository lint/check, a fresh full gate for production changes, and native acceptance after
publication. Report measured before/after separately; no guaranteed native speedup claim.

### Out of Scope

Readiness/supervisor optimization, executable hash caching, new recovery protocols, host-lock
changes, archive-format changes, timeout/attempt/guard relaxation, old default-test or workflow
edits, generic batching/framework work, local actual-flock retries, dependencies, packaging,
VPS mutation or deployment. Existing unrelated files and historical recovery artifacts remain
untouched. A failed security/order equivalence means do not land the optimization.

### Compatibility clarification — preserve all five caller mappings

Inspection identified one implementation-coupled default assertion: the retained-pair caller
mapping test extracts five literal legacy pair-call expressions from the shared shell source.
The snapshot optimization intentionally replaces one of those five expressions with the
composed active-files call. Do not preserve an obsolete call as dead code or perform the pair
work twice merely to satisfy the source scanner.

This one existing finite mapping test may recognize the four remaining pair-call expressions
and the single real composed snapshot call. Keep its expected five common caller outcomes,
all other scripts' exact counts/outcomes, all injected statuses, and every no-continuation
assertion. Explicitly reject missing/extra composed call sites; the test must still exercise
five actual common-script expressions, not a reduced count or a fabricated replacement.
Add real-file pair failures at the composed seam in the new tests. No test is deleted or
skipped and no timeout or failure assertion is relaxed. This exact migration supersedes only
the blanket no-default-test-edit restriction for that source-call enumeration; all other
default tests and the original real-flock scenario remain byte-identical.

## Owner-approved recovery observation budget — 2026-09-06

### Problem Statement and Solution

Native11's real-flock scenario times out waiting for recovery after 120013ms. Its separate
recovery observation reaches the barrier at 197775ms and independently proves the restored
previous state after the helper closes at 237423ms. A longer observation does not speed up
recovery. The owner explicitly replied «разрешаю» to the proposed test-only 120-to-300-second
change, with all other assertions and production limits retained.

### User Stories

1. As the owner, I want the full recovery test to observe the already measured slower path.
2. As the owner, I want lock exclusion, prior-state restoration and cleanup still proved.
3. As the maintainer, I want only this recovery wait changed, not every test timeout.
4. As the owner, I want later failures reported honestly and live deployment kept separate.

### Implementation Decisions

Change only the recovery-barrier wait in the canonical real Linux flock integration scenario
to an explicit 300000ms budget using its existing timeout argument. Keep the generic 120000ms
default and the build, rollback/tree and killed-build waits unchanged. Retain early-exit
detection, failure cleanup, competing-operation status75, expected recovery status1, prior
state proofs, killed-leader/descendant checks and every subsequent assertion unchanged.
Add only a short rationale comment; do not introduce a timeout abstraction or diagnostic layer.

This explicit owner decision supersedes the earlier no-timeout-change restriction solely for
that recovery observation. Production transaction1800s, recovery600s, command60s, readiness
attempts/interval and every other production limit remain byte-identical to the published
baseline. This is not an approval of a production recovery SLA or permission to deploy.

### Testing Decisions

Use the existing real scenario as the behavioral seam. Verify the exact narrow source diff,
syntax/lint and existing finite observer contracts. Run the mandatory full local repository
gate once on the frozen changed source, then obtain native full-scenario and canonical CI
results after publication to the already authorized prototype branch. A Windows platform
skip does not prove Linux flock behavior. Keep historical reduced diagnostics at their old
120-second threshold as comparators, and label their result separately from new acceptance.
No fake-clock speedup, removed assertion, skip, workflow threshold change or local PID0
workaround is permitted. Independent Standards and Spec reviews use published a1ae985 as base.

### Out of Scope

Production code, new performance optimization, other timeout budgets, dependencies, pipeline
rewrites, new release archives, VPS mutation and deployment. If a source-bound diagnostic
cannot consume this exact change without further edits, report it before expanding scope.

## Owner-approved scenario observation budgets — 2026-09-06

### Problem Statement

The recovery-only300s change is published, but native12 stopped at the earlier rollback/tree
120010ms barrier. The owner now explicitly permits the proposed five-minute observation for
the other three barriers in the same full integration scenario. Separately, completed CI136
reached recovery but its process exited125 after133523ms, before the300s limit. The new
observation policy must not be presented as a fix for that early-exit failure.

### Solution and User Stories

1. As the owner, I want all four barriers in the one real-flock scenario observed for up to300s.
2. As the owner, I want the same competing-operation, restored-state and cleanup proofs retained.
3. As the maintainer, I want the default and finite-test budgets to remain unchanged.
4. As the owner, I want early process failures reported without waiting for or suppressing them.
5. As the owner, I want publication and CI evidence distinguished from installation or deployment.

### Implementation Decisions

Use the existing explicit timeout argument at the initial-build, rollback/tree and killed-build
waits, each300000ms; retain the already explicit recovery300000ms. Only these three arguments
and at most one brief scope/rationale comment change. No constant abstraction or refactoring.
Keep the generic120000ms default, finite observer budgets, immediate early-exit detection,
every lock/status/identity/order/cleanup assertion, and all production/workflow limits intact.
This owner decision supersedes only the earlier recovery-only restriction for these three
additional observation calls. Baseline is published0f953438da136e6b03796338c50880d6252c6100.

### Testing Decisions

The existing real-flock scenario is the agreed behavioral seam, with native12's original
120010ms rollback failure retained as baseline. This is an explicitly approved acceptance
budget change, not new product behavior; no tautological timeout test or fake-clock substitute.
Run the changed file and existing native observer contracts with pinned Node22.23.2, syntax,
scoped lint and source-consumer compatibility inspection. Fresh independent Standards/Spec
reviews then mandatory lint/check/test once on frozen sources before commit/publication to
the already authorized prototype branch. Obtain actual full native and canonical CI outcomes.
Historical reduced diagnostics keep120s and are separate comparators, not300s acceptance.
The known CI136 early exit125 remains an unresolved independent acceptance blocker; root may
inspect it read-only while the bounded patch is implemented, without changing its assertion.

### Out of Scope

Production code/deadlines, other tests' criteria, retries/skips, workflow changes, new diagnostic
frameworks, dependency installation, live state, packaging, upload and deploy. Do not widen the
patch to address exit125 without a separately grounded in-scope repair decision.

## Owner-approved early-exit diagnostic — 2026-09-06

### Problem Statement

The owner explicitly replied «Разрешаю» to a separate diagnostic change to the test,
without changing the server, timers or protective checks. Native13 exits125 before the
recovery barrier at170159ms (CI136 similarly133523ms). The test currently reports only the
last1024bytes of stderr, occupied by a recovery-handoff tail rather than the initial message.
This permission is for observing the cause, not a guessed repair of the production supervisor.

### Solution and User Stories

1. As the owner, I want the initial error retained even when a long handoff follows it.
2. As the maintainer, I want the existing output tail retained for comparison.
3. As the maintainer, I want byte counts to make omitted output explicit.
4. As the owner, I want diagnostics to preserve the original failed result and every timeout.
5. As the owner, I want finite local evidence distinguished from the actual Linux cause.
6. As the owner, I want no server or production-source change hidden in diagnostic work.

### Implementation Decisions

Extend only the existing lock-test lifecycle report with a bounded stderr head (at most
1024UTF8bytes) and total stderr byte count. Preserve the existing stderr and stdout tail
fields and the established debug prefix. No full environment or unrestricted stream dump,
new logging framework, production hook, timer, retry or exception-suppression change.
The diagnostic is read only on the existing failure/evidence path; child execution, signal
delivery, lock behavior and cleanup must remain identical.

### Testing Decisions

Use the existing real finite-child observation seam: a real Node child emits a known initial
message followed by a long synthetic tail and exits125 before a missing barrier. Assert the
original early-exit failure/status, visible initial message, retained tail, truthful byte count
and UTF8byte bounds through the emitted diagnostic. Exercise short/empty and multibyte output
without mocking internal collaborators or weakening existing tests. Red before green for the
diagnostic omission, not a claim to reproduce or repair the production exit125 itself.

The original Linux scenario is already red in two actual runs, but its fast minimal cause
loop does not exist yet; this diagnostic sharpens that loop before any production hypothesis.
The reduced recovery passes final-state proof, so it is not substituted for that failing seam.
All four300s barriers, default120s, finite waits, status75/1/70, descendant checks and cleanup
criteria stay unchanged. Review against published d77870c; run focused contracts, independent
Standards/Spec reviews, and mandatory lint/check/test before authorized-branch publication.
Read the resulting actual Linux and CI evidence without turning a diagnostic pass into
deployment clearance.

### Out of Scope

Production source and limits, workflow changes, weakening/skipping tests, dependency changes,
new release archives, SSH, installation and deployment. If the stderr head still lacks the
underlying reason, report that boundary honestly rather than assuming a supervisor cause.

## Owner-approved controller disposal repair — 2026-09-06

### Problem Statement

Owner explicitly approved repairing this service mechanism locally and in CI, without live
server actions. Native14 and CI138 reproduce recovery exit125 before300s; the initial stderr
reports controller disposal failure after session absence was established. Production CLI
omits the nested error, so the low-level cause is not known. Diagnostic33 is complete but
does not repair deployment. The owner subsequently requested a clear scope and time estimate;
no extra feature or waiver of deployment acceptance was requested.

### Solution and User Stories

1. As the owner, I want one evidence-backed repair that permits safe installation/recovery.
2. As the maintainer, I want a short real-command reproduction before another full CI cycle.
3. As the maintainer, I want the first disposal failure, not a secondary cleanup failure.
4. As the owner, I want completed sessions retired without losing necessary recovery evidence.
5. As the owner, I want conflicting/foreign/unproven resources to remain protected.
6. As the owner, I want timers and existing tests kept intact, not weakened for green status.
7. As the owner, I want real native and canonical acceptance, not Windows skips as proof.
8. As the owner, I want the existing UI, database and live server left unchanged during repair.

### Implementation Decisions

Start from the existing supervised-command public API and its real owned POSIX controller,
spawning a finite actual command in a private disposable control root. Read the retained
nested error through the API before modifying the CLI. If the simple case passes, restore
only relevant repeated-command/inherited-authority context until the failure is reproduced.
The prior full scenario is an actual red loop, but too slow for cause isolation; do not
substitute the known Docker Desktop flock PID0 refusal for the native failure.

Modify the smallest production-helper boundary supported by a red regression. A bounded,
nonsecret causal diagnostic is within this repair permission if the actual first cause cannot
be captured otherwise. No arbitrary command arguments, environment, controller tokens or
recovery-authority values in new logs. No broad error-framework/architecture rewrite.
Publish reviewed source only to the already authorized prototype branch for CI; no new
live archive, installation, SSH, recovery command or deployment.

### Evidence-led decomposition of the repair

The bounded real-command experiment now reproduces disposal failure on command1025, with
session absence proved and first cause `POSIX session tombstone reservation namespace is
exhausted`. The preceding1000 commands and a20-pair actual fd9/sanitized-chain comparison
pass. This proves a capacity mechanism, not that it caused native14/CI138, whose CLI omitted
the nested error. No quota increase, guessed lifecycle fix or automatic evidence deletion follows.

Ticket34 therefore delivers safe causal visibility plus actual native confirmation. Its CLI
catch adds a bounded first-cause chain using allowed error names/codes and line/column within
known supervisor source basenames only. No raw nested messages/stacks, arbitrary arguments,
environment or authority values. Prefer the original aggregate branch over secondary retries;
bound traversal and output, preserving the original top-level message, status and lifecycle.
Use a real finite CLI child and filesystem refusal for RED/GREEN of diagnostic omission,
explicitly not a reproduction of the still-unobserved native inner cause.

Ticket35 then uses a new implementation worker to repair the cause actually confirmed in CI,
with a correct-seam regression and unchanged native acceptance. The owner's existing repair
permission covers this decomposition; no new approval is needed merely for the internal step.
One ticket/worker/commit remains the implementation boundary. Neither diagnostic success nor
Windows platform skips constitute repaired deployment or a new release candidate.

### Testing Decisions

Use the real supervised-command/controller API plus the unchanged full native flock scenario
as the agreed seams. A finite no-op command and disposable real filesystem are preferred to
internal-control mocks. Keep a narrow failing regression before the minimal fix, prove the
original failure class (or state honestly when a candidate does not reproduce it), and retain
all ownership, no-replace, process-settlement, status and recovery proofs. Targeted tests first;
independent Spec/Standards review then mandatory pinned full lint/check/test on frozen source
before commit. Full Windows process tests require approved outside-restriction execution;
do not repeat ticket33's restricted-taskkill mistake. Actual native/canonical outcomes needed.

### Out of Scope

Product/UI features, VK settings, dependency installation/update, arbitrary deadline changes,
test deletion/skips/retries to manufacture success, live/server operations and public-readiness
claims. Methodical AI validation and operational release acceptance remain separate.

### Owner-approved diagnostic publication acceleration — 2026-09-06

While asking that work continue through status questions, the owner explicitly approved a
narrow process exception: diagnostic-only changes can be committed/published to the already
authorized separate branch after focused tests and independent review, before the full local
suite finishes. Pinned lint/check still apply. Full CI is mandatory and its outcome must be
recorded honestly; this is not a waiver of release acceptance. Behavioral fixes, timers,
protection/recovery changes and deployment keep all complete checks. AGENTS.md records this
exception durably. It covers CLI-observation ticket34, not lifecycle-repair ticket35.

Under this permission, root stopped the identified owned local34 unit process tree and
verified known descendants absent, preserving logs and fixtures. The partial run is neither
a pass nor an application failure. No production code/protection was changed to accelerate it.

### Confirmed native first cause for lifecycle repair35

Native15 on9bfaf7d has now exposed the same namespace exhaustion reached by the real1025-command
reproduction. All three original disposal records identify the frozen POSIX supervisor's2266:11
throw site: tombstone reservation namespace exhausted. This supersedes the earlier hypothesis
qualification, not the requirement for safe authority. Recovery exits125/no signal at167494ms,
afterup-complete withcount1/treepresent. Unchanged full scenario fails; deployment is not repaired.

Repair35 must prevent completed-command accumulation at the existing genuine maintenance or
retirement boundary. Preserve fixed capacity/concurrency reservations, exact root/source/claim
identity, no-replace durability, absence proof and retained unresolved recovery evidence.
No quota increase, blind capability inheritance, pathname deletion or sweep during concurrent use.
First minimize the real public-command regression to a fast, deterministic RED-capable test;
then make the smallest cause-backed change, rerun the long1025-command reproduction and unchanged
full native scenario. Existing owner permission covers this work; full behavioral gates remain.

### Validated maintenance boundary for35

The installed-helper fd8 lease is install-root scoped, but the historical default command
root is shared. More importantly, SIGKILL can release that lease while the outer wrapper and
leaf commands are still settling: fd8 is not passed in wrapper stdio. Therefore neither a
global nor merely installation-scoped entry sweep proves quiescence. Do not implement either.

Use an operation-scoped leaf-command root tied to the existing outer transaction identity.
Routing metadata may identify that root for the actual leaf CLI, but conveys no reclamation
authority and must not forward maintenance capabilities. Different transactions/installations
must not share it. Establish and validate exact root identity through existing ownership
contracts; preserve explicit legacy recovery roots/authority and retained abandoned evidence.
Reclaim only this operation's completed leaf records at its existing proven-settlement boundary
(wrapper closed, writer egress ended, whole session absent, successful disarm), using the real
maintenance lease. No entry sweep and no deletion based solely on a supplied pathname.

This is a bounded repair of the observed cross-transaction accumulation, not a general rewrite
of supervisors or a quota relaxation. Keep the1024 per-root capacity and concurrency tests.
The historical unscoped1025-command/no-maintenance loop must still refuse unsafe reclamation;
the positive long regression must use genuine operation ownership across multiple transactions
and exceed1024 total completed commands, then the unchanged full native scenario must pass.

Leaf-scope ownership must survive a crash through validated association with retained outer
transaction evidence; a pathname or only an in-memory dev/ino is insufficient for explicit
recovery. Keep the outer authority until leaf reclamation succeeds. In explicit recovery,
preserve any newly acquired deadline/session handoff before attempting leaf cleanup, and
tolerate a leaf scope already absent after completed cleanup. Binding a maintenance root can
itself replay deletion records, so defer that binding until the same absence boundary.
Preserve legacy incomplete-settlement recovery; do not impose a new universal DISARMED
precondition on that existing recovery path merely because normal completion requires it.

The minimal implementation retains the verified empty routing directory for reuse by the same
deterministic outer key; it reclaims retired leaf payloads, not that directory's identity.
Therefore cleanup replay must accept already-reclaimed payloads/an empty bound root, while
external removal/replacement of the bound root remains a refusal. There is no new directory
retirement protocol. One empty root per distinct outer key remains within the existing global
namespace bound, not one retained entry per successful leaf command and not unlimited capacity.
The optional exact root binding belongs in the existing durable outer control record; legacy
records without it remain valid. This avoids unknown sidecar records and a second owner protocol.

### Crash-recovery completion within the same35 boundary

The independent real fd8/SIGKILL overlap diagnostic confirms distinct operation roots prevent
transaction B from changing A's live leaf evidence. After all captured A processes disappear,
however, completed-only cleanup correctly refuses the unretired leaf controller. This is a
recoverability gap to close before publication, not a reason to sweep arbitrary residual entries.

Normal completion remains completed-retirement-only. Explicit outer recovery, after its existing
absence proofs, may recover interrupted owned leaf controllers through the existing public POSIX
recovery contract. Each leaf must independently prove its own original session absent; a newly
held fd8 lock or outer absence alone is insufficient. Preserve exact private control identity,
validated original key/directory association, existing claims and resumable retirement. If the
original leaf key is needed after a crash, retain it only in the existing private control record;
do not log its command arguments or create a new authority protocol. Unknown, foreign, replaced,
unproven or irrecoverable legacy evidence remains a refusal with outer handoffs retained.

Removing the optional outer binding must not downgrade a nonempty scoped root to legacy success.
Genuine old controls without scoped evidence remain compatible. The real binding-loss regression
and real interrupted-leaf recovery must pass before the frozen review and full behavioral gates.

A durable reservation-only leaf retirement is existing recoverable evidence: replay that exact
reservation before moving its still-present source elsewhere. Do not replace it with a new slot
and strand the original. A deadline already retired by the existing early-deadline recovery path
must be reported as absent if subsequent leaf cleanup refuses; retain the actual session handoff.

Scope limitation: an interruption before a new leaf's original key/control record is published
can leave an unbound empty or publication prefix. This repair does not invent ownership/key
material or automatically delete that unproven prefix. Preserve it and report recovery required
for explicit inspection. Passing the ready-controller crash case does not claim automatic
recovery of every possible instruction-boundary crash. A new publication/authority protocol
to handle such prefixes is outside this capacity/lifecycle repair.

### CI140 launcher-fixture compatibility within35 — 2026-09-07

The new real transaction import exposes an existing generated-test-stub mismatch: CI140's
current-launcher private-runtime-chain case exits1 before execution because its command
stub omits STAGING_COMMAND_CONTROL_ROOT_ENVIRONMENT. The real packaged command module
exports it. Restore only this fixture's ESM contract; keep all original launcher, runtime
identity and stage assertions. Stub import must not emit a nested-execution marker. Require
exactly one genuine nested marker with the expected runtime identity, after the Bash boundary.
Do not change any production helper, dependency, timeout, skip or host-lock protocol.

The confirmed CI140 failure is the full Linux RED. While local Docker is unavailable, a
bounded pinned-Node diagnostic may extract the exact existing stub, copy real helper modules,
and reproduce both missing-export and import-side-effect failures through actual ESM loading.
This proves only module-linkage/marker behavior, never the Linux launcher or flock chain.
Focused Linux acceptance, independent review and required full prepublication gates remain.
The separate SIGKILL host-operation lock / deferred issue05 remains outside this correction.

### Owner-authorized bounded host-lock diagnosis — 2026-09-07

After the two explicit questions (start local Docker; permit at most60minutes local diagnosis
without mechanism repair/server changes), the owner replied: «разрешаю тебе делать самому».
This authorizes starting the already installed local Docker Desktop and the bounded diagnostic
step. It is not permission to deploy or to integrate the whole previously excluded issue05.

Determine why the unchanged native SIGKILL case reaches HOST_OPERATION_LOCKED/status75 at
staging-release-lock.integration.test.js:1121. First construct a short actual installed-helper
or existing public transaction/common-shell reproduction. Capture the already-discarded
killed-result error category and exact owned marker/owner PID/start-time identity, without raw
arguments, environment, recovery authority or credentials. Prove whether the marker owner is
live or absent and whether cleanup lost its verified Node executable or retained another guard.
Any diagnostic file must be separate under the existing debug directory, not alter production
helpers or weaken tests. No stale-lock deletion, PID-age guesses, timer increases or new lease
integration. Preserve all foreign/unproven state. Return evidence plus the smallest proposed
repair boundary within60minutes; if no tight red loop is possible, say what prerequisite failed.

### Approved transaction-bound host-guard recovery — 2026-09-07

The owner's subsequent «разрешаю» approves implementing and verifying the minimal behavioral
repair locally and on the already authorized prototype CI branch, without server changes.
The completed diagnosis is recorded in host-lock-diagnosis-20260907.md. This approval does
not require reapproval of internal implementation/testing steps and does not authorize deploy.

After the installed transaction controller is killed, a subsequent installed entry must be
able to retire only its proven orphan host guard and reach the existing manual-recovery
status70. Preserve the journal/recovery-required marker and all application data. This is
lock recovery, not automatic restoration or permission to continue the failed deployment.
Live operations must still exclude competitors with75. Generic production lifecycle,
database import/restore and cutover users of the shared namespace retain their protection.

Before allowing a staging shell to mutate protected state, durably bind its exact host-guard
allocation and owner bytes/identity to the original transaction/session authority, invocation
and canonical protected app identity. Use existing private control and recovery contracts
where feasible, with the smallest public interface. An unknown/legacy guard, an incomplete
unbound publication, a foreign/replaced object or missing evidence must remain refused.
PID absence, age, a pathname, a newly acquired fd8 lease or outer-session absence alone do
not authorize retirement. The original owned leaf sessions must also settle through their
existing exact recovery proofs. Cross-operation lookup must use the old guard's durable
association, not the new rollback's arguments or a permissive directory sweep.

Retirement runs under genuine installed quiescent-maintenance ownership. Retain owning
recovery authority until the exact host guard is durably retired; crashes during association,
recovery and retirement must be resumable or explicitly fail closed without touching foreign
state or opening an unguarded mutation window. Preserve an existing verified marker byte-for-
byte; if an orphan predates marker publication, durably publish an exclusive identity-bound
fail-closed marker before retirement. Pre-journal workspaces/reservations are not proven clean
by journal absence. Do not clean them automatically or continue normal application changes.

Prefer this bounded transaction/guard repair to wholesale integration of the separate untracked
issue05 typed-lease/JSON-journal design. That design's JOURNALED release refusal is not directly
compatible with the required marker-retained/status70 outcome. No new automatic rollback,
global lock migration, provider behavior, timer/quota changes or relaxed verifier is included.

Acceptance is additive TDD at the actual public transaction/common-shell/installed seam:
normal success, live contention75, killed-controller recovery to70 with marker/data preserved,
pre-journal conservative refusal, exact replay/interruption and foreign/ABA refusal. The
existing native installed flock SIGKILL test and its original five-second contention loop
remain unchanged. Docker Desktop holder0 is a known platform limitation, not acceptance;
cached Linux22.23.1 can run diagnostic real-fd8 Python-exec fixtures, whereas acceptance uses
pinned22.23.2 and canonical/native CI. Independent Standards and Spec reviews and full pinned
lint/check/test are required before a scoped commit/push. No archive or live action.

Private cleanup trust boundary: the shared canonical host-guard name is contested by other
host-operation clients. Claim it with no-replace movement and verify the original allocation
after movement before any deletion. Bind-ingress, original control/sidecar and pre-existing
receipt replacements remain refusals. A validated, single-owner0700 receipt is a private
protocol namespace under the same genuine maintenance/exclusive-writer assumptions as existing
POSIX maintenance cleanup; other host-operation clients never use it. Use its verified opened
directory for exact bounded disposal. This bounded repair does not promise race resistance
against an arbitrary same-UID/root process replacing private receipt entries at the final
unlink/rmdir syscall after exclusive ownership has been proved. Such an adversary would also
invalidate existing private control cleanup. Do not add perpetual receipts or a global garbage
collector to claim that stronger threat model. Interrupted receipt disposal may retain the
reserved name and explicitly refuse future staging entries; automatic recovery of every such
prefix is not part of36. Never describe that refusal as a completed deployment or data restore.

### Approved release-batch working-directory repair — 2026-09-07

#### Problem Statement

The owner approved the separate release-test launcher repair and normal publication to the same
prototype branch, without server actions: «Разрешаю, сколько работы еще до того как я отдам
продукт первым ученикам?». CI142 on6b2276e passed all unit tests and build/artifact checks but
could not start the first Chromium scenario because its relative path resolved from '/'. A real
public batch/bounded-child diagnostic reproduces that exact failure in3.31seconds. The old
host-guard/runtime errors are resolved, not re-opened by this next integration boundary.

#### Solution and User Stories

1. As the owner, I want the release tests to launch from their validated project checkout so
   the existing browser scenarios can run against the already built application.
2. As a release runner, I want relative scenario paths to resolve identically before and after
   the maintenance relaunch, including the PWA predecessor lane.
3. As the owner, I want genuine process/lock and cleanup protections retained while correcting
   path resolution, so a testing repair cannot weaken deployment safety.
4. As the owner, I want exact failed and successful gate evidence distinguished, so a passing
   short regression is not misrepresented as product or live-server readiness.

#### Implementation Decisions

- Correct the composition at the public maintenance batch boundary: explicitly launch each of
  its two existing supported clients from the already validated checkout. Keep the lower-level
  generic launcher's neutral default, opaque binding and supported-lane inventory unchanged.
- Do not add a working-directory option, new configuration or a new lifecycle layer. Reuse the
  validated scope's canonical checkout where available; do not trust an unrelated ambient cwd.
- The existing release inventory and PWA relative-path resolution must work through this same
  composition. If evidence shows a further runner-specific correction is necessary, keep it
  strictly limited to project-relative path resolution and report the exact reason first.
- Existing Windows/non-Linux behavior, environment stripping, fd8/identity/authority checks,
  session containment, timeouts and cleanup contracts remain unchanged.

#### Testing Decisions

The approved seam is real public maintenance batch → consumed binding → bounded Node child
resolving a relative checkout file. First capture an additive failing regression against the
unchanged production code, then make the smallest fix and prove the same child executes from
the checkout. Cover both supported lanes, an unrelated caller cwd and the dependent PWA path;
expected paths come from fixture identity, not a copy of the production calculation. Keep
existing factory and supervisor tests intact. Use actual Linux processes/locks; the known
Docker Desktop holder0 bridge may support offline diagnostics but cannot replace genuine
Linux CI acceptance. No browser/paid calls are needed for the short causal regression.
Independent Standards and Spec reviews, pinned full lint/check/unit before commit, scoped
source/history scans and exact-SHA full canonical/platform CI remain required. Do not repeat
unchanged completed gates just to collect duplicate evidence.

#### Out of Scope

No UI redesign, product/API/data/schema changes, library installation, dependency updates,
timer increases, skipped/weakened existing tests, generic lock repair, history rewriting,
new branch/main merge, packaging, live server connection, helper installation or deploy.
The owner's readiness question is a read-only audit/report, not permission to waive their
experimental/strict release requirements or execute owner-only steps.

### Approved autonomous completion of the first release step — 2026-09-07

#### Problem Statement

The owner now authorizes the whole first step: «выполняй тогда выполнять первый шаг, Устранить
этот отказ и получить полностью успешный CI. разрешаю тебе принимать решения и делать работу
не спрашивая меня». This supersedes the previous requirement to request a new approval for each
local CI blocker. Full-autopilot mode applies within this outcome, not to server/deploy/provider work.
CI143 on461813d has one failure in a pre-existing retention-test setup before its directory-swap
assertion. Both new cwd regressions and the unchanged full installed Linux scenario pass.

#### Solution and User Stories

1. As the owner, I want the confirmed failure investigated and corrected through a fast loop,
   so each attempt need not begin with another hour-long undiagnosed complete test run.
2. As the owner, I want a completely successful canonical CI on the final published candidate,
   including browser, PWA, performance and platform stages, not just passing isolated tests.
3. As a maintainer, I want fixture readiness distinguished from the safety behavior under test,
   while keeping real timeout, ownership, preservation, recovery and race assertions effective.
4. As the owner, I want the agent to decide subsequent necessary code/test repairs independently,
   preserving narrow evidence-led tickets, review and exact-candidate verification.
5. As the owner, I want progress and remaining live-user work kept accurate without unwanted
   deployment, new external services, charges, data deletion or additional branches.

#### Implementation Decisions

- Begin at the confirmed public acquire/retain/open/complete boundary. Capture elapsed time,
  action-settled/succeeded and safe cause classification using existing diagnostic facilities.
- Construct a bounded real-filesystem reproduction. System-boundary scheduling/FS delay and
  error injection may distinguish slow successful setup from actual I/O/ownership failure;
  production helper internals must not be mocked. Keep diagnostics distinct from hosted proof.
- Do not infer a race-protection defect from failure before the injected race executes. Do not
  infer successful retention merely from timeout or an unchanged source file.
- Choose the minimal demonstrated correction. A change to an incidental fixture setup budget
  must preserve the original race assertions and independent explicit deadline/error tests;
  production deadlines/guards/verifiers are not relaxed to obtain green. No blind timer bump.
- Continue through newly exposed blockers within the full-CI outcome, using separate fresh
  implementation contexts when the implicated boundary changes. Do not repeat user approval
  requests for normal local repairs, focused checks, reviewed commits or non-force publication
  to the already authorized prototype branch.

#### Testing Decisions

Use existing public host-operation lock interfaces and real temporary directories. Establish
the exact timeout signature before repair, distinguish underlying errors, and rerun the original
directory-swap/preservation assertion afterward. Keep all existing tests/assertions and add only
meaningful regression coverage. Independent Standards and Spec reviews follow frozen bytes.
Mandatory pinned lint/check/full unit before a behavioral commit remains in force; the narrow
repo diagnostic exception applies only to genuinely diagnostic publication. Run full gates once
on the final local candidate, not after every exploratory edit. Collect the complete exact-SHA
canonical/platform job after scoped source/history scans and normal prototype publication.
If another failure appears, diagnose and fix it without retries solely to obtain a random PASS.

#### Out of Scope

No staging/production connection, archive packaging, helper installation, recovery/cutover/deploy,
live VK/provider/paid calls, new dependencies, main merge/history rewrite, unrelated untracked
work integration, UI redesign, release-condition waiver or invitation of pupils. A green CI is
completion of step one, not acceptance of steps two through five or proof of a healthy live server.

### Autonomous Practice browser-transition repair — 2026-09-08

#### Problem Statement

CI144 on the published retention correction passes the full unit phase, original installed Linux
scenario, build/artifact and seven Chromium scenarios. The next Practice test cannot find the
Reading entry button after returning from a resumed Words exercise. It times out before opening
Reading. This is a new concrete boundary inside the owner's already authorized full-CI step.

#### Solution and User Stories

1. As a learner, I want to return from Words to Practice and open Reading using the keyboard.
2. As a learner, I want resuming Words to preserve its exact active card and attempt.
3. As a learner, I want Reading answers and Writing drafts preserved when navigating away and back.
4. As a maintainer, I want the test to distinguish an absent/inaccessible action from a delayed
   transition or stale test expectation, rather than suppressing the original failure.
5. As the owner, I want a short real-browser reproduction before the minimal demonstrated fix.
6. As the owner, I want the remaining whole CI verified without new questions for each repair.

#### Implementation Decisions

- Begin at the existing public keyboard navigation seam: Practice → Words → back → resume Words
  → back → Reading. Observe visible screens and accessible actions in a real browser.
- Diagnose before choosing product or fixture changes. Do not change the approved visual concept,
  button semantics or learner behavior merely to satisfy a stale selector. If the transition is
  genuinely broken, fix only the demonstrated navigation/state boundary and preserve resumability.
- Keep timing budgets and all original correctness, access, keyboard, layout and data-preservation
  assertions. No locator broadening that silently accepts the wrong action, forced clicks, sleeps,
  skipped coverage or retry-to-green. Explicitly waiting for a proven public transition is acceptable
  only when justified by reproduced evidence and still bounded by existing test budgets.
- Use the existing loopback/fake-provider test boundary and strict environment sanitizer. Isolate
  each fixture in its own temporary directory and close only its own browser/server processes.
- No new architecture or dependency. One fresh worker owns this bounded repair; root owns tracker,
  independent reviews, mandatory frozen full checks, scoped publication and terminal CI collection.

#### Testing Decisions

Run the unchanged failing scenario with safe real-browser observation, reproduce the exact missing
Reading action, then minimize to its load-bearing public steps. Present ranked falsifiable causes
before contrasting them. Preserve the actual learner route and original answer/attempt assertions;
do not mock internal navigation. Execute the original scenario after the fix and closely related
already-existing browser cases. Before the behavioral commit, complete mandatory pinned lint/check/
unit, independent Standards/Spec review, source/history scans and scoped normal prototype push.
Collect the complete subsequent canonical, PWA, performance and remaining platform results.

#### Out of Scope

No server connection, archive/deploy/recovery, live VK/provider/paid calls, secret handling, new
dependencies/downloads, UI redesign, new release conditions, broad unrelated lock repair, cleanup
of the retained old Windows E2E control, main merge or history rewrite. Prior passed CI phases are
evidence, not permission to skip required final-candidate checks or declare the whole CI green.

#### Confirmed focus-order decision

The controlled native-frame browser reproduction preserves the exact Reading label but loses
Back's focus to the deferred Practice entry focus, so Enter remains on Words. Root independently
reproduced this in2841ms; original hosted focus metadata is absent, so this is causal modeled
evidence of the same public failure pattern, not an invented hosted trace. The added permanent
browser assertion also fails before product changes. Complete the one Practice entry focus
synchronously inside its existing current-navigation callback, after route activation/hooks and
before the next input task. Preserve the visible-screen guard, main target, tabindex and preventScroll.
No router redesign or animation/token change. Browser/frame-order regression must preserve new
user focus, original Back/Reading operations and all existing progress/keyboard/layout assertions.
Apply ui-ux-pro-max's bug-fix route: focus-on-route-change, predictable Back and nonblocking input;
the approved phone visual system remains unchanged. Verify accessibility and performance along
with the affected browser routes; a new design-system generation is not part of this repair.

The full scenario also contains an earlier task-heading focus scheduled when the first vocabulary
card is created. Focus-event observation identified that distinct writer as w_session_title,
not the Practice main target. Finish this existing initial-task setup by awaiting its public
heading focus within the existing5000ms budget before the first Back. The permanent resume
regression must still fail on baseline Practice code after this isolation, then pass with the
minimal synchronous focus correction. Do not weaken its Back-focus assertion or change the
separate vocabulary task-focus implementation as part of this ticket.

### Autonomous oral-exam browser measurement repair — 2026-09-08

#### Problem Statement and User Stories

The remaining-browser local preflight on frozen39 passed14of18 scripts, then the existing oral
EGE test failed at409: the verified task42 composite width was0 instead of at least240px.
The visited-response assertion immediately before it passed. This is a local preflight failure,
not a new hostedCI result. Identify whether the image/layout disappears in the product, a pending
render invalidates the measurement, or the accelerated fixture advances during observation.
As a learner I need the verified task42 composite readable, keyboard controls usable, every oral
response retained and restored, and no paid evaluation triggered by viewing or reconnecting.
As owner I want the full existing suite green without hiding failures or another approval loop.

#### Implementation and Testing Decisions

- Fresh worker40 diagnoses the unmodified existing real-browser scenario first; record ranked
  falsifiable hypotheses and a controlled RED contrast before selecting a correction.
- Preserve every original oral-stage/visited-response, image readability minimum240px, target
  size44px, mobile/desktop, recorder-owner, draft/reconnect, exact command and no-paid-call assertion.
- Keep original time budgets and coverage. No sleep/retry-for-green, skipped test, weakened width
  assertion, forced clicks, altered business timing, or broad new framework. A proven transient
  public readiness/measurement boundary may be made explicit within existing budgets.
- Prefer the smallest causal product or fixture correction. Product files remain read-only until
  a cause-backed claim; no approved visual redesign, changing verified source images or new assets.
- Use existing standalone fixtures, strict environment sanitizer and loopback browser boundary;
  retain intentional fake-provider routes and worker/cache options. Dispose only owned resources.
- Frozen39 source must stay untouched. Root owns status, independent Standards/Spec reviews,
  mandatory pinned full gates, scoped per-ticket commits and exact publishedCI completion.

#### Out of Scope

No VPS/server access, archive/install/recovery/deploy, liveVK/provider/paid call, dependencies or
downloads, old Windows control cleanup or replacement, unrelated untracked issue05, main merge,
history rewrite, release-condition waiver or pupil invitation. Local guarded preflight is not
canonical or physical-device acceptance. Continue subsequent provenCI blockers autonomously.

#### Confirmed image-measurement decision

Worker's bounded task42-only real-browser contrast starts with a visible282x188 image, then
uses the real keyboard stage-advance action. The old resolved element is detached and yields
null geometry/width0, while the current same-task image is still connected282x188 with verified
naturalWidth1536. This matches the original public width0 failure. A one-browser-turn current
DOM sample retains282 instead. Fix the test only: capture one scalar width from the first visible
task42 ready state, before its existing advance action, within the original5000ms. Do not later
overwrite the captured observation after accelerated stages legitimately replace/remove the image.
The readiness predicate must not wait for the240px minimum: return the actual positive visible
geometry and retain the original final minimum assertion. A deliberately narrow visible-image
diagnostic must still fail that assertion. All stage/keyboard/target-size/progress/no-paid checks,
fixture deadlines, production source, CSS and verified image assets remain unchanged.

### Autonomous Firefox offline Grammar repair — 2026-09-08

#### Problem Statement and User Stories

After39/40 fixes passed focused/neighbor checks, local Android platform preflight passed58177ms.
Firefox desktop failed opening offline Grammar at e2e/demo.test.js575: #scr3.on not visible within
5000ms. Both guarded preflight21218ms and original documented direct test20289ms fail at the
same boundary, so removing extra HTTP routing did not resolve it. The latter used only strict
environment sanitation, but still contained the demo's original evaluate-writing HTTP route;
therefore it was not a no-interception cache baseline. The local fake provider was preserved.
This is a Windows Firefox preflight failure, not a new hostedLinuxCI outcome. No new CI started.

As a learner with a confirmed active session I need both built-in Words and Grammar available
offline without treating stored progress as fresh access permission. As owner I need every
canonical/platform stage verified, without repeated approval gates or green-only retries.

#### Implementation and Testing Decisions

- Fresh worker41 diagnoses native original Firefox first, using read-only browser/page/request,
  navigation and serviceworker/cache evidence. Distinguish missing readiness/cached lazy assets,
  navigation cancellation and a browser/harness-specific constraint before choosing a fix.
- Record ranked hypotheses before controlled contrasts and show executed real-browser RED.
  Do not assume Chromium behavior is Firefox proof, or a local failure is a hostedtrace.
- Preserve original5000ms transition budgets, actual offline state, original Words/Grammar
  assertions, owner/session boundaries and network-unknown access denial. No sleeps/retries,
  forced online state, skipped browser coverage, preload that bypasses the learner contract,
  test-only internal-navigation mocks, or weakened assertions to manufacture success.
- Claim smallest demonstrated product or fixture files before repair. Keep frozen39/40 unchanged;
  no UI redesign, dependency/download or new browser/hosting architecture.
- Run documented individual platform tests with sanitized environment and intentional local
  fake provider overrides preserved. Read-only observation must not accidentally disable HTTP
  caching in a cache diagnostic. No real provider credentials/calls or paid audio/AI execution.
- Root owns tracker, independent Standards/Spec review, final pinned complete gates, scoped
  per-ticket local commits and one normal existing-prototype publication of the final candidate.
  No whole gate until known preflight blockers are resolved on frozen final bytes.

#### Out of Scope

No VPS/server access, archive/helpers/install/recovery/deploy, liveVK/provider/paid calls,
downloads/newdependencies, retained Windows supervisor control cleanup/replacement, unrelated
untracked issue05, main merge/history rewrite or release-condition waiver. Local platform
emulation is not physical-device acceptance. Continue necessary CI repairs autonomously.

#### Confirmed fixture-interception decision

The speculative serviceworker Vary correction failed the original Firefox scenario and was
fully reverted, including its candidate-only unit edits. Product bytes and built553 artifact
06176e8ee7e9c3cde4883b693440bb0dccdd0e1e0c32134f39cac819dacc67cd were restored.
Moving only the existing writing-route registration until after the offline Words/Grammar
section allowed the complete original Firefox scenario to pass; its callback and responses
were unchanged and installed before any writing action. The final native corrected scenario
passed62739ms. Restoring the original earlier registration in the isolated diagnostic reproduced
the exact Grammar5000ms timeout in20179ms. Keep this test-only correction: no production cache,
serviceworker, offline flag, assertions, time budgets or fake-provider boundaries are changed.

### Autonomous WebKit offline snapshot preservation repair — 2026-09-08

#### Problem Statement and User Stories

The original documented iPhone/WebKit test with sanitized environment and no extra browser
HTTP routing failed at e2e/demo.test.js557: local snapshot learned0 instead of42 after offline
startApp correctly shows network-unknown/scr5. Script17556ms, childclosed1; no hostedCI claim.
This is distinct from the later Firefox Grammar failure and shares the same test file.
As a learner I want denying fresh access while offline to preserve my already saved progress.
As owner I want a cause-backed fix, not artificially writing expected data back into the test.

#### Implementation and Testing Decisions

- A fresh worker42 may investigate read-only alongside41. Serialize edits to the shared demo
  scenario and browser timing experiments; begin42 implementation after41 source is frozen or
  root explicitly establishes disjoint claimed boundaries. Preserve all frozen39/40 repairs.
- Diagnose authoritative startup/restore/sync ordering versus an inconsistent test snapshot and
  browser-specific storage behavior. Observe owner/generation and public values without secrets.
  Record ranked hypotheses and controlled executed RED before selecting any repair.
- Keep trueoffline, network-unknown access denial, original learned42 preservation assertion,
  user/owner separation and all other original platform tests. No arbitrary sleeps, added retry,
  skips, timebudget increases, forceonline, expected-value rewrite or internalstate mock for green.
- Use sanitized native original platform tests with existing local fakeprovider overrides;
  no HTTPcache-mutating instrumentation in the baseline. No realpaid/provider calls or secrets.
- Root owns docs/reviews/combined final complete gates, per-ticket commits and exact finalCI.
  No source redesign/dependency change without a demonstrated cause and exact file claim.

#### Out of Scope

No liveVK/provider/paid execution, server/VPS/archive/install/recovery/deploy, new dependencies
or downloads, oldWindowscontrol mutation/replacement, unrelated issue05, main/history rewrite
or release-condition waiver. Emulated iPhone testing is not physical-device acceptance.

#### Confirmed startup-fixture readiness decision

The bounded real-WebKit contrast gates the actual bootstrap /progress fetch response without
HTTP routing or replacement payload. It reproduces original learned0!=42 after the correct
network-unknown/scr5 denial: fixtureseed42 at809ms while splash/locked; the released authoritative
response (omitted learned normalizes0) restores42→0 at811ms, then wMigrate writes0 at815ms.
The offline transition follows at819ms. Owner/generation0 and storage key are unchanged.
This demonstrates a fixture seeded before legitimate startup completion, not authority loss.
The matched contrast must differ only by releasing the same response and awaiting the existing
public #scr1.on milestone before seeding. If it passes, add that same5000ms public readiness
after the original reload, keeping the fixture data, offline denial and all original assertions
unchanged. No app/store/sync behavior change. Later native WebKit Grammar43 remains separate;
full platform acceptance waits until it passes on the combined final candidate.

### Autonomous WebKit offline Grammar repair — 2026-09-08

#### Problem Statement and User Stories

After the confirmed41 writing-route timing correction, native WebKit snapshot diagnostic93988
passes original42 preservation, then fails the original offline Grammar #scr3.on5000ms atdemo575.
No Writing interception is installed during that offline section. This later failure is distinct
from the preceding snapshot assertion and must not be labeled a full WebKit success.
As an active-session learner I need built-in Words and Grammar to remain available offline.
As owner I need all CI platforms verified without weakening an existing contract.

#### Implementation and Testing Decisions

- Fresh worker43 prepares hypotheses/source inspection read-only while42 completes its contrast.
  Serialize browser/build experiments and shared-file edits. Record executed RED and exact file
  claim before the smallest causal correction; product source starts read-only.
- Distinguish actual SW controller/fetch/cache/module failure from emulated offline/network/cache
  behavior. Observe exact asset paths/statuses/current cache identity without private data.
- Preserve real offline transitions, controller readiness, original Words/Grammar/migration,
  access-denial/owner assertions and all existing time budgets. No sleeps/retries/skips, forceonline,
  expected-value writes, artificial preload, internal-navigation mocks or broader visual redesign.
- Frozen39/40 and the confirmed41 route timing must remain intact. Do not retain a speculative
  production cache fix that fails its causal check. Existing cache provenance/private API/no-store,
  predecessor/query/digest and update-consent protections stay unchanged.
- Run the complete original native WebKit plus affected neighboring tests on the final candidate;
  a diagnostic partial PASS is not platform acceptance. Use existing pinned/cached runtimes and
  sanitized local fake-provider configuration, no downloads or real paid/provider calls.
- Root owns status, independent Standards/Spec reviews, one final combined full pinned gate,
  scoped per-ticket publication and exact terminal canonical/platform/performance CI.

#### Out of Scope

No VPS/server/archive/install/recovery/deploy, live VK, unknown old Windows control cleanup or
replacement, unrelated issue05, dependencies/downloads, main/history rewrite, release waiver or
pupil invitation. Continue only demonstrated blockers to the already-authorized first step.

#### Confirmed native-emulation cause and transport-fixture decision

Passive actual-SW observations have a working online positive control but no offline Grammar
FetchEvents. Removing prior contexts does not resolve it. A tiny independent real SW fixture
without application/auth/interception/compression reproduces it with the loopback listener and
sockets actually closed: WebKit setOffline(true) fails import/fetch before SW; Firefox reaches
the same cached42/43 values; the same WebKit reaches them when only TCP transport is unavailable
and its native emulation flag is untouched. All temporary product instrumentation was reverted.
Version-matched Playwright1.62.0 bootstrap.diff17905–17908 contains an unconditional native
scheduleLoad early failure for m_emulateOfflineState, before network-process/SW dispatch.
There is no Windows guard, so an unchanged Linux CI is not presumed to solve this mechanism.
Source: https://github.com/microsoft/playwright/blob/v1.62.0/browser_patches/webkit/patches/bootstrap.diff#L17905

Repair only the demo fixture for the authenticated WebKit offline-continuity block. Use a small
owned TCP forwarding gate bound only to127.0.0.1, with a private backend port and unchanged public
APP_URL/browser origin. Forward raw bytes/Host/cookies unmodified. While the gate is offline,
reject new sockets before upstream creation and cut both ends of every owned existing pipe;
restoring it allows normal transport again. close must be idempotent and leave the upstream
application alive for its existing cleanup. Validate input before binding. No production changes.

Replace only the six authenticated-context offline toggles with an explicit helper: other
engines still call their native context.setOffline. Keep the earlier launchRaceContext native
offline switch with serviceWorkers:block and all its original assertions. All original learner
actions/assertions/data/timeouts and39–42 repairs remain. No HTTP interception/fulfillment,
synthetic cached responses, artificial app preload, navigator.onLine mock or forcedonline flag.
For WebKit navigator.onLine naturally remains true; this lane tests actual backend transport
loss, not OS offline events. Native early-offline and event paths remain in the other engines;
do not generalize this adapter into accessibility/PWA tests that assert the native signal.

Prove the gate independently with realTCP tests: exact bytes including Host/cookie, existing
pipe cut, new traffic rejected, no upstream requests/forwarded bytes during outage, restore,
and gate-only cleanup. A pass-through/ignored outage must fail the negative test. The WebKit
browser additionally requires an uncached private /health/ready fetch to reject during outage
and the forwarding counter to remain unchanged before reconnect. Complete the original full
WebKit scenario and affected Firefox/Android on the frozen combined candidate. Unit absence
RED alone is not behavioral outage proof. Root still requires independent review and fullCI.

### Autonomous WebKit Writing result repair — 2026-09-08

#### Problem Statement and User Stories

With43's real WebKit transport-outage fixture, original59288 passes offline continuity and
the complete Grammar2.0 section, then fails atdemo1101: #rv_score is not6 within5000ms after
Writing37 navigates toscr12 within10000ms. This newly reached boundary is not a failed Grammar
fix or a full platform PASS. As a learner I need the expected Writing review, saved work and
correct owner/scoring semantics; as owner I need truthful complete CI without repeated approvals.

#### Implementation and Testing Decisions

- Fresh worker44 prepares source/hypotheses read-only alongside43 neighboring platformchecks.
  Serialize browser/build and shared demo edits. Preserve all frozen39–43 repairs.
- Use real current-browser response/route/visible result/access evidence to distinguish missing
  fake response, delayed/replaced UI, stale owner and actual product scoring failure. Report
  executed controlled RED and an exact file claim before the smallest causal correction.
- Keep every original Writing37/38 score and structured-review assertion, owner/header/draft
  boundaries, exact request counts and no-paid-call coverage. All current deadlines remain.
- No skipped test, retry-for-green, added sleep, budget increase, changed expectedscore,
  forcedclick, synthetic successful internal state or broad product/design/cache change.
- Run the full original WebKit and affected neighboring platforms on the final combinedbytes;
  partial prefixes are diagnostic evidence only. Strict sanitizer/local fakeprovider only.
- Root owns docs/reviews/final pinned full gate, scoped per-ticket publication and completeCI.

#### Out of Scope

No server/VPS/archive/install/recovery/deploy, live VK/paid/provider call, dependencies/downloads,
unknown retained Windows control mutation/replacement, unrelated issue05, main/history rewrite
or release-condition waiver. No physical-device or whole-CI claim from local prefix success.

#### Confirmed interception cause and Writing-only fixture isolation

Native passive RED66894 reaches the actual local Writing endpoint (503 settlement unknown),
with one expected-owner POST and zero existing fixture callback entries. In the reduced real
browser scenario, allowing service workers stays RED with one reload, late route registration,
context.route, or no reload. Changing only serviceWorkers to block makes the original Writing37
score6, Writing38 score14/verdicts and exact two callback assertions pass. Route timing is not
the cause. This isolates a WebKit interception boundary, not a product rendering/score defect.

For WebKit only, execute the existing Writing37/38 section in a separate native context with
serviceWorkers:block, the same device profile, public origin and expected authenticated owner.
Register the identical evaluateWriting handler before navigation. Verify the new page owner
matches the original. Preserve every original action, score/verdict/request assertion, payload,
owner/idempotency boundary and deadline. Close only this owned context in finally.

Keep the original authenticated SW-controlled context alive and unchanged: its complete offline,
snapshot and Grammar checks must still run first, and Voice/Speaking/privacy continue there
afterwards. Firefox/Android retain the original single page and existing41 route timing. Do not
copy successful result state, rewrite progress, add retries or change application/cache code.
This isolated fixture verifies native WebKit Writing UI against its existing deterministic HTTP
contract; it does not claim SW-controlled Writing acceptance. Existing dedicated Writing/PWA
scenarios and actual-device release conditions are not removed or replaced. Full combined
native WebKit and neighboring platform scenarios, fresh independent reviews and full CI remain
required before declaring the first step complete.
