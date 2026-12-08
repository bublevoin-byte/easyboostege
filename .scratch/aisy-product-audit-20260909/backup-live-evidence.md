# Pre-update backup: independent restore verified — 2026-09-09

Source backup `/opt/easyboost-production/backups/easyboost-pre-product-audit-20260909.dump`, 227582 bytes, root:root 0600.
SHA-256 `74d8b22e898dc11910ea44c9c1ae63b08aa86c0b1f09412da8fa1bd5364e7419`.

Actual canonical backup creation succeeded using the copied, narrowly fixed backup runner. Canonical verification failed before restore at disposable-container capacity, then its fallback probes also failed. Its exact temporary container was stopped and removed, its volume cleaned, and its DB guard released. The failed canonical status has NOT been overwritten or described as a pass.

Separate verification used `verify-existing-backup.mjs` (uploaded as `verify-existing-backup-v2.mjs`, SHA `34e373207ca58ae04282cb54388e2a576611d95080fc275fd74071a02683e19a`). The first independent entrypoint attempt failed before acquiring a DB guard because this image-only host has no source migrations directory. The corrected entrypoint reads capsule migration names, whose exact 58-name digest was independently matched against `/app/migrations` in the unchanged live application image.

Systemd unit `aisy-product-audit-verify-copy-20260909-v2.service`, invocation `2119ec126d3d43f3a1ff211a2932d101`, terminated with Result=success, ExecMainStatus=0, MainPID=0. Log emitted `INDEPENDENT_BACKUP_COPY_VERIFIED`.

The actual private backup snapshot was fully restored into a new network-none exact-image PostgreSQL container and new UUID volume, with 64 MiB temporary storage. Five learning tables, exact migration names and nonnegative row counts were validated. This was NOT production restore, a pg_restore --list-only check, or a synthetic substitute.

Private detailed receipt remains on VPS: `/opt/aisy-product-audit-20260909/independent-backup-OzBGji/evidence.json`. Source backup and private frozen snapshot are retained. The temporary database was stopped, its exact container and owned volume removed, and DB guard released before success. Canonical status remains `failed-not-overridden`.

Independent postchecks verify the unchanged app/PG identities and healthy readiness, no remaining independent-verification containers/volumes, absent DB/host-operation guards, original backup checksum and private file modes. No app replacement, production environment change, owner-progress mutation or other-domain change took place.
