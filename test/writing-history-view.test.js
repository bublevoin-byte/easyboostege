import assert from 'node:assert/strict';
import test from 'node:test';
import { createWritingHistoryController, writingDraftRows, writingHistoryPage } from '../public/writing-history-view.js';

const record = (id, extra = {}) => ({ attemptId: id, taskType: 'writing_37',
  createdAt: '2026-09-13T10:00:00Z', reviewAvailable: true,
  summary: { got: 5, max: 6 }, ...extra });
const page = (items, nextBeforeId = null) => ({ contractVersion: 'writing-attempt-history-v1', items, nextBeforeId });
const deferred = () => { let resolve; let reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };

function harness() {
  let authority = { owner: 'learner-a', ownerGeneration: 1 };
  const requests = [];
  const invalidated = [];
  const views = [];
  const controller = createWritingHistoryController({
    captureOwner: () => authority,
    isOwnerCurrent: (captured) => captured?.owner === authority.owner
      && captured.ownerGeneration === authority.ownerGeneration,
    getPage: (beforeId, owner) => { const result = deferred(); requests.push({ ...result, beforeId, owner }); return result.promise; },
    responseOwner: (payload) => payload.owner,
    invalidateOwner: async (owner) => { invalidated.push(owner); },
    isAuthorityFailure: (error) => error.status === 401,
    isOffline: (error) => error.status === 0,
    presentError: (error) => error.message,
    render: (view) => views.push(view),
  });
  const reply = (index, value) => requests[index].resolve({ ...value, owner: requests[index].owner.owner });
  return { controller, requests, views, invalidated, reply,
    setOwner: (owner) => { authority = owner; } };
}

test('history projection keeps only server identity and bounded summary, with no answer or feedback leak', () => {
  const result = writingHistoryPage(page([record(3, { learnerText: 'private answer', feedback: 'private feedback' }),
    record(2, { reviewAvailable: false, summary: { got: 6, max: 6 } }),
    record(1, { summary: { got: 70, max: 6 }, createdAt: 'invalid' })]));
  assert.equal(result.items[0].score, '5 из 6');
  assert.equal(result.items[1].score, null);
  assert.equal(result.items[2].score, null);
  assert.equal(result.items[2].date, null);
  assert.doesNotMatch(JSON.stringify(result), /private answer|private feedback/u);
  assert.throws(() => writingHistoryPage(page([record(2), record(2)])), /Некорректная/u);
  assert.throws(() => writingHistoryPage(page([record(3)], 4)), /последовательность/u);
});

test('history uses exclusive pagination and prevents duplicate clicks while pending', async () => {
  const h = harness();
  const first = h.controller.activate();
  await h.controller.load();
  assert.equal(h.requests.length, 1);
  h.reply(0, page([record(8), record(5)], 5));
  await first;
  const next = h.controller.load({ more: true });
  assert.equal(h.requests[1].beforeId, 5);
  h.reply(1, page([record(3)]));
  await next;
  assert.deepEqual(h.views.at(-1).items.map((item) => item.attemptId), [8, 5, 3]);
  assert.equal(h.views.at(-1).nextBeforeId, null);
  await h.controller.load({ more: true });
  assert.equal(h.requests.length, 2);
});

test('owner reset and same-owner generation changes cannot restore previous private rows', async () => {
  const h = harness();
  const first = h.controller.activate();
  h.controller.reset({ owner: 'learner-a', ownerGeneration: 1 });
  h.setOwner({ owner: 'learner-a', ownerGeneration: 2 });
  const second = h.controller.activate();
  h.reply(0, page([record(8)]));
  await first;
  assert.deepEqual(h.views.at(-1).items, []);
  h.reply(1, page([record(9)]));
  await second;
  assert.deepEqual(h.views.at(-1).items.map((item) => item.attemptId), [9]);
  assert.equal(h.controller.reset({ owner: 'learner-a', ownerGeneration: 1 }), false);
  assert.equal(h.views.at(-1).items[0].attemptId, 9);
});

test('mismatched owner response is invalidated and leaving the panel cancels late commits', async () => {
  const h = harness();
  const first = h.controller.activate();
  h.requests[0].resolve({ ...page([record(8)]), owner: 'learner-b' });
  await first;
  assert.equal(h.invalidated.length, 1);
  assert.deepEqual(h.views.at(-1).items, []);
  const second = h.controller.activate();
  h.controller.deactivate();
  h.reply(1, page([record(9)]));
  await second;
  assert.deepEqual(h.views.at(-1).items, []);
});

test('offline and server failures are distinct and a retry refreshes the list', async () => {
  const h = harness();
  const first = h.controller.activate();
  h.requests[0].reject({ status: 0 });
  await first;
  assert.equal(h.views.at(-1).status, 'offline');
  const second = h.controller.load();
  h.requests[1].reject({ status: 503, message: 'Временно недоступно' });
  await second;
  assert.equal(h.views.at(-1).status, 'error');
  const third = h.controller.load();
  h.reply(2, page([]));
  await third;
  assert.equal(h.views.at(-1).status, 'empty');
});

test('draft rows use exact bank positions and never wrap an unknown draft into a different task', () => {
  const rows = writingDraftRows({ drafts: { d37_0: 'answer', d37_1: 'generated answer',
    d37_200: 'unknown answer', d38_0: '', d37_01: 'ambiguous key' },
  writeAi: { t37: [{ id: 'generated-stable' }] } }, { 37: [{ id: 'bank-stable' }], 38: [] });
  assert.deepEqual(rows.map((row) => row.taskId), ['bank-stable', 'generated-stable']);
  assert.doesNotMatch(JSON.stringify(rows), /unknown answer|generated answer|ambiguous key/u);
});

test('multiple saved letters are distinguishable by their real assignment recipient', () => {
  const rows = writingDraftRows({ drafts: { d37_0: 'first', d37_1: 'second' } }, {
    37: [{ id: 'emily', from: 'Emily' }, { id: 'ben', from: 'Ben' }], 38: [],
  });
  assert.deepEqual(rows.map(row => [row.title, row.taskId]), [['Письмо для Emily', 'emily'], ['Письмо для Ben', 'ben']]);
});
