import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { grammarMissionCanonicalReceiptSchema, grammarMissionCompletionEnvelopeSchema }
  from '../validation/grammar-mission.js';
import { createGrammarMissionOutbox, createGrammarMissionTransport, grammarMissionOutboxKey }
  from '../public/grammar-mission-outbox.js';

const ownerSource = await fs.readFile(new URL('../public/owner-incarnation.js', import.meta.url), 'utf8');
const syncSource = await fs.readFile(new URL('../public/sync.js', import.meta.url), 'utf8');
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const D = '44444444-4444-4444-8444-444444444444';
const draft = (missionId, answer = 'own words') => ({ missionId, phase: 'guided_question', answer,
  manifest: { missionId, issuedAt: 0, catalogVersion: 'pilot.v1', mode: 'guided',
    expectedObjectiveRevision: 0,
    objectiveRef: { objectiveId: 'objective.one', objectiveRevision: 1 },
    roleAssignments: [{ role: 'guided', order: 0 }, { role: 'initial', order: 1 }] } });
const envelope = (missionId, completionId, reason = 'completed') => ({
  schemaVersion: 1, missionId, completionId, manifestDigest: 'a'.repeat(64),
  terminalReason: reason, answers: [], supportEvents: [],
});
const receipt = (entry) => ({ missionId: entry.missionId, completionId: entry.completionId,
  receiptId: D, payloadDigest: 'a'.repeat(64), acceptedAt: 1000,
  objectiveRef: { objectiveId: 'objective.one', objectiveRevision: 1 },
  catalogVersion: 'pilot.v1', policyVersion: 'grammar-missions-v1', resultKind: 'partial', canonicalOutcomes: [],
  participationFactId: null, objectiveRevision: 1, evidenceStage: 'unseen',
  reviewStatus: 'not_due', eligibleAt: null, rewardFacts: [], unlockedCriteria: [],
  planSync: 'not_applicable' });
assert.equal(grammarMissionCanonicalReceiptSchema.safeParse(receipt(envelope(A, B))).success, true);

