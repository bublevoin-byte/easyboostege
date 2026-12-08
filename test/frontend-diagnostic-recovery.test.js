import assert from 'node:assert/strict';
import test from 'node:test';
import { boundedDiagnosticRequest, clearDiagnosticPending, diagnosticPendingDisposition, readDiagnosticPending, saveDiagnosticPending } from '../public/diagnostic-recovery.js';

function storage() {
  const data = new Map();
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) };
}
const operation = { kind: 'answer', diagnosticId: 'run-a', key: 'same-key',
  path: '/api/v1/adaptive-learning/diagnostics/run-a/answers', body: { itemId: 'item-a', choiceId: 'choice-b' } };

test('an unknown answer survives reload with its exact body and key, isolated by learner', () => {
  const device = storage();
  saveDiagnosticPending(device, 'alice', operation);
  assert.equal(readDiagnosticPending(device, 'bob'), null);
  const reloaded = readDiagnosticPending(device, 'alice');
  assert.deepEqual(reloaded.body, { itemId: 'item-a', choiceId: 'choice-b' });
  assert.equal(reloaded.key, 'same-key');
  assert.equal(diagnosticPendingDisposition(reloaded, { diagnostic: { id: 'run-a', status: 'in_progress' }, item: { id: 'item-a' } }), 'retry');
  clearDiagnosticPending(device, 'bob', 'same-key');
  assert.ok(readDiagnosticPending(device, 'alice'));
});

test('server advancement resolves a lost answer response without submitting to the next question', () => {
  assert.equal(diagnosticPendingDisposition(operation, { diagnostic: { id: 'run-a', status: 'in_progress' }, item: { id: 'item-b' } }), 'settled');
  assert.equal(diagnosticPendingDisposition(operation, { diagnostic: { id: 'run-a', status: 'ready' }, item: null }), 'settled');
  assert.equal(diagnosticPendingDisposition(operation, { diagnostic: { id: 'run-a', status: 'expired' } }), 'settled');
  assert.equal(diagnosticPendingDisposition(operation, { diagnostic: { id: 'another-run', status: 'in_progress' }, item: { id: 'item-a' } }), 'settled');
});

test('a lost start response reuses its key until a different authoritative run is visible', () => {
  const pending = { ...operation, kind: 'start', diagnosticId: 'expired-run' };
  assert.equal(diagnosticPendingDisposition(pending, { diagnostic: null }), 'retry');
  assert.equal(diagnosticPendingDisposition(pending, { diagnostic: { id: 'expired-run', status: 'expired' } }), 'retry');
  assert.equal(diagnosticPendingDisposition(pending, { diagnostic: { id: 'new-run', status: 'in_progress' } }), 'settled');
});

test('unknown completion is reconciled before another completion is submitted', () => {
  const pending = { ...operation, kind: 'complete' };
  assert.equal(diagnosticPendingDisposition(pending, { diagnostic: { id: 'run-a', status: 'ready' } }), 'retry');
  assert.equal(diagnosticPendingDisposition(pending, { diagnostic: { id: 'run-a', status: 'completed' } }), 'settled');
});

test('durability failure prevents preparation and stale callbacks cannot clear a newer pending key', () => {
  assert.throws(() => saveDiagnosticPending({ setItem() { throw new Error('quota'); } }, 'alice', operation), /quota/u);
  const device = storage();
  saveDiagnosticPending(device, 'alice', { ...operation, key: 'new-key' });
  clearDiagnosticPending(device, 'alice', 'old-key');
  assert.equal(readDiagnosticPending(device, 'alice').key, 'new-key');
});

test('a hung transport is aborted and releases the caller with an unknown outcome even if fetch ignores abort', async () => {
  let signal;
  await assert.rejects(boundedDiagnosticRequest(value => { signal = value; return new Promise(() => {}); }, { timeoutMs: 10 }), { code: 'REQUEST_TIMEOUT' });
  assert.equal(signal.aborted, true);
});
