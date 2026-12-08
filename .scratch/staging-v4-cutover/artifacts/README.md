# Verified staging bridge artifact

Latest status2026-09-06 13:42Omsk: published HEAD remains0f95343; ticket32's three additional
explicit300s barrier arguments are local and frozen, e8e7acfc9afc87ae542052309c6d8e227e945fe9b182bdbad49fc4d458cf969f.
Focused28/23pass/5skip/0fail, independent Spec0/Standards0. Mandatory Windows gate runs,
lint/check passed, unit pending. Production helper58b2de5f remains unchanged and unpackaged.
CI136 is terminalFAIL, not running:3284/3216pass/1fail/67skip,PG51/51. The full scenario reached
recovery but exited125at133523ms before300s. No new source is cleared for install or deploy.
All earlier running/pending notes below are historical observations only.

Update14:41Omsk: ticket32 mandatory Windows gate completed0,3312tests/3184pass/128skip/
0fail/0cancel,3584932.0659ms; all frozen inputs unchanged, lint/check0, reviews0/0. Source
is still uncommitted pending scoped publication and new actual native/CI results. No artifact
was created or installed; logical helper58b2de5f independently rechecked unchanged.

Publication14:46Omsk: current published HEAD isd77870c419c67fbbafbfd00c5456b4c9fb39b12f,
ordinary authorized-branch push/remoteSHA verified. Full gate, reviews and both secret scans
passed before publication. Native13/run34022699779 and CI137/run34022699790 are running
from this exact source; no new native acceptance yet. Logical helper58b2de5f unchanged.
No release or helper archive exists for this commit; all archives below remain historical.

Native result15:00Omsk: native13 full job101458077097 FAILED. Initial deploy and rollback
both closed0, but recovery exited125at170159ms before300s, matching the separate CI136
early-exit class. Full scenario1test/0pass/1fail,587050.482592ms; component5/5 and observer12/12
passed. The original cause is not present in the existing truncated error field.
Historical reduced recovery again verified-current after256441ms but retains its120s failure.
CI137 is still running; there is no final canonical result or deploy clearance.
No new archive, installer, source change or VPS action follows from these results.

Update16:21Omsk: CI137 is terminalFAIL,3284tests/3213pass/4fail/67skip,PG51/51.
Full flock again exits125 before recovery (175694ms), plus three separate100ms host-lock
release/retention failures. No build/browser release acceptance. Owner approved ticket33
test-only bounded initial-error diagnostic; implementation underway, not yet committed.

Update16:37Omsk: ticket33 source frozen750c320, focused33/28pass/5skip/0fail, independent
Spec0/Standards0. First local full attempt diagnostic33 was stopped after the verified
Windows taskkill permission refusal; its original logs are preserved, not a passing result.
Same-source full gate diagnostic33-authorized/session53156 is running with the required
execution permission. No new commit/archive/upload/install or deployment clearance.

Update17:36Omsk: authorized full gate completed0,3317tests/3189pass/128skip/0fail,
3518227.7257ms, all frozen hashes unchanged. Lint/check and independent reviews passed.
Ticket33 is ready for scoped diagnostic publication after secret scans, not for deployment.
No new release/helper archive was created; preserve every historical artifact below.

Publication17:42Omsk: published source8a3edded97931c4047031330261fe31d7eebec8d, exact remote
SHA verified; seven scoped files only. Candidate1601unique/848COPY and history403 passed.
Native14/run34030912128 and CI138/run34030912103 are running from this source. There is
still no new helper/application archive or deployment clearance; logical58b2de5f unchanged.

Native14 result17:54Omsk: full job101480112830 FAIL/10m12s, recovery early125at167732ms.
The new stderrHead/2147byte count exposes command-controller disposal errors before the
first workspace-recovery guard fails. Nested disposal causes are not emitted by the CLI;
no exact low-level cause or production repair is claimed. CI138 is still running.
No artifact generation, installation or live mutation follows from this diagnostic result.