function storageFixture() {
  const values = new Map();
  let failWrite = false;
  return {
    values,
    set failWrite(value) { failWrite = value; },
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { if (failWrite) throw new DOMException('Quota', 'QuotaExceededError'); values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
  };
}
function lockFixture() {
  const tails = new Map();
  return { async request(name, options, callback) {
    if (typeof options === 'function') { callback = options; options = {}; }
    if (options.ifAvailable && tails.has(name)) return callback(null);
    const before = tails.get(name) || Promise.resolve();
    let release;
    const done = new Promise((resolve) => { release = resolve; });
    tails.set(name, done);
    await before;
    try { return await callback({ name }); }
    finally { tails.delete(name); release(); }
  } };
}
function client(storage, locks, name, api = null) {
  const window = { localStorage: storage, navigator: { locks }, addEventListener() {},
    BroadcastChannel: undefined };
  const context = vm.createContext({ window, localStorage: storage, navigator: window.navigator,
    queueMicrotask, setTimeout, clearTimeout, fetch: async () => { throw new Error('offline'); } });
  vm.runInContext(ownerSource, context);
  vm.runInContext(syncSource, context);
  window.EasyBoostSync.setOwner(name);
  const transport = api || { get: async () => { throw { status: 404 }; },
    post: async (_path, value) => ({ receipt: receipt(value) }) };
  const outbox = createGrammarMissionOutbox({ sync: window.EasyBoostSync, storage,
    locks, editorId: `${name}:${Math.random()}`, api: transport, random: () => 0, now: () => 1000 });
  return { outbox, sync: window.EasyBoostSync, window };
}
const revision = async (outbox) => (await outbox.inspect()).revision;
const save = async (outbox, value) => outbox.saveDraft(value, await revision(outbox));
const fenceEvent = (missionId, role = 'guided', order = 0) => ({ eventId: D, kind: 'rule',
  questionInstanceId: `${missionId}:${role}:${order}` });
const fence = async (outbox, id, event = fenceEvent(id)) =>
  outbox.fenceAssistance(id, event, await revision(outbox));
const queue = async (outbox, value) => outbox.queueCompletion(value, await revision(outbox));
const replace = async (outbox, value, partialEnvelope) => outbox.start(value,
  { partialEnvelope, expectedRevision: await revision(outbox) });
const takeover = async (outbox, id) => outbox.takeover(id, await revision(outbox));
const issueRequest = (requestId = C) => ({ requestId, objectiveId: 'objective.one',
  mode: 'guided', expectedObjectiveRevision: 0, resume: false });

test('issue intent persists exact request before network and commits atomically to the draft', async () => {
  const storage = storageFixture(); const locks = lockFixture();
  const first = client(storage, locks, 'alice');
  const request = issueRequest();
  const catalogSnapshot = { version: 'pilot.v1', objectives: [draft(A).manifest.objectiveRef],
    items: [{ itemId: 'item.1', itemRevision: 1 }] };
  storage.failWrite = true;
  assert.equal((await first.outbox.reserveIssue(request, 0)).code, 'STORAGE_UNAVAILABLE');
  assert.equal(storage.values.size, 0);
  storage.failWrite = false;
  assert.equal((await first.outbox.reserveIssue(request, 0, null, catalogSnapshot)).ok, true);
  assert.deepEqual((await first.outbox.inspect()).issueIntent.request, request);
  assert.equal((await first.outbox.reserveIssue(issueRequest(D), 1)).intent.request.requestId, C);
  const reloaded = client(storage, locks, 'alice');
  assert.equal((await reloaded.outbox.reserveIssue(issueRequest(D), 1)).code, 'CONFLICT');
  assert.equal((await reloaded.outbox.takeoverIssue(1)).ok, true);
  assert.deepEqual((await reloaded.outbox.inspect()).issueIntent.catalogSnapshot, catalogSnapshot);
  assert.equal((await first.outbox.commitIssue(C, draft(A), 2)).code, 'CONFLICT');
  assert.equal((await reloaded.outbox.commitIssue(C, draft(A), 1)).code, 'CONFLICT');
  assert.equal((await reloaded.outbox.commitIssue(C, draft(A), 2)).ok, true);
  const final = await reloaded.outbox.inspect();
  assert.equal(final.issueIntent, null);
  assert.equal(final.active.draft.missionId, A);
  assert.equal(final.pending.length, 0);
});

test('issue rejection clears only the matching request, editor and journal revision', async () => {
  const storage = storageFixture(); const locks = lockFixture();
  const first = client(storage, locks, 'alice').outbox;
  const second = client(storage, locks, 'alice').outbox;
  const otherOwner = client(storage, locks, 'bob').outbox;
  assert.equal((await first.reserveIssue(issueRequest(), 0)).ok, true);
  assert.equal((await first.rejectIssue(D, 1)).code, 'CONFLICT');
  assert.equal((await second.rejectIssue(C, 1)).code, 'CONFLICT');
  assert.equal((await otherOwner.rejectIssue(C, 1)).code, 'CONFLICT');
  assert.equal((await second.takeoverIssue(1)).ok, true);
  assert.equal((await first.rejectIssue(C, 2)).code, 'CONFLICT');
  assert.equal((await second.rejectIssue(C, 1)).code, 'CONFLICT');
  assert.equal((await second.inspect()).issueIntent.request.requestId, C);
  assert.equal((await second.rejectIssue(C, 2)).ok, true);
  assert.equal((await second.inspect()).issueIntent, null);
  assert.equal((await first.reserveIssue(issueRequest(D), 3)).ok, true);
  assert.equal((await first.rejectIssue(C, 4)).code, 'CONFLICT');
  assert.equal((await first.commitIssue(D, draft(A), 4)).ok, true);
  assert.equal((await first.rejectIssue(D, 5)).code, 'CONFLICT');
  assert.equal((await first.inspect()).active.draft.missionId, A);
});

test('issue intent stays on failed draft write and a closed replay can be resolved without a runner', async () => {
  const storage = storageFixture(); const locks = lockFixture();
  const { outbox, sync } = client(storage, locks, 'alice');
  assert.equal((await outbox.reserveIssue(issueRequest(), 0)).ok, true);
  storage.failWrite = true;
  assert.equal((await outbox.commitIssue(C, draft(A), 1)).code, 'STORAGE_UNAVAILABLE');
  storage.failWrite = false;
  assert.equal((await outbox.inspect()).issueIntent.request.requestId, C);
  assert.equal((await outbox.inspect()).active, null);
  assert.equal((await outbox.resolveClosedIssue(C, draft(A).manifest,
    receipt(envelope(A, B)), 1)).ok, true);
  assert.equal((await outbox.inspect()).active, null);
  sync.setOwner('bob');
  assert.equal((await outbox.reserveIssue(issueRequest(D), 2)).code, 'CONFLICT');
  assert.equal((await outbox.inspect()).issueIntent, null);
});

test('issue request validation rejects malformed new and stored intents without changing their bytes', async () => {
  const storage = storageFixture(); const locks = lockFixture();
  const { outbox } = client(storage, locks, 'alice');
  const invalid = [
    { ...issueRequest(), objectiveId: '' }, { ...issueRequest(), mode: 'unknown' },
    { ...issueRequest(), expectedObjectiveRevision: -1 },
    { ...issueRequest(), expectedObjectiveRevision: 1.5 },
    { ...issueRequest(), resume: 'false' }, { ...issueRequest(), extra: true },
  ];
  for (const request of invalid) assert.equal((await outbox.reserveIssue(request, 0)).code, 'VALIDATION_ERROR');
  assert.equal(storage.values.size, 0);
  assert.equal((await outbox.reserveIssue(issueRequest(), 0)).ok, true);
  const key = grammarMissionOutboxKey('alice', 0);
  const original = storage.getItem(key);
  for (const request of invalid) {
    const record = JSON.parse(original);
    record.issueIntent.request = request;
    const malformed = JSON.stringify(record);
    storage.setItem(key, malformed);
    assert.equal((await outbox.inspect()).code, 'UNSUPPORTED_VERSION');
    assert.equal((await outbox.reserveIssue(issueRequest(D), 1)).code, 'UNSUPPORTED_VERSION');
    assert.equal(storage.getItem(key), malformed);
  }
  storage.setItem(key, original);
  assert.equal((await outbox.inspect()).issueIntent.request.requestId, C);
});

test('closed replay uses the complete canonical receipt validator before resolving intent', async () => {
  const { outbox } = client(storageFixture(), lockFixture(), 'alice');
  const manifest = draft(A).manifest;
  const accepted = receipt(envelope(A, B));
  assert.equal(outbox.verifyClosedReceipt(manifest, accepted), true);
  assert.equal((await outbox.reserveIssue(issueRequest(), 0)).ok, true);
  assert.equal((await outbox.commitIssue(C, { ...draft(A), manifest: {
    ...manifest, mode: 'initial' } }, 1)).code, 'CONFLICT');
  assert.equal((await outbox.resolveClosedIssue(C, manifest,
    { ...accepted, rewardFacts: undefined }, 1)).code, 'INVALID_RECEIPT');
  assert.equal((await outbox.inspect()).issueIntent.request.requestId, C);
  for (const field of ['receiptId', 'completionId', 'payloadDigest', 'participationFactId',
    'objectiveRevision', 'evidenceStage', 'reviewStatus', 'rewardFacts', 'unlockedCriteria', 'planSync']) {
    const malformed = structuredClone(accepted);
    delete malformed[field];
    assert.equal(outbox.verifyClosedReceipt(manifest, malformed), false, field);
  }
  assert.equal(outbox.verifyClosedReceipt(manifest, { ...accepted, canonicalOutcomes: [{}] }), false);
  assert.equal(outbox.verifyClosedReceipt(manifest, { ...accepted, objectiveRef: {
    ...accepted.objectiveRef, objectiveRevision: 2 } }), false);
  assert.equal((await outbox.resolveClosedIssue(C, manifest, accepted, 1)).ok, true);
});

test('one durable record survives reload; partial is queued before a new draft replaces active', async () => {
  const storage = storageFixture(); const locks = lockFixture();
  const first = client(storage, locks, 'alice');
  assert.equal((await first.outbox.start(draft(A))).ok, true);
  assert.equal((await save(first.outbox, draft(A, 'edited'))).ok, true);
  const before = storage.getItem(grammarMissionOutboxKey('alice', 0));
  storage.failWrite = true;
  assert.equal((await replace(first.outbox, draft(B), envelope(A, C, 'partial'))).code,
    'STORAGE_UNAVAILABLE');
  assert.equal(storage.getItem(grammarMissionOutboxKey('alice', 0)), before);
  storage.failWrite = false;
  assert.equal((await replace(first.outbox, draft(B), envelope(A, C, 'partial'))).ok, true);
  const reloaded = client(storage, locks, 'alice');
  assert.equal((await reloaded.outbox.inspect()).active.draft.missionId, B);
  assert.deepEqual((await reloaded.outbox.inspect()).pending.map((item) => item.envelope.missionId), [A]);
  assert.equal((await reloaded.outbox.resume(A)).code, 'UNKNOWN_LOCAL_HISTORY');
  assert.equal((await reloaded.outbox.resume(B)).ok, true);
  assert.equal((await save(reloaded.outbox, draft(B))).code, 'CONFLICT');
  assert.equal((await takeover(reloaded.outbox, B)).ok, true);
  assert.equal((await save(first.outbox, draft(B))).code, 'CONFLICT');
});

test('assistance fence is durable before reveal and failed write leaves independent draft', async () => {
  const storage = storageFixture(); const locks = lockFixture(); const { outbox } = client(storage, locks, 'alice');
  assert.equal((await outbox.start(draft(A))).ok, true);
  storage.failWrite = true;
  assert.equal((await fence(outbox, A)).code, 'STORAGE_UNAVAILABLE');
  storage.failWrite = false;
  assert.equal((await outbox.inspect()).active.assisted, false);
  assert.equal((await fence(outbox, A)).ok, true);
  const reloaded = client(storage, locks, 'alice');
  assert.equal((await reloaded.outbox.inspect()).active.assisted, true);
  assert.equal((await save(outbox, draft(A))).code, 'CONFLICT');
});

test('queue cap and thrown storage write preserve existing work', async () => {
  const storage = storageFixture(); const locks = lockFixture(); const { outbox } = client(storage, locks, 'alice');
  for (let index = 0; index < 20; index += 1) {
    const missionId = `${String(index + 1).padStart(8, '0')}-1111-4111-8111-111111111111`;
    const completionId = `${String(index + 1).padStart(8, '0')}-2222-4222-8222-222222222222`;
    assert.equal((await outbox.start(draft(missionId))).ok, true);
    assert.equal((await queue(outbox, envelope(missionId, completionId))).ok, true);
  }
  assert.equal((await outbox.start(draft(A))).ok, true);
  assert.equal((await queue(outbox, envelope(A, B))).code, 'LOCAL_QUEUE_FULL');
  assert.equal((await outbox.inspect()).active.draft.missionId, A);
  assert.equal((await replace(outbox, draft(B), envelope(A, C, 'partial'))).code,
    'LOCAL_QUEUE_FULL');
  assert.equal((await outbox.inspect()).active.draft.missionId, A);
  storage.failWrite = true;
  assert.equal((await save(outbox, draft(A, 'unsaved'))).code, 'STORAGE_UNAVAILABLE');
  storage.failWrite = false;
  assert.equal((await outbox.inspect()).active.draft.answer, 'own words');
});

test('no Web Locks fails closed and no journal cannot resume a server summary', async () => {
  const storage = storageFixture(); const { outbox } = client(storage, null, 'alice');
  assert.equal((await outbox.start(draft(A))).code, 'STORAGE_UNAVAILABLE');
  assert.equal((await outbox.resume(A)).code, 'STORAGE_UNAVAILABLE');
  assert.equal(storage.values.size, 0);
  const supported = client(storage, lockFixture(), 'alice');
  assert.equal((await supported.outbox.resume(A)).code, 'UNKNOWN_LOCAL_HISTORY');
});

test('default browser bootstrap tolerates denied storage and absent editor identity', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true,
    get() { throw new DOMException('Denied', 'SecurityError'); } });
  try {
    const unavailable = createGrammarMissionOutbox({ sync: {} });
    assert.equal((await unavailable.inspect()).code, 'STORAGE_UNAVAILABLE');
    assert.equal((await unavailable.flushUntilIdle()).code, 'STORAGE_UNAVAILABLE');
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  }
  const noIdentity = createGrammarMissionOutbox({ sync: {}, storage: storageFixture(),
    locks: lockFixture(), editorId: null });
  assert.equal((await noIdentity.start(draft(A))).code, 'STORAGE_UNAVAILABLE');
});

