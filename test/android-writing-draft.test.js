import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const [ownerSource, syncSource, storeSource] = await Promise.all(
  ['owner-incarnation.js', 'sync.js', 'store.js']
    .map(name => fs.readFile(new URL('../public/' + name, import.meta.url), 'utf8')),
);
const owner = 'test-learner';
const otherOwner = 'test-other';
const queueKey = 'easyboost_pending_modules_v3';
const draft = { d38_0: 'Offline text' };
const revisions = {
  version: 'writing-revisions-v1',
  items: [{ draftKey: 'd38_0', taskId: 'builtin:writing_38:teen-sport', attemptId: 23 }],
};

function client(storage = new Map(), { android = true, online = true } = {}) {
  const calls = [];
  const context = vm.createContext({
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key),
    },
    navigator: { onLine: online, locks: { request: async (_name, _options, run) => run({}) } },
    queueMicrotask,
    addEventListener() {},
    EasyBoostApi: { post: async (route, body) => calls.push(JSON.parse(JSON.stringify({ route, body }))) },
    ...(android ? { EasyBoostAndroidRuntime: {} } : {}),
  });
  context.window = context;
  for (const source of [ownerSource, syncSource, storeSource]) vm.runInContext(source, context);
  return { calls, store: context.EasyBoostStore, sync: context.EasyBoostSync };
}

test('Android restores offline edits after a restart from the owner snapshot and never hydrates web drafts', () => {
  const storage = new Map();
  const before = client(storage, { online: false });
  before.sync.setOwner(owner);
  assert.equal(before.store.saveLocal(owner, { drafts: draft, writingRevisions: revisions }, 0), true);
  const reopened = client(storage);
  reopened.sync.setOwner(owner);
  const server = { drafts: { d38_0: 'Web text', d37_1: 'Another device' }, learned: 5 };
  const pending = { drafts: { d38_0: 'Old progress queue' }, writingRevisions: null };
  const restored = reopened.store.restore(owner, server, pending, 0);
  assert.deepEqual({ ...restored.drafts }, draft);
  assert.deepEqual(JSON.parse(JSON.stringify(restored.writingRevisions)), revisions);
  assert.equal(restored.learned, 5);
  reopened.sync.setOwner(otherOwner);
  const clean = reopened.store.restore(otherOwner, { drafts: draft, writingRevisions: revisions }, {}, 0);
  assert.equal(clean.drafts, undefined);
  assert.equal(clean.writingRevisions, undefined);
});

test('Android progress sends only other modules from a legacy queue and current snapshot', async () => {
  const storage = new Map([[queueKey, JSON.stringify({
    version: 3, owners: { [owner]: { ownerGeneration: 0, modules: { drafts: draft, writingRevisions: revisions, learned: 3 } } },
  })]]);
  const { calls, sync } = client(storage);
  sync.setOwner(owner);
  assert.equal(await sync.flush(), true);
  assert.deepEqual(calls[0], {
    route: '/api/v1/progress/modules', body: { owner, modules: { learned: 3 } },
  });
  assert.equal(await sync.saveProgress({ drafts: { d38_1: 'New text' }, writingRevisions: revisions, learned: 4 }), true);
  assert.deepEqual(calls[1].body.modules, { learned: 4 });
  assert.equal(sync.pendingModules().drafts, undefined);
  assert.equal(sync.pendingModules().writingRevisions, undefined);
  assert.equal(await sync.saveProgress({ drafts: { d38_1: 'Newer text' }, learned: 4 }), true);
  assert.equal(calls.length, 2);
});

test('browser progress still hydrates and synchronizes its drafts', async () => {
  const { calls, store, sync } = client(undefined, { android: false });
  sync.setOwner(owner);
  const server = { drafts: draft, learned: 3 };
  assert.deepEqual(store.restore(owner, server, {}, 0).drafts, draft);
  assert.equal(await sync.saveProgress(server), true);
  assert.deepEqual(calls[0].body.modules.drafts, draft);
  assert.equal(calls[0].body.modules.learned, 3);
});
