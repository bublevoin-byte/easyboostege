# Issue55 — local post-reboot delivery boundary

Local implementation uses `/implement` and its public-seam TDD workflow under
the parent's full-autopilot ticket55. Parent owns tracker, independent Standards
and Spec review, required full gates, commit/CI and any eventual server use.
No VPS, browser, DNS, credentials, upload, deployment, git staging or commit was
performed by this implementation agent. Existing issue54 R2 source, frozen
profile/approval and installed helper generations remain unchanged.

## RED and GREEN

- RED, terminal session73521: `issue55-post-reboot.probe.mjs --red` returned1.
  The genuine historical d7 metadata entry produced the retained typed journal.
  After the simulated boot boundary and withholding the original volatile
  directories, the unchanged generated54 bootstrap returned125 at
  `installation-approval`, ENOENT `volatile-upload`. The regression expected0
  and failed with `125 !== 0`.
- First GREEN, session55105: generated55 bootstrap returned0, actual immutable
  d7 entry completed bridge pair/marker, guard/journal absence, and unchanged
  old helper/private Node snapshots. This preceded read/inventory hardening.
- Hardened GREEN, session66771: same actual completion after a real SIGKILL of
  the capsule process following preparation/recovery and a new-process retry.
  Preparation and archive allocation identities were loaded from the durable
  record. Changed receipts, foreign prepared namespaces, replaced journal
  allocation and an ambiguous typed namespace refused.
- Clean allowlist export GREEN, session25279: same actual result from
  `C:/Users/4FE4~1/AppData/Local/Temp/easyboost-issue55-clean-F23PaS`, containing
  only31 explicit source files plus an inventory. Added extra argv, changed
  frozen command, FIFO record and real live fd8 maintenance-owner refusals.
- Final export GREEN, session40116: exit0 using
  `easyboost-issue55-clean-2EhRIQ`, including the final empty-root recheck
  immediately before binding maintenance and admitting the original entry.
  The actual historical entry committed bridge
  `21f29c0ee81e356f7f72a4fc2d176d7b53fa9838327720603d3b7c37f98efb36`.
  Runtime source SHA256:
  `c6f3288fec01ba6263c2c21b5e942ee4a8040d92a9da56d1a0a46e00d0248bd4`;
  generator SHA256:
  `b43994b44d40a41ce23c31000569ce1700fe3b1fe04e9e32f7ee0b70d2e6a782`.
  The clean export's `issue55-clean-export.json` lists all31 source hashes.
- Formal Spec P2 closure, clean export GREEN session18912: exit0 from
  `easyboost-issue55-clean-H27pCs`, with the same frozen runtime/generator.
  A separate genuine helper process appended a canonical ADOPTION to the real
  original typed journal/guard. Generated55 refused while this typed owner was
  live (`HOST_OPERATION_LOCKED`); after its actual process exit, generated55
  refused the canonical dead mixed-boot chain (`mixed historical owner boots`).
  App/guard byte-and-allocation snapshots stayed identical across each refusal,
  and no preparation directory was created. Only the disposable fixture's
  generated claim was moved aside afterward; delivery never calls standalone
  acquire/release. The same run then passed all other refusals, the real
  prepared-process interruption/new-process retry and actual d7 finalization.
  Final local manifest:
  `e612f6dabcd66456ad2e409bcb5e5632c88841675b6df4db14eacbc6e7b80a23`;
  bootstrap:
  `2806b380b59adfb22c9e647759b7649383b6bdda1d6f62facc58a13e1e54ab19`.

These are local Linux proofs. The only boot injection is a bind mount of a
local UUID file onto `/proc/sys/kernel/random/boot_id` inside a disposable
container. It is explicitly a **SIMULATED kernel boot boundary, not an OS or
VPS reboot**. Maintenance fd8, private Node fd9, original journal producer,
typed validation/adoption/finalization and process supervision are real.
Docker/curl remain immutable synthetic external fixture executables. No real
application container, PostgreSQL, public readiness or uptime is proven here.

## Delivery design