test('lost POST response checks receipt then removes only matching oldest envelope', async () => {
  const storage = storageFixture(); const locks = lockFixture(); const calls = [];
  let postCount = 0;
  const api = { async get(path) { calls.push(`GET ${path}`); return { receipt: receipt(envelope(A, B)) }; },
    async post(path, value) { calls.push(`POST ${path}`); postCount += 1;
      if (postCount === 1) throw { code: 'NETWORK_ERROR' };
      return { receipt: receipt(value) }; } };
  const { outbox } = client(storage, locks, 'alice', api);
  await outbox.start(draft(A)); await queue(outbox, envelope(A, B));
  await outbox.start(draft(C)); await queue(outbox, envelope(C, D));
  assert.equal((await outbox.flush()).code, 'NETWORK_ERROR');
  assert.deepEqual((await outbox.inspect()).pending.map((item) => item.envelope.missionId), [A, C]);
  // Advance the test clock by recreating an outbox using the same editor-independent storage.
  const retry = createGrammarMissionOutbox({ sync: client(storage, locks, 'alice', api).sync,
    storage, locks, editorId: 'retry', api, now: () => 4000, random: () => 0 });
  assert.equal((await retry.flush()).status, 'confirmed');
  assert.deepEqual((await retry.inspect()).pending.map((item) => item.envelope.missionId), [C]);
  assert.equal(calls[1].startsWith('GET '), true);
  assert.equal((await retry.flush()).status, 'confirmed');
});

