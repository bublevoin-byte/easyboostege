# Backup runner — native Linux prerequisite probe

Date: 2026-09-09. Local disposable container only; no VPS or actual database access.

## Frozen identities

- Cached image: `easyboost-local-tmpfs-issue45:node22`, exact ID `sha256:5d1be94513eb471f7a717bab0e06358e253b59cdc3fddbb0d543d2137c9899e9`, Linux amd64.
- Runtime checked inside that image: Node `v22.23.2`, `/usr/bin/python3` and `/usr/bin/setsid` available. Nothing installed or built.
- [Runner](../../scripts/postgres-backup.js) SHA-256: `2f46e672d40d9ea2ee0029b8262b1272bb321aa1e64d5b6a6e2a8ef5fa0c60d8`.
- [Probe](backup-native-linux-probe.mjs) SHA-256: `93e38ed23187c86a3ecc73945a3bfc2fe86b43cdfd0e7d17bd27b95e5b059222`.

## Invocation

```powershell
docker run --rm --init --name easyboost-backup-native-probe-20260909 --network none --read-only --pids-limit 64 --memory 256m --tmpfs /tmp:rw,nosuid,nodev,exec,size=64m,mode=1777 --mount 'type=bind,source=C:/Users/Ригер/Desktop/Repetotor/Приложение репетитор/server,target=/workspace,readonly' --workdir /workspace --entrypoint /usr/local/bin/node sha256:5d1be94513eb471f7a717bab0e06358e253b59cdc3fddbb0d543d2137c9899e9 .scratch/aisy-product-audit-20260909/backup-native-linux-probe.mjs
```

The workspace is read-only. `/tmp` is container-private tmpfs; the fixture creates a private directory and executable named `docker`, which only emits ten known binary bytes and exits with the supplied test status. No Docker socket, network, PostgreSQL, image build, application state, or real archive is used.

The existing `acquireDatabaseOperationLock`, local-child hold, `createPosixSessionControl`, native POSIX wrapper, target-status authentication, native session inspection, and controller retirement execute normally. The process-spawn wrapper only observes real `close` events and reads the real control's status/proof; it does not substitute status, filesystem, signals, inspection, or settlement authority.

## Results

| Case | Real wrapper close | Authenticated target | Native settlement | Observable runner result |
| --- | --- | --- | --- | --- |
| Success | `exitCode=null`, `SIGKILL` | `state=present`, `errorCode=null`, `exitCode=0`, `signal=null` | `absent` | resolved |
| Failed target | `exitCode=null`, `SIGKILL` | `state=present`, `errorCode=null`, `exitCode=23`, `signal=null` | `absent` | rejected: `docker 23 failed with exit code 23` |

Both output files contained the exact ten bytes, mode `0600`, SHA-256 `ef2370d62557b6d1475299a605dee9a33152776670f05990f60f9d334d277a0b`. Both real local database guards were released; both exact controller directories were retired. The runner itself leaves failed output files to its caller, as before; this probe validates that unchanged runner behavior, not archive publication.

Terminal evidence: `BACKUP_NATIVE_LINUX_PROBE_OK`; execution session `41993` finished with exit `0`. A subsequent exact-name `docker ps -a` query returned no container. Synthetic tmpfs files were cleaned after proven settlement, and `--rm` removed the disposable container. The image was retained.

The first fixture invocation omitted `exec` from tmpfs options and failed with authenticated target spawn error `EACCES` (session-free exit `1`). Only the test mount option changed; product source did not change. It is not recorded as a product regression or success.

## Scope of evidence

This proves the repaired binary-output subprocess boundary against real Linux POSIX process control. It does **not** prove a real `pg_dump`, production backup retention, restore readiness, full CI, PWA acceptance, or deployment. Those remain distinct gates.
