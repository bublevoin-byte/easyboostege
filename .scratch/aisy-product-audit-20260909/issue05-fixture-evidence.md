# Issue05 — deterministic observable-drift fixture receipt

2026-09-09. Test-only changes; no runtime/guard/deadline change, live action, new full run, or modification of the running frozen Linux snapshot.

## Contract assessment

Accepted for the existing **observable metadata recheck** seam. The original staging hooks append then truncate, leaving identical source bytes and size; expecting rejection assumed that a clock tick occurred. The revised hooks still perform those writes and explicitly change the real mtime, then assert actual device/inode/size preservation, actual mtime difference, and original content. The backup hook still writes different same-size bytes, then asserts the same identity premises and exact replacement content. All original rejection, primary-error order, foreign-output preservation and no-Postgres-command assertions remain unchanged.

The filesystem operations and stat results are real; no verifier or stat result is mocked. No sleeps/retries or new timing deadlines. These cases do not establish independent ctime-only coverage (the originals also did not distinguish mtime from ctime detection). The general metadata-identical same-tick concurrent mutation limitation in `linux-filesystem-identity-limit.md` is **not fixed**. The original failed full-run evidence remains valid and retained.

## Frozen source

| File | SHA-256 |
| --- | --- |
| `test/staging-bounded-stream.test.js` | `8b25554c68178bbb2d2c0986c31ae73eae822a3761514d8a6e7bbb22bd8bc4c7` |
| `test/production-image-build.test.js` | `01b7bcbbf8faec5489a7e39820b3b2934f4945d66acb39be5f79adfa207c33ad` |

Only staging's two existing hooks (now around lines310 and408), original first-test byte buffer naming, and the existing backup same-size block (lines2681 and2704–2715) changed. Removing only issue05's 13 new backup-block lines in memory reproduces the entire prior file SHA `afe0cfcac1cb61ad6781579e57882973c741a6feab5127590c05d4d2ba1868a5`; existing issue03 changes are therefore byte-preserved.

Observed unchanged runtime hashes after tests:

- `scripts/staging-bounded-stream.js`: `fdbe37a59f955e7853196e2788c7a1e1c4a87c47e1d7329cf370d9518c68034b`.
- `scripts/postgres-restore.js`: `7ffb00c6b7a5a05d4d4c845a95f8c62e4a5074da3b78148dcf9613dc0b10794d`.
- `scripts/postgres-verify-backup.js`: `1ffa32de30e833f7b1120fa5f96e1786c8ceaaa0e9e9d8d574e00d9dfd748ee7`.

## Focused GREEN

Runtime: `C:/Users/4FE4~1/AppData/Local/Temp/node-v22.23.2-win-x64/node.exe`.

Each changed case passed individually (`issue05-staging-descriptor-green.log`, `issue05-staging-primary-green.log`, `issue05-backup-green.log`). Final original uploaded-freeze family plus backup case:

```text
node --test --test-name-pattern="^uploaded release freeze |^restore and verification reject same-size in-place mutation during archive freeze$" --test-reporter=tap --test-reporter-destination=.scratch/aisy-product-audit-20260909/issue05-focused-final-green.log test/staging-bounded-stream.test.js test/production-image-build.test.js
```

Actual Node exit0; **8 tests, 8 PASS, 0 FAIL, 0 SKIP**, 232.2972ms. Scoped ESLint over both test files and `git diff --check -- <both files>` exited0. These are focused results, not the full required gate.

## Mutant sensitivity — actual RED

Scratch-only `issue05-mutant-loader.mjs` registers a Node loader for one explicitly selected exact source seam. It substitutes runtime module text **only in that test process**; it never writes runtime files. Each selected substitution must match once and emits `ISSUE05_MUTANT_APPLIED`; all five receipts contain that marker. Invoke with `ISSUE05_MUTANT=<name>` and the same pinned Node, adding `--import ./.scratch/aisy-product-audit-20260909/issue05-mutant-loader.mjs` to the corresponding single-test command. None was a full run.

| Mutant | Actual original-assertion failure | Receipt |
| --- | --- | --- |
| `staging-no-source-recheck` | Missing expected rejection | `issue05-mutant-staging-recheck.log` |
| `staging-primary-last` | Source drift must remain first error | `issue05-mutant-staging-primary-last.log` |
| `staging-delete-foreign-output` | Expected combined failure, but unsafe unlink removes cleanup rejection | `issue05-mutant-staging-delete-foreign-output.log` |
| `restore-no-source-recheck` | Unexpected next Docker image-inspect instead of source drift | `issue05-mutant-restore-no-source-recheck.log` |
| `verify-no-source-recheck` | Restore branch passes; verification reaches unexpected next Docker image-inspect | `issue05-mutant-verify-no-source-recheck.log` |

Each child had actual exit1, 0 PASS/1 FAIL. The synthetic Docker boundary rejects before any real Docker action. The foreign-output mutant is caught by the earlier original AggregateError assertion; this receipt does not claim its later byte-preservation assertion executed in that failing run. Normal unmutated case does execute all original assertions.

## Remaining acceptance

Independent standards reviewer read the exact frozen hashes and reported no findings. Independent spec/native Linux review and the final complete candidate gate remain parent-owned and pending. No commit or readiness claim is made here; issue05 remains in-progress until those requirements are recorded truthfully.