test('logout and late response cannot remove previous owner work; deletion purges namespace', async () => {
  const storage = storageFixture(); const locks = lockFixture();
  let release;
  const response = new Promise((resolve) => { release = resolve; });
  const api = { get: async () => { throw { status: 404 }; }, post: async () => response };
  const first = client(storage, locks, 'alice', api);
  await first.outbox.start(draft(A)); await queue(first.outbox, envelope(A, B));
  const pending = first.outbox.flush();
  await new Promise((resolve) => setImmediate(resolve));
  first.outbox.ownerChanged(); first.sync.setOwner(null); first.sync.setOwner('bob');
  release({ receipt: receipt(envelope(A, B)) });
  assert.equal((await pending).code, 'OWNER_MISMATCH');
  assert.equal((await first.outbox.inspect()).missing, true);
  assert.equal(storage.getItem(grammarMissionOutboxKey('alice', 0)) !== null, true);
  first.sync.setOwner('alice');
  assert.equal((await first.sync.clearOwner()), true);
  assert.equal(storage.getItem(grammarMissionOutboxKey('alice', 0)), null);
});

test('transport binds expected owner, rejects wrong response owner and parses Retry-After', async () => {
  const requests = [];
  const transport = createGrammarMissionTransport({ origin: 'https://example.test', clock: () => 0,
    fetcher: async (url, options) => { requests.push({ url, options }); return {
      ok: false, status: 429, headers: { get(name) { return ({
        'x-easyboost-response-owner': 'alice', 'retry-after': '7', date: 'Thu, 01 Jan 1970 00:00:00 GMT',
      })[name.toLowerCase()] || null; } }, json: async () => ({ error: { code: 'RATE_LIMIT' } }),
    }; } });
  await assert.rejects(transport.post('/api/v1/grammar/missions/a/completions', {}, { owner: 'alice' }),
    (error) => error.retryAfterMs === 7000);
  assert.equal(requests[0].options.credentials, 'same-origin');
  assert.equal(requests[0].options.headers['X-EasyBoost-Expected-Owner'], 'alice');
  const mismatch = createGrammarMissionTransport({ origin: 'https://example.test', fetcher: async () => ({
    ok: true, status: 200, headers: { get: () => 'bob' }, json: async () => ({ receipt: {} }),
  }) });
  await assert.rejects(mismatch.get('/api/v1/grammar/missions/a/receipt', { owner: 'alice' }),
    (error) => error.code === 'OWNER_MISMATCH');
});