Final diagnostic33 status18:24Omsk: CI138/run34030912103/job101480112677 terminalFAIL,
3289tests/3221pass/1fail/67skip/0cancel,2375324.146119ms; PG51/51,16250.886965ms.
Sole failure is full flock recovery early125at171504ms; parsed raw stderrHead/2147byte
count repeats native14's controller-disposal failure class, not its missing nested cause.
New finite-child diagnostic5/5 passed; ticket33 is done for observation only. The canonical
gate did not reach build/artifact/browser stages. No new archive or deployment clearance.
Current published source remains8a3edde; logical helper58b2de5f unchanged and unpackaged.
Next production-helper repair scope requires owner approval. No live/server action taken.

Current candidate note, 2026-09-06 06:38 Omsk: published HEAD is0f953438da136e6b03796338c50880d6252c6100,
logical helper58b2de5ff7cdce8e60bd454b4b9d55236c973bf85734d39c9bc685577ed3e035.
No archive/package/upload/installation exists for this candidate. Full pinned Windows gate
3312tests/3184pass/128skip/0fail/0cancel passed unchanged. Native11 reduced rollback succeeds,
tree91988ms/closed0at147055ms. Reduced recovery proves the prior state at237423ms but fails
its original120024ms timing assertion. Full native scenario fails recovery120013ms after
clean deploy/rollback; later assertions were not reached. Canonical CI135/run33988906525
finished with3284tests/3216pass/1fail/67skip/0cancel, PG51/51. Sole failure is the real-flock
scenario and its cleanup (AggregateError; nested causes absent from TAP). Later build/browser
gates did not run. This source is NOT cleared for installation.
The owner explicitly approved the recovery-only test observation120→300s on2026-09-06;
ticket31 is in progress, production limits and every other assertion remain unchanged.
Ticket31 local freeze e359e9128be473f96f916765b1715aadbd425c9855e2a5cd7a2421d13a44f574:
full Windows3312/3184pass/128skip/0fail/0cancel passed at2026-09-06 06:18Omsk, lint/check0,
independent reviews0/0. Published ticket31 is0f953438da136e6b03796338c50880d6252c6100,
production helper unchanged. Native12/run34001040543 is terminal: full job101399836091 failed
at the unchanged earlier rollback/tree120010ms wait; changed recovery was never reached.
Reduced rollback succeeded (tree75433ms, closed0at118899ms); historical120s recovery retained
its timing failure but proved verified-current at260969ms (late recovery217776ms).
CanonicalCI136/run34001040542/job101399836223 still runs as of06:37Omsk: PG51/51, lint/check
passed, final unit and later gates unavailable. New300s canonical acceptance is not established.
Ticket31 implementation/publication complete; any wider scenario-only timeout change needs
new owner approval. No package or installation created; this source is NOT cleared for deploy.
Every archive below remains historical. Preserve the old VPS archive and exact recovery JSON;
do not execute the old handoff or upload debug/ci132-baseline-15906c9*.tar test-source exports.

Historical candidate note, 2026-09-05 (superseded above): published ticket23 is4e3b02c, logical helper
798ec4c8d5f62dd953ecfed04ceffcca41fea68adf5dd1a9ec888c21d332f71b. No archive, upload or
installation exists for it. Full Windows3286/3163pass/122skip/1restricted-taskkill refusal;
unchanged affected supervisor file33/33 outside restriction. Native6 reduced rollback succeeds,
and full original rollback tree111700ms passes, but its next recovery barrier fails120010ms.
CanonicalCI132 failed recovery120017ms after rollbacktree103269ms passed
(3192pass/1fail/65skip, PG51/51). Native9 reduced rollbacktree97084ms passes; helperclosed0at155524ms.
Reduced recovery closes expected helper1at208624ms but independent final proof remains not-proven:
exact first rejection temporary-release-absence, original120002ms timeout retained.
Published ea00224 corrects exact0400/0600 modes; published8b1b69d identifies the first rejected proof.
Publishedc166375 ticket27 corrects the fake Docker image-ls defect; native10 independently
verifies current restored state and every final proof at263014ms, but original120012ms timeout
remains failure. Ticket28 measured failed readiness38–39s with all60/59 inner statuses verified;
this local diagnostic is not a production timing fix and does not create an installable artifact.
Production helper remains4e3b02c/798ec4c8, no new archive.
Stable acceptance is outstanding. CI134 failed the original rollback/tree wait at 120011ms:
3263 tests / 3197 pass / 1 fail / 65 skip, PostgreSQL 51/51; recovery was not reached.
Local diagnostic commits 76c02f2 and dd1e5f9 are not published and create no release artifact.
Ticket30 is now a local source change in progress, not a packaged or installable candidate. Do not install any archive
listed here. Untracked ci132-baseline-15906c9*.tar under debug are test-source exports only,
not deployment artifacts and not candidates for upload or installation.