`issue55-capsule-generator.mjs` reads hash-pinned unchanged54 templates and
performs cardinality-checked changes to generate a separately authenticated55
manifest/bootstrap/entry. The old profile and R2 approval are copied byte for
byte; their old capsule path, `/tmp` and archive/root inode pins are not rewritten.
New `transition.json` is independently supplied and hashed by the builder. No
live transition approval JSON was created by this agent.

The new boundary verifies the current expected boot differs from the frozen
initial owner's previous boot, every parsed historical owner belongs to that
previous boot, and the real typed-chain checker proves every claim dead. It
retains permanent pins and exact script/nine arguments. Only `/tmp` and the
original volatile upload parent leave the old directory-inode contract; their
replacement has a distinct new allocation record. The two original root paths
must be absent before new provisioning, as must the exact original upload parent.

The fixed durable state directory is a nonce-named sibling of the original
typed lock: `.post-reboot-cutover-<journal nonce>`. Under the genuine maintenance
lease it publishes exclusive intent/allocation/archive/prepared records with
file and parent fsync. Preparation receipts bind all newly allocated directories
and the restored archive independently of old identities. The archive is copied
from the exact journal-owned persistent archive, with the original digest and
unchanged argv pathname. Stable reads reject symlinks, special files, hardlinks,
ownership changes and oversized or changing files before bounded descriptor reads.

An incomplete preparation refuses safely; no cleanup/retry-by-inference occurs.
A complete prepared record permits a fresh process to repeat the real absent
control recovery. Exact receipt inventories and pre-entry root/upload contents
are checked. Before starting the actual historical entry an exclusive
`entered.json` is persisted. A later process seeing an attempted entry refuses
blind retry. Completion is recorded only after real final pair, marker,
guard/journal/control absence and external runtime assertions.

## Reproduce from a clean source export

From the repository root, the pinned Windows Node can run:

```powershell
& 'C:/Users/4FE4~1/AppData/Local/Temp/node-v22.23.2-win-x64/node.exe' .scratch/staging-v4-cutover/debug/issue55-clean-export.mjs
```

It returns a fresh allowlisted export and a full file/digest inventory. The
accepted scripts, package/Compose and whole-file-pinned fixture are raw Git
blobs from cdf01bdf. It copies only the enumerated54/55 delivery/probe inputs.
No working tree app changes, user artifacts or node_modules enter the export.
Default issue55 does not execute the conditional54 retired-observer branch,
but that observer is included for complete standalone54 source closure.

Final local command:

```powershell
docker run --rm --init --network none --read-only --user 0:0 --cap-add SYS_ADMIN --security-opt apparmor=unconfined --mount 'type=bind,source=C:\Users\4FE4~1\AppData\Local\Temp\easyboost-issue55-clean-H27pCs,target=/repo,readonly' --mount 'type=bind,source=C:\Users\4FE4~1\AppData\Local\Temp\easyboost-helper-773f4d90-m8dmIi\source,target=/accepted,readonly' --mount 'type=bind,source=C:\Users\4FE4~1\AppData\Local\Temp\easyboost-helper-cdf01bdf-8WZD1N\source,target=/candidate,readonly' --tmpfs '/tmp:rw,exec,nosuid,nodev,size=4g' --workdir /repo --entrypoint node 5d1be94513eb /repo/.scratch/staging-v4-cutover/debug/issue55-post-reboot.probe.mjs
```

The narrowly added capability supports only the fixture's mount operation in
its mount namespace. No `--privileged`, host PID namespace, Docker socket or
host writable mount is used. Local image identity:
`sha256:5d1be94513eb471f7a717bab0e06358e253b59cdc3fddbb0d543d2137c9899e9`.
The existing Dockerfile pins Node22.23.2's base digest; CI dependency/fixture
image reproduction remains the parent's gate, not an assumption from this run.

## Remaining acceptance

- Independent Standards/Spec reviews.
- Required lint/check/full tests and explicit new-source CI; old CI150 alone
  does not cover newly added scratch runtime. Normal syntax checker excludes
  these `.mjs` paths, so explicit syntax checks are required.
- The live/mixed typed-owner fixtures use the genuine public claim producer;
  the successful continuation uses the actual historical metadata entry.
- Clean tracked packaging, LF preservation, one scoped commit and any live
  acceptance are separate parent-owned steps.