test('two tabs cannot replay stale draft, assistance or completion after takeover', async () => {
  const storage = storageFixture(); const locks = lockFixture();
  const left = client(storage, locks, 'alice').outbox;
  const right = client(storage, locks, 'alice').outbox;
  await left.start(draft(A));
  const oldRevision = await revision(left);
  assert.equal((await right.takeover(A, oldRevision)).ok, true);
  const takeoverRevision = await revision(right);
  assert.equal((await left.saveDraft(draft(A, 'stale'), oldRevision)).code, 'CONFLICT');
  assert.equal((await right.saveDraft(draft(A, 'new answer'), takeoverRevision)).ok, true);
  assert.equal((await right.fenceAssistance(A, fenceEvent(A), takeoverRevision)).code, 'CONFLICT');
  const beforeFence = await revision(right);
  assert.equal((await right.fenceAssistance(A, fenceEvent(A), beforeFence)).ok, true);
  assert.equal((await right.queueCompletion(envelope(A, B), beforeFence)).code, 'CONFLICT');
  assert.equal((await queue(right, envelope(A, B))).ok, true);
  const pending = (await right.inspect()).pending[0];
  assert.equal(pending.envelope.supportEvents.length, 1);
  assert.equal(pending.envelope.supportEvents[0].questionInstanceId, `${A}:guided:0`);
  assert.equal(pending.sourceDraft.answer, 'new answer');
  assert.equal(pending.sourceDraft.assisted, true);
  assert.equal((await left.inspect()).active, null);
});