Published gate note after ticket21, 2026-09-05: published source is528f508. Its logical helper
bundle is187556db3d54e7da9b2ce243f7b75b9e33b91a0c96f158d473d0e7c41ecbce24, but no archive
has been produced for it. Native diagnostic5 still fails the original120s rollback assertion;
canonical CI129 failed with the sole original tree timeout (3234/3170pass/1fail/63skip).
Every helper/application archive below is historical, not this
candidate and not cleared for installation. The unchanged legacy bridge remains a future
owner-only migration input, not permission to execute the old handoff. Preserve VPS archiveb407
and its exact recovery authority. Ticket22 is local diagnosis only, with production bytes unchanged.

The local binary `easyboost-staging-bridge-8e8d4aa-v4.tar.gz` is intentionally ignored by Git.
It is the one-time bridge from the live legacy staging tree to the immutable-archive-v4 Compose
contract.

- Legacy Git commit: `8e8d4aa3d22362903fbbc7f97e8aae835b26627d`
- Observed live legacy marker: `9e70f9f501cfa6e65f509c114a08a3e0dbb86c56f55ff2911ae7aa6c5522dfda`
- Observed and reconstructed legacy Compose SHA-256:
  `91d2484b9cb03c6d7b5c2b26b36bc7f2b8abd3794285abf952927ffa7039d7d7`
- Bridge archive SHA-256:
  `57d434af692ce26aae0daf93df55e6a2903dd8a6871ba27d30f4b5b85ea97d8c`
- Bridge archive bytes: `55088746`
- Expanded bytes: `61029623`
- Members: `882`
- Bridge Compose SHA-256:
  `af431736fd9a293a517fc4024785d6da024cc7dffb6428e1649babf1ce7c7fdc`
- Bridge Compose Git blob: `79eaa51dbaa6cfdfac9f457e7932bbb329a8f449`
- Producer: Node.js `v22.23.2`, zlib `1.3.1-e00f703`

The archive was built from a detached LF-only checkout. Before creation, `git diff-files` proved
that only `compose.staging.yml` differed from the legacy commit, and its raw blob matched the current
v4 Compose blob. After creation, `verify-tree-transition` proved exact inventory and bytes with only
`compose.staging.yml` allowed to differ; the reconstructed legacy Compose hash matched the live server
hash above.

## CI repair helper candidate — not yet cleared for installation

`easyboost-staging-helper-bootstrap-aa670f75.tar.gz` contains the frozen CI-repair helper sources,
not the application release. Do not install until the repair commits and Linux CI are verified.

- Helper bundle SHA-256: `aa670f75c0b433c6028cc2d5d39144ab3bc3d236539586ea6926247856a3fb61`
- Archive SHA-256: `4a83eb274a143263f0ba3c3d09118da76746144f4b21ba460ecd71e659bd94b6`
- Archive/expanded bytes: `172395` / `902650`; files: `18`.
- Producer: Node `22.23.2`, zlib `1.3.1-e00f703`.
- Canonical archive inspection and exact source-tree verification passed locally. All 18 files
  match exact Git blobs at helper-source commit `d173c645a1dec4c8e83316350927ec700b218410`.
  All helper
  sources are LF; `package.json` was exported from its unchanged Git blob so Windows working-copy
  line endings do not alter the candidate. The following fixture-only repair does not change these files.
- The previous `944b9b8-323d5cb` helper bootstrap is historical and does not contain this repair.
  The legacy bridge archive documented above is unchanged.

## Disk-workspace helper candidate — provisional, do not install

`easyboost-staging-helper-bootstrap-89b506d5.tar.gz` includes the frozen issue09 workspace change.
It supersedes the aa670f75 candidate for future installation, but it is not yet cleared: the new
common gate, commit/source-blob comparison and actual Linux CI remain outstanding.

