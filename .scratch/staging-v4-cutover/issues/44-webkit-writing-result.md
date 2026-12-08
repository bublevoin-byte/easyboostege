# 44 — Restore the native WebKit Writing result scenario

Status: in-progress
Blocked by: —
Spec: .scratch/staging-v4-cutover/spec.md#autonomous-webkit-writing-result-repair--2026-09-08

## What to build

Correct the demonstrated later WebKit Writing37 result failure without weakening original
scoring/owner/provider/draft assertions or changing the approved product design.

## Boundaries

- Fresh worker44 prepares read-only hypotheses while43 finishes native neighboring platforms.
- No browser/build/test execution or shared source edits until root releases the lane.
- Controlled executed RED and exact file claim before the smallest cause-backed repair.
- Preserve39–43 repairs, all old tests/data/assertions/timeouts and local fake-provider boundary.
- No added retry/sleep/skip/budget increase, expected-score rewrite, forcedclick or paid/live call.
- No app/source changes without cause; no dependencies/downloads or UI redesign.
- Root owns spec/status, independent reviews, full gates, per-ticket commits, push and exactCI.
- Server/archive/deploy/old Windows control/unrelated issue05/main/history remain out of scope.

## Definition of Done

- [x] Controlled real-browser RED distinguishes mock/response/access from rendering readiness.
- [x] Minimal repair preserves original Writing37 score6 and all remaining checks.
- [x] Complete original WebKit plus affected neighboring platform scenarios pass on finalcandidate.
- [x] Independent Standards and Spec reviews pass.
- [ ] Full pinned lint/check/unit/source/history gates and scoped publication pass.
- [ ] Complete exact-SHA canonical/platform CI is collected honestly.

## Evidence

Original sanitized WebKit43 scenario59288 CLOSED1 after64495ms. All three real transport
negativehealth/no-forwarding checks, local42/access denial, offlineWords/Grammar and complete
Grammar2.0 reload/transfer/fourlevels/authority section passed. Later demo1101 waits5000ms for
#rv_score==='6' after #scr12 was reached within10000ms. This is not fullWebKitPASS. Product
artifact remains553/06176e8e. Worker43 added cleanup-only nestedfinally after this run started;
shared demo then d26fe9afae25bb9094effa363c609ca9526a7fd79ffcd8833d1a7b479a52a87a.
Root released the browser lane and, after both43 reviews returned ZERO_FINDINGS, shared demo
edits. Full gate/new CI remains not started.

Native passive observer66894 reproduced the original score6/5000ms RED in64411ms, with offline
and full Grammar checks passing. One Writing37 POST carried the expected owner/idempotency;
the existing fixture callback was never entered. Actual local HTTP503 returned
WRITING_EVALUATION_SETTLEMENT_UNKNOWN, with the same owner/generation, available navigator.locks
and a controlled SW. The visible error was “Результат ещё не подтверждён”, score remained—.
Thus the local endpoint was reached instead of the test response; this is not evidence of a
rendering delay or justification to change expected scores. Controlled route/reload contrast
continues in the dedicated diagnostic, preserving all assertions and fake-provider isolation.

Controlled reduced comparisons: allow-SW with one reload24885/13623ms, late route67124/13648ms,
context.route62796/13147ms and no reload42178/12371ms all retain the same onePOST/zero callback/
HTTP503 failure. Changing only SW allow→block passes original Writing37=6, Writing38=14,
verdicts and exact two callback assertions in8392ms. Root approved e2e/demo.test.js only, plus
the dedicated diagnostic: isolate only WebKit Writing in an owned SW-blocked native context,
same device/origin/owner and identical HTTP fixture; keep the original SW context alive for
all offline/Grammar and subsequent Voice/Speaking/privacy checks. No product change or claim
that this isolated Writing fixture verifies SW-controlled execution.

## Final frozen local verification

Only demo and the dedicated diagnostic changed. The separate WebKit Writing page explicitly
matches both its server-confirmed session owner and the original page owner, uses no copied
successful state, and closes in finally. All original HTTP fixture data/actions/assertions and
deadlines remain; the original SW context resumes Voice/Speaking/privacy unchanged.

All full, native, uninstrumented scenarios passed on the same frozen bytes:
- WebKit43442 CLOSED0 in91904ms.
- Firefox52956 CLOSED0 in63848ms.
- Android60990 CLOSED0 in57719ms.

Pinned launch: debug/webkit-writing44.mjs --native [--firefox|--android], sanitizer only,
without diagnostic browser/route wrappers. Scoped ESLint, syntax of both files and diff checks
passed. No product/build changes; all owned browser/server children closed.
Demo SHA256 f5ec74d8e91ea327c0717c6568ad1d65a0b22d078c933c59ff6bb66ecd3b535a;
diagnostic461a9448b149c44d8a7c83dfc8aafeb1aa5c8cf9cfc55739e094ec737d12d98d.
Saved exact demo blob b6fd84ccb28902d0b17c6187d632236064fbf8fd, not a commit.

Independent Standards44 and Spec44 read the isolated43→44 diff and complete diagnostic,
verified both hashes before/after and returned ZERO_FINDINGS. Root independently verified
artifact553/06176e8e; postbuild1/1 passed742.0941ms. The mandatory combined pinned Windows
lint/check/unit gate tickets39-44-final-a completed EXIT0, session52831, with16 unchanged inputs.
Lint10549ms/check23472ms; unit3353total/3192pass/161existing skips/0fail/0cancel,
3549539.2878ms (runner3549866ms). Root checked terminal summary and absent runner11904.
Safe pause at2026-09-07 21:03UTC by user request; no active test. No commit, push or new CI yet;
first step and release readiness remain incomplete. Resume from scoped scans/publication once
the user says to continue, preserving the successful verification if source stays unchanged.

User resumed work on2026-09-08 Omsk. Root reverified all16 frozen inputs, empty index and
unchanged local/remote HEADfde5192. Continue scoped scans, six per-ticket commits and one
normal prototype push; complete hosted CI remains required. No successful full test is rerun.