test('checkpoint fence persists into zero-answer partial; guided fence stays scoped', async () => {
  const storage = storageFixture(); const locks = lockFixture();
  const outbox = client(storage, locks, 'alice').outbox;
  await outbox.start(draft(A));
  assert.equal((await fence(outbox, A, fenceEvent(A, 'initial', 1))).ok, true);
  const partial = envelope(A, B, 'partial');
  assert.equal((await queue(outbox, partial)).ok, true);
  assert.equal((await outbox.inspect()).pending[0].envelope.supportEvents[0].questionInstanceId,
    `${A}:initial:1`);
  assert.equal(grammarMissionCompletionEnvelopeSchema.safeParse((await outbox.inspect()).pending[0].envelope).success,
    true);
  await outbox.start(draft(C));
  const guidedHelp = fenceEvent(C, 'guided', 0);
  assert.equal((await fence(outbox, C, guidedHelp)).ok, true);
  const guidedCompletion = { ...envelope(C, D), answers: [{ answerId: B,
    itemRef: { catalogVersion: 'pilot.v1', itemId: 'item.one', itemRevision: 1 },
    questionInstanceId: guidedHelp.questionInstanceId, role: 'guided', ordinal: 0,
    rawAnswer: 'own words', supportEvents: [guidedHelp], action: 'answered', localSequence: 1 }] };
  assert.equal((await queue(outbox, guidedCompletion)).ok, true);
  assert.equal((await outbox.inspect()).pending[1].envelope.supportEvents[0].questionInstanceId,
    `${C}:guided:0`);
  assert.equal(grammarMissionCompletionEnvelopeSchema.safeParse((await outbox.inspect()).pending[1].envelope).success,
    true);
});

test('malformed success receipt stays pending and lookup is retried', async () => {
  const storage = storageFixture(); const locks = lockFixture();
  let posts = 0; let gets = 0;
  const api = { post: async () => { posts += 1; return { receipt: {
    missionId: A, completionId: B, receiptId: D,
  } }; }, get: async () => { gets += 1; return { receipt: receipt(envelope(A, B)) }; } };
  const outbox = client(storage, locks, 'alice', api).outbox;
  await outbox.start(draft(A)); await queue(outbox, envelope(A, B));
  assert.equal((await outbox.flush()).code, 'INVALID_RECEIPT');
  assert.equal((await outbox.inspect()).pending.length, 1);
  const retry = createGrammarMissionOutbox({ sync: client(storage, locks, 'alice', api).sync,
    storage, locks, editorId: 'retry', api, now: () => 4000 });
  assert.equal((await retry.flush()).status, 'confirmed');
  assert.equal((await retry.inspect()).pending.length, 0);
  assert.equal(posts, 1); assert.equal(gets, 1);
});

test('missing canonical receipt fields never clear a pending envelope', async () => {
  for (const field of ['participationFactId', 'eligibleAt', 'planSync']) {
    const storage = storageFixture(); const locks = lockFixture();
    const malformed = receipt(envelope(A, B));
    delete malformed[field];
    assert.equal(grammarMissionCanonicalReceiptSchema.safeParse(malformed).success, false);
    const api = { async post() { return { receipt: malformed }; },
      async get() { throw { status: 404 }; } };
    const outbox = client(storage, locks, 'alice', api).outbox;
    await outbox.start(draft(A)); await queue(outbox, envelope(A, B));
    assert.equal((await outbox.flush()).code, 'INVALID_RECEIPT', field);
    assert.equal((await outbox.inspect()).pending.length, 1, field);
  }
});