- Helper bundle SHA-256: `89b506d5b5e74ecce8ce65d29a7e0fe9c2a9b6c4380de9dc515d4c469d465e4e`.
- Archive SHA-256: `9d6fc415dacf7b3887e8818e11ede65b29ea26cf4b34f04edcd187396d9ea24e`.
- Archive/expanded bytes: `172803` / `904783`; files: `18`.
- Producer: Node22.23.2, zlib1.3.1-e00f703. Canonical inspection and exact source-tree verification passed.
- Inputs are 15 exact LF Git blobs from b2b0b0f and the three exact frozen issue09 helper files.
  No package, installer, UI, credential or deployment-state content was inferred or copied from VPS.
  After the implementation commit, compare all 18 packaged files to its Git blobs before use.
- Issue10 changes only the test fixture and does not change this helper digest.

This89b506d5 package is now superseded: the reviewed issue09 operation-allowlist follow-up changes
the common helper's bytes. Retain it as historical evidence, never install it as the final candidate.

## Integrated workspace helper candidate — provisional, do not install

`easyboost-staging-helper-bootstrap-7ab70170.tar.gz` contains the exact integrated issue09 helpers.
Final common gates and exact commit/source-blob comparison passed. Actual Linux CI is still required
before owner installation; this is not a deployment or live recovery result.

- Helper bundle SHA256: `7ab70170bd696eed3be82a067e04faa379ff7d2c2398f7262a9cb10d86732701`.
- Archive SHA256: `b7194b5492277c42e4ee8b79c28121a26d06f44166c9368c1c087691deb16f68`.
- Archive/expanded bytes: `172800` / `904791`; files: `18`.
- Producer: Node22.23.2, zlib1.3.1-e00f703. Canonical inspection and exact tree verification passed.
- Initial inputs:15 exact b2b0b0f Git blobs plus3 exact integrated working helpers. After commit,
  all18 packaged files were byte-compared with raw Git blobs at
  `567bfaf28db8853c0385de67081bc0686beddb9b`; canonical archive and tree verification passed again.
  The two task-owned temporary packaging roots89b506d5/7ab70170 were removed only after exact
  path/inventory/no-reparse validation. All repository archives and logs are preserved; their bytes
  remain recoverable from the verified archives and Git. No upload/install/live action was performed.
- Issue10 and11 are test-only and do not alter this helper digest.

## Exact application release0898f55 — historical, CI failed; do not deploy

- File: `easyboost-staging-release-0898f55.tar.gz` (matching `.tar.gz.sha256` sidecar).
- Source commit: `0898f55a64af162321f7f9668026cfe874a19053`, published authorized prototype branch.
- Archive SHA256: `fab4756507cd0735dda292308e8f1c6d16c02ffce609ccf504fcb5baf26c448e`.
- Compressed/expanded bytes: `213502757` / `235643508`; files:`1554`.
- Helper bundle:`7ab70170bd696eed3be82a067e04faa379ff7d2c2398f7262a9cb10d86732701`.
- Producer:Node22.23.2,zlib1.3.1-e00f703. Every input's raw Git blob hash matches the source
  commit; canonical inspection and exact archive/source-tree verification passed.
- Source export used LF Git bytes, not the dirty working tree. The native Windows tar extraction
  corrupted a Cyrillic member name, and verification refused that copy before archive creation.
  Re-extraction used Git's GNU tar with C.UTF-8, `--force-local` and POSIX paths; all1554 paths/bytes
  then verified. Neither repository source nor published commit was changed to work around encoding.
- The exact task-owned packaging root
  `C:/Users/Ригер/AppData/Local/Temp/easyboost-release-package-20260905-0898f55` was removed after
  resolved-path, expected top-level inventory, 3109-file and no-reparse validation. It contained
  708168936 bytes of temporary copies only. The verified archive and all logs are retained;
  correct source bytes remain recoverable from the archive and Git. Never reuse the rejected copy.
- This archive is not the old in-flight recovery input. Preserve VPS
  `/tmp/easyboost-staging-release.tar.gz` with SHA b4077812…0a3 until its exact old recovery is completed.
  No upload/install/recovery/cutover/deploy was performed. CI123 remains required before owner action.

