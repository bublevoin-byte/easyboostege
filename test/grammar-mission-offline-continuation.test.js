import assert from 'node:assert/strict';
import test from 'node:test';
import { pilotGrammarMissionPack } from '../public/grammar-mission-packs/index.js';
import { grammarMissionOutboxKey } from '../public/grammar-mission-outbox.js';
import { createGrammarMissionSnapshot } from '../public/grammar-mission-runner.js';
import { offlineGrammarMissionContinuation } from '../public/grammar-mission-offline-continuation.js';

const username = 'alice';
const generation = 2;
const missionId = '10000000-0000-4000-8000-000000000013';
const pack = pilotGrammarMissionPack();
const form = pack.forms.find((row) => row.mode === 'guided');
const manifest = { schemaVersion: 1, missionId, objectiveRef: form.objectiveRef, topicId: 3,
  policyVersion: 'grammar-missions-v1', catalogVersion: pack.version, mode: 'guided',
  checkpointKind: null, stageAtIssue: 'learning', expectedObjectiveRevision: 0,
  issuedAt: 1, expiresAt: 9999999999999, eligibleAt: null,
  roleAssignments: structuredClone(form.roleAssignments), manifestDigest: 'a'.repeat(64),
  serverToken: 'B'.repeat(43) };
const snapshot = createGrammarMissionSnapshot(manifest);
snapshot.catalogSnapshot = { version: pack.version, objectives: [], forms: [],
  items: form.roleAssignments.map((row) => pack.items.find((item) =>
    item.itemId === row.itemRef.itemId && item.itemRevision === row.itemRef.itemRevision)) };
const authority = { ownerGeneration: generation, deleted: false };
const owner = { username, generation };
const key = grammarMissionOutboxKey(username, generation);
const record = { version: 1, owner: username, ownerGeneration: generation, revision: 1,
  active: { draft: snapshot, editorId: 'editor', assisted: false, fences: [] }, pending: [], quarantine: [] };
const resultDraft = { ...snapshot, phase: 'result', terminalReason: 'partial',
  completionId: '10000000-0000-4000-8000-000000000014' };
const queued = { ...record, active: null, revision: 2, pending: [{ sourceDraft: resultDraft,
  envelope: { missionId, completionId: resultDraft.completionId,
    manifestDigest: manifest.manifestDigest, serverToken: manifest.serverToken,
    terminalReason: 'partial', answers: [] } }] };
function continuation(candidate = record, bound = owner, state = authority) {
  const storage = { getItem(requested) { return requested === key ? JSON.stringify(candidate) : null; } };
  return offlineGrammarMissionContinuation(storage, bound, state);
}

test('previously adopted owner resumes only its exact pinned durable attempt', () => {
  assert.deepEqual(continuation(), { username, generation, missionId });
  assert.equal(continuation(record, { username: 'bob', generation }, authority), null);
  assert.equal(continuation(record, owner, { ownerGeneration: generation + 1, deleted: false }), null);
  assert.equal(continuation(record, owner, { ownerGeneration: generation, deleted: true }), null);
});

test('missing journal or pinned content never opens offline Grammar', () => {
  assert.equal(continuation({ ...record, active: null }), null);
  assert.equal(continuation({ ...record, active: { ...record.active,
    draft: { ...snapshot, catalogSnapshot: null } } }), null);
  assert.equal(continuation({ ...record, active: { ...record.active,
    draft: { ...snapshot, manifest: { ...manifest, serverToken: null } } } }), null);
  assert.equal(continuation({ ...record, active: { ...record.active,
    draft: { ...snapshot, answers: [null] } } }), null);
  assert.equal(continuation({ ...record, active: { ...record.active,
    draft: { ...snapshot, catalogSnapshot: { ...snapshot.catalogSnapshot, items: [] } } } }), null);
  assert.equal(continuation({ ...record, ownerGeneration: generation + 1 }), null);
});

test('queued local result remains scoped to its matching completion envelope', () => {
  assert.deepEqual(continuation(queued), { username, generation, missionId });
  for (const patch of [{ missionId: '10000000-0000-4000-8000-000000000099' },
    { completionId: '10000000-0000-4000-8000-000000000099' },
    { manifestDigest: 'b'.repeat(64) }, { serverToken: 'C'.repeat(43) },
    { terminalReason: 'completed' },
    { answers: [{ answerId: '10000000-0000-4000-8000-000000000099' }] }]) {
    assert.equal(continuation({ ...queued, pending: [{ ...queued.pending[0],
      envelope: { ...queued.pending[0].envelope, ...patch } }] }), null);
  }
});