test('server-invalid receipt formats, enums, bounds and nested rows cannot confirm work', async () => {
  const answered = { ...envelope(A, B, 'partial'), answers: [{ answerId: C,
    itemRef: { catalogVersion: 'pilot.v1', itemId: 'item.one', itemRevision: 1 },
    questionInstanceId: `${A}:guided:0`, role: 'guided', ordinal: 0,
    rawAnswer: 'own words', supportEvents: [], action: 'answered', localSequence: 1 }] };
  const canonical = () => ({ ...receipt(answered), canonicalOutcomes: [{ answerId: C,
    questionInstanceId: `${A}:guided:0`, itemRef: answered.answers[0].itemRef,
    role: 'guided', correct: true, assisted: false, diagnosis: null }] });
  assert.equal(grammarMissionCanonicalReceiptSchema.safeParse(canonical()).success, true);
  const malformed = [
    ['uuid grouping', (row) => { row.receiptId = `aaaaaaaa-${'a'.repeat(27)}`; }],
    ['uuid version', (row) => { row.receiptId = 'aaaaaaaa-aaaa-0aaa-8aaa-aaaaaaaaaaaa'; }],
    ['uuid variant', (row) => { row.receiptId = 'aaaaaaaa-aaaa-4aaa-caaa-aaaaaaaaaaaa'; }],
    ['nullable uuid', (row) => { row.participationFactId = 'not-a-uuid'; }],
    ['time bound', (row) => { row.acceptedAt = -1; }],
    ['nullable time bound', (row) => { row.eligibleAt = -1; }],
    ['result enum', (row) => { row.resultKind = 'invented'; }],
    ['plan enum', (row) => { row.planSync = 'later'; }],
    ['revision bound', (row) => { row.objectiveRevision = -1; }],
    ['nested uuid', (row) => { row.canonicalOutcomes[0].answerId = 'bad'; }],
    ['nested enum', (row) => { row.canonicalOutcomes[0].diagnosis = 'guess'; }],
    ['nested ref bound', (row) => { row.canonicalOutcomes[0].itemRef.itemRevision = 0; }],
    ['nested boolean', (row) => { row.canonicalOutcomes[0].correct = 'yes'; }],
    ['nested question bound', (row) => { row.canonicalOutcomes[0].questionInstanceId = ''; }],
    ['reward fact', (row) => { row.rewardFacts = [{ id: 'bad', kind: 'reward', points: 1 }]; }],
    ['stable criterion', (row) => { row.unlockedCriteria = ['Invalid']; }],
    ['version bound', (row) => { row.catalogVersion = 'x'; }],
    ['policy version', (row) => { row.policyVersion = 'wrong'; }],
    ['digest format', (row) => { row.payloadDigest = 'bad'; }],
    ['objective stable id', (row) => { row.objectiveRef.objectiveId = 'Invalid'; }],
    ['extra field', (row) => { row.extra = true; }],
  ];
  for (const [label, mutate] of malformed) {
    const candidate = structuredClone(canonical());
    mutate(candidate);
    assert.equal(grammarMissionCanonicalReceiptSchema.safeParse(candidate).success, false, label);
    const storage = storageFixture(); const locks = lockFixture();
    const api = { async post() { return { receipt: candidate }; },
      async get() { throw { status: 404 }; } };
    const outbox = client(storage, locks, 'alice', api).outbox;
    await outbox.start(draft(A)); await queue(outbox, answered);
    assert.equal((await outbox.flush()).code, 'INVALID_RECEIPT', label);
    assert.equal((await outbox.inspect()).pending.length, 1, label);
  }
  const storage = storageFixture(); const locks = lockFixture();
  const api = { async post() { return { receipt: canonical() }; },
    async get() { throw { status: 404 }; } };
  const outbox = client(storage, locks, 'alice', api).outbox;
  await outbox.start(draft(A)); await queue(outbox, answered);
  assert.equal((await outbox.flush()).status, 'confirmed');
});

test('payload conflict is quarantined with its source draft and counts against capacity', async () => {
  const storage = storageFixture(); const locks = lockFixture();
  const api = { async post() { throw { code: 'PAYLOAD_CONFLICT', status: 409 }; },
    async get() { throw { status: 404 }; } };
  const outbox = client(storage, locks, 'alice', api).outbox;
  await outbox.start(draft(A, 'keep this answer')); await queue(outbox, envelope(A, B));
  assert.equal((await outbox.flush()).code, 'PAYLOAD_CONFLICT');
  const state = await outbox.inspect();
  assert.equal(state.pending.length, 0);
  assert.equal(state.quarantine.length, 1);
  assert.equal(state.quarantine[0].sourceDraft.answer, 'keep this answer');
  assert.equal((await outbox.start(draft(A))).code, 'PAYLOAD_CONFLICT');
});

