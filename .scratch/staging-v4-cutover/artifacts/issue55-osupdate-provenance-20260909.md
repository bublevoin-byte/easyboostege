# Issue55 OS-tool derivative — held local delivery data

Fresh read-only verification refused the original curl pin. No repair, lease,
upload, metadata mutation or application restart occurred. The original R2
approval and profile are retained unchanged; the earlier55 archive/launcher are
superseded HELD drafts and must not be executed.

## Observed cause

VPS `/var/log/unattended-upgrades/unattended-upgrades.log` records Ubuntu origins,
an update starting07:03:32 and **All upgrades installed** at07:04:53 on2026-09-09.
`/var/log/dpkg.log` and `dpkg-query` independently identify these replacements:

| Tool | Old package | Installed package | Current inode | Current SHA256 |
| --- | --- | --- | --- | --- |
| `/usr/bin/curl` | `8.18.0-1ubuntu2.4` | `8.18.0-1ubuntu2.5` | `1933` | `b585017e66eb4b2b87ce55f2e80a528efa73912dbca489049fc8e542512a09cd` |
| `/usr/bin/python3.14` | `3.14.4-1ubuntu0.1` | `3.14.4-1ubuntu0.2` | `8994` | `52e0a13e60a981d8c4b6478be2ba5176f69da07948a056bf49cf6f077e30cb41` |

Curl was replaced07:04:48; Python minimal07:04:21–22. `dpkg --verify` for curl,
libcurl4t64, python3.14-minimal and libpython3.14-minimal emitted no deviations.
These are package-manager records/integrity checks, not an independent remote
attestation against a compromised package database. No compromise indication
was observed and no OS update/reboot/apt-policy change was performed by us.

Both executables remain device64769, root:root, regular0755, single-link.
Curl334360B; Python7477160B. Bash and Docker remain exact old hashes/inodes.

## Exact bounded derivative

Original R2 SHA256:
`9f30ade79e74c9bb0a77efacd3282afa103d8d8261dd01c37d18258698a636c6`.
New separate approval:
`issue55-owner-approval-osupdate-20260909.json`,
SHA`d2d75e52b0c399524310aca3849b88ab0e656879fd015bac69b3a72f057988ed`.
Only `tools.curl.ino` (`4712`→`1933`) and `tools.curl.sha256` differ.
All other fields, including the historical capsule root, are unchanged.
Python is not in that schema; its new hash belongs only in the separately
authenticated launcher. The actual new root is explicitly bound by transition.

New transition SHA
`3259c8f87498f72073c9ecdb4ee080ca14171741b19e47d36a1be5eaee8cf58f`
binds that derivative and unused delivery root
`/opt/easyboost-owner-repair-55-65c2b81b-os1/capsule`.
Original profile remains SHA`6f09a05086efa51937118c0d614b2b1c770a028c02ee7cd80630ad378bbeeec0`.
Journal, typed owner, original nine arguments, archive, private Node, helper
generation, maintenance, application/database and directory pins are unchanged.

## Fresh read-only result

At07:35:50UTC `issue55-osupdate-readonly-preflight.mjs` exited0. The full selected
permanent pin set, explicit new Python/curl pins and persistent bridge archive
matched. Expected different boot65c2b81b-001b-4ce1-9333-1d0564e0ad21 remains current.
Old volatile roots/upload, new preparation directory, new delivery root and unit
are absent. App/PostgreSQL IDs, images, volume fields/labels and both readiness
URLs matched; readiness200/200. No server writes or lease acquisition.

This is NOT live repair success. Independent complete-derivative/artifact review,
the ongoing full gate20640 and new-source CI remain required before execution.
