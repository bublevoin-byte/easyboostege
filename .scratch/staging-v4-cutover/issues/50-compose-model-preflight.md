# 50 — Diagnose real Compose model preflight rejection

Status: in-progress
Label: ready-for-agent
Blocked by: scoped publication and exact full CI acceptance; then a new accepted helper before owner operations
Spec: .scratch/staging-v4-cutover/spec.md#Adopt-legacy-staging

## Scope

Diagnose the read-only preflight's exact installed-validator refusal
`unsafe staging Compose contract: app service has an unapproved member`.
Use the actual accepted verifier and test fixture seam; compare only schema keys,
CLI behavior and synthetic local credentials. This is distinct from issue49's
missing ancestor and is not an owner-executed later cutover result.

Initial diagnostic-only scope was completed. Root then assigned the bounded
source-backed verifier implementation under the owner's current repair authority.
Production/test edits now include this seam, both operator callers, real Compose
CI integration, exact-LF template checkout, and approved operator fixture sources.
No secret output, live access/mutation, downloaded dependency, commit, push or full
CI by this worker. Root owns tracker summaries, full gates and publication.

## Acceptance

- [x] Tight actual-function RED and minimized differential.
- [x] Root schema-only observation identifies the actual mismatched member(s).
- [x] Ranked falsifiable hypotheses tested one variable at a time.
- [x] Smallest bounded correction or compatible operator option reported before implementation.
- [x] Preserve strict source and resolved runtime authority checks; no fabricated trusted fields.
- [x] Real Docker JSON passes both source-file and canonical archive CLI contours.
- [x] Native Linux cutover happy path and existing source/model refusal paths pass.
- [x] Independent combined review: zero open findings; root read final diff/new tests.
- [x] Required combined local lint/check/full npm test: PASS, frozen source unchanged.
- [ ] Scoped commit and exact full CI acceptance.

## Evidence

Diagnosis completed first. Accepted source rendered by real
local Docker Compose2.33 reproduces the same schema refusal as VPS2.40. Neutral
serialization differences plus omitted source-only `env_file` are incompatible
with the handcrafted fixture expected by the verifier. A standard flag did not
repair the host model. Recommended narrow source-backed verifier requires exact
raw template authority and rejects all unapproved runtime capability.

Full evidence, commands, false-start caveats, schema inventory and proposed tests:
`../debug/issue50-compose-model-evidence.md`. Tight probes:
`../debug/issue50-compose-model-probe.mjs` and
`../debug/issue50-real-compose-probe.mjs` (synthetic env only).

## Implemented candidate and frozen handoff

The actual source-backed verifier now requires exact trusted literal bytes; it does
not fabricate `env_file`. Legacy three-argument verification stays strict. Both
operator pipelines emit only fully verified source bytes into Docker `-f -`, then
check the model against the actual source file/archive with before/after identity
proof. Only null commands, omitted explicit false restart, absent source-proven
env-file metadata, and empty volume/IPAM objects gain compatibility.

Emitter failure outputs zero bytes. Tests prove wrong/missing/oversized/linked source
refusal, changed raw source, non-neutral runtime values, exact-byte inode replacement
while stdin is held open, real Compose for both source modes and old strict API.
`.gitattributes` pins only this source template to LF; CI requires the real Compose
test. Approved older operator fixtures copy the actual template, not abbreviated
synthetic YAML; unsafe assertions and original test inventory are preserved.
Candidate-specific fake Docker rejection selection now records the emitter source
path in private fixture metadata and waits for input EOF, preserving its exact phase.
The comment-spoof negative assertion is stronger/earlier: literal-source refusal.

Frozen pre51 patch and all nine source hashes:
`../artifacts/issue50-pre51-validation.json` and `issue50-pre51-source.patch`.
Read-only reverse-apply check passed; no reverse or commit was performed.
Windows focused suite: 9pass/1symlink-privilege skip/0failure, 2.16s.
Native existing Node22 Linux image: cutover happy, literal spoof and invalid runtime
3/3pass, 37.59s, network disabled and live server untouched. Git Bash syntax passes.

Issue51 then received overlapping source ownership for separate exact voice-env
alignment. Issue50 deliberately did not change the environment allowlist. Its frozen
proof is not a post51/full-gate or deployment claim. Root owns combined gates and
publication; no owner cutover retry is authorized by these local results alone.

Root combined acceptance15:48UTC: pinned Windows Node22.23.2/Bash22,
lint/check exit0; full npmtest3384total/3221pass/163platform-environment skips,
0fail/0cancel, 3416531ms, frozen source PRE=POST. Required Linux CI still pending.
Native Linux focused50/51:19pass/1no-Docker skip; symlink and held-input replacement
passed. Real local Docker passed both source modes. Local receipts:
`../artifacts/issue50-51-local-gate-success.json` and
`../artifacts/issue50-51-focused-review.json`. The first document-prefix failure
was corrected without changing tests and its interrupted run was not reused.