test('gateway auth error without response owner remains typed and retry date uses server clock', async () => {
  const response = (status, retryAfter, date) => ({ ok: false, status,
    headers: { get(name) { return ({ 'retry-after': retryAfter, date })[name.toLowerCase()] || null; } },
    json: async () => ({ error: { code: status === 401 ? 'AUTH_REQUIRED' : 'RATE_LIMIT' } }),
  });
  const unauthorized = createGrammarMissionTransport({ origin: 'https://example.test',
    fetcher: async () => response(401) });
  await assert.rejects(unauthorized.get('/api/v1/grammar/missions/a/receipt', { owner: 'alice' }),
    (error) => error.status === 401 && error.code === 'AUTH_REQUIRED');
  const throttled = createGrammarMissionTransport({ origin: 'https://example.test',
    clock: () => 10_000_000,
    fetcher: async () => response(429, 'Thu, 01 Jan 1970 00:00:08 GMT', 'Thu, 01 Jan 1970 00:00:05 GMT') });
  await assert.rejects(throttled.get('/api/v1/grammar/missions/a/receipt', { owner: 'alice' }),
    (error) => error.retryAfterMs === 3000);
});

test('plain-text gateway 429 preserves status and Retry-After', async () => {
  const transport = createGrammarMissionTransport({ origin: 'https://example.test',
    fetcher: async () => new Response('Too many requests', {
      status: 429, headers: { 'Retry-After': '120' },
    }) });
  await assert.rejects(transport.get('/api/v1/grammar/missions/a/receipt', { owner: 'alice' }),
    (error) => error.status === 429 && error.retryAfterMs === 120_000
      && error.code === 'REQUEST_FAILED');
});

test('idle online outbox retries after server delay without a new online event', async () => {
  const storage = storageFixture(); const locks = lockFixture();
  let posts = 0; let gets = 0;
  const api = { async post(_path, value) { posts += 1;
    if (posts === 1) throw { code: 'RATE_LIMIT', status: 429, retryAfterMs: 30 };
    return { receipt: receipt(value) }; },
  async get() { gets += 1; throw { status: 404 }; } };
  const { sync } = client(storage, locks, 'alice', api);
  const outbox = createGrammarMissionOutbox({ sync, storage, locks, editorId: 'retry-owner', api });
  await outbox.start(draft(A)); await queue(outbox, envelope(A, B));
  assert.equal((await outbox.flushUntilIdle()).code, 'RATE_LIMIT');
  const deadline = Date.now() + 1500;
  while ((await outbox.inspect()).pending.length && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal((await outbox.inspect()).pending.length, 0);
  assert.equal(posts, 2); assert.equal(gets, 1);
});

test('owner change cancels a scheduled retry and leaves old work isolated', async () => {
  const storage = storageFixture(); const locks = lockFixture();
  let posts = 0;
  const api = { async post() { posts += 1; throw { code: 'RATE_LIMIT', status: 429,
    retryAfterMs: 30 }; }, async get() { throw { status: 404 }; } };
  const { outbox, sync } = client(storage, locks, 'alice', api);
  await outbox.start(draft(A)); await queue(outbox, envelope(A, B));
  // This fixture's fixed clock keeps the delay durable while the owner changes.
  assert.equal((await outbox.flushUntilIdle()).code, 'RATE_LIMIT');
  outbox.ownerChanged(); sync.setOwner('bob');
  await new Promise((resolve) => setTimeout(resolve, 75));
  assert.equal(posts, 1);
  assert.equal(storage.getItem(grammarMissionOutboxKey('alice', 0)) !== null, true);
});

test('account deletion invalidates scheduled retry and purges unloaded namespace', async () => {
  const storage = storageFixture(); const locks = lockFixture();
  let posts = 0;
  const api = { async post() { posts += 1; throw { code: 'RATE_LIMIT', status: 429,
    retryAfterMs: 30 }; }, async get() { throw { status: 404 }; } };
  const { outbox, sync } = client(storage, locks, 'alice', api);
  await outbox.start(draft(A)); await queue(outbox, envelope(A, B));
  await outbox.flushUntilIdle();
  assert.equal(await sync.clearOwner(), true);
  await new Promise((resolve) => setTimeout(resolve, 75));
  assert.equal(posts, 1);
  assert.equal(storage.getItem(grammarMissionOutboxKey('alice', 0)), null);
});

test('transport timeout covers response body consumption', async () => {
  const transport = createGrammarMissionTransport({ origin: 'https://example.test', timeoutMs: 20,
    fetcher: async (_url, options) => ({ ok: true, status: 200,
      headers: { get: () => 'alice' },
      json: () => new Promise((_resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      }) }) });
  await assert.rejects(transport.get('/api/v1/grammar/missions/a/receipt', { owner: 'alice' }),
    (error) => error.code === 'NETWORK_ERROR');
});