`recovery-authority-e085-latest.json` preserves the exact raw JSON from the last
`STAGING_TRANSACTION_RECOVERY_REQUIRED` line in the owner's attachment6643f17a (not the earlier
input using retirement.claim). The file newline is framing; the JSON text itself is unchanged.
It names the .recovery-baton.436074cb claim and the old e085/b407 operation. It is historical
authority, not permission to bypass current-state checks; do not edit its key for helper7ab70170.
The saved JSON is1710bytes, SHA256
`f6aecb18881d1f8ba75f4618b4e64154f0b61492dfe9a65c89c4f6139ee1c9b4`; raw text equals the exact
attachment line (apart from file newline). The current production parser accepted it in a local
network-disabled/read-only Linux container (existing image, Node22.23.1), which then auto-removed.
This was schema-only: it neither executed recovery nor proved that VPS paths/claims remain valid.
Windows's platform-native path resolver rejects the same /tmp authority as noncanonical by design;
do not rewrite the JSON or production parser to make a Linux recovery path canonical on Windows.

## Current publication gate — 2026-09-05 13:16 Omsk

Authorized branch now89a70a12c9f185240c371640c09f107824cb110a; no application archive was built
for7dd3677 or89a70a1. CI124 failed one rollback tree-barrier test; isolated native diagnostic1
run33951238186/job101266338908 reproduced the same failure427420.723302ms. CI125 still running.
Existing helper7ab70170 source bytes are unchanged. All archives above remain verified historical
artifacts, not permission to install. No uploads, helper installation, recovery, cutover or deploy
occurred. Preserve old VPSb407 input and local exact recovery authority; do not relabel an old
archive as the current commit or execute the historical handoff while the CI gate remains red.

## Current repair checkpoint — 2026-09-05 16:07 Omsk

Published branch remains e3bac627308d077b32833e06cf8f6d9e4bf077a4. Local diagnostic-only
commit62614030bc7b61596c425c0fb0be3a338e7b22e3 is not yet pushed. CI127 finished with the same
single rollback/tree timeout; CI128 is still running. Native reduced observation proved late
forward progress (tree144073ms, helper clean234109ms) but preserved the original120s failure.

Ticket21 now changes the retained-pair verifier in the working tree. The helper7ab70170 above
is historical and must not be presented as the new repair's helper. No replacement helper or
application archive has been built, frozen, uploaded or installed. The final new helper digest,
archive source and CI results must be derived after the repair's gates, not copied from this
historical inventory. Keep all old archives and exact recovery authority, especially the VPS
b407 input. Owner handoff0898f55 remains non-executable historical documentation.

## Diagnostic34 working candidate — not an installable release

The bounded CLI cause diagnostic changes working helper bytes. Current logical helper digest
is `5e32cdbc1386e1b399ea07f6aca7ed5131467d3341c598713fede7872b30c6e0`, computed with pinned
Node22.23.2 using `node scripts/staging-helper-bundle.js digest scripts`. This is not an
archive checksum, installed-helper observation or deployment clearance. No replacement
helper bundle/application archive has been produced or uploaded for this candidate.

Independent source reviews passed; full local gate20260906-diagnostic34-authorized is still
running at this note. Actual native cause confirmation remains pending publication. Preserve
all historical archives and the old VPSb407 input/e085 recovery authority without substitution.

## Repair35 in progress — no replacement archive

Diagnostic34 is now published as9bfaf7d. Its full CI139 and native15 failed with the same
confirmed command-record capacity cause. The local diagnostic-only gate was operator-stopped
under the owner's narrow exception; it was not a successful full run. The digest above is
historical diagnostic34 metadata, not the current behavioral helper digest.

Repair35 changes helper source and has completed the local frozen gates, including interrupted
command recovery. Native and full canonical CI acceptance is still pending. No replacement
helper/application archive, upload or installation has occurred. Derive archive digests only
from the final accepted source; preserve every previous
archive and the old VPSb407/e085 recovery input. No historical handoff is newly executable.

The final worker freeze for repair35 has logical helper digest
`b716ba327977043a6f0d3382b31e3812a5cf936495c641541aa96dbfd6e36774`, calculated with
pinned Windows Node22.23.2 after the exact-reservation correction. This is source metadata
only: focused tests, final1026 real commands and full Windows lint/check/unit pass, but
native/canonical CI gates have not completed. The full Windows suite has 3326 tests,
3189 pass / 137 environment-platform skips / 0 fail, with unchanged frozen inputs.
No archive checksum, installed-helper version or deployment clearance is implied.
