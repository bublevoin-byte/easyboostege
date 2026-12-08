import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await fs.readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const start = source.indexOf('function observeAndroidAuthority(){');
const end = source.indexOf('/* legacy block 4 */', start);
assert.ok(start >= 0 && end > start);
const observer = source.slice(start, end);

async function runObserver(initial, owner) {
  let emit;
  const events = [];
  let unblock;
  const cleanup = new Promise(resolve => { unblock = resolve; });
  const context = {
    androidRuntime: {
      subscribe: listener => { emit = listener; },
      getState: () => initial,
    },
    firstLaunch: { setAndroidAuthStatus: (...args) => events.push(['status', ...args]) },
    hideLearningShell: () => events.push(['hide']),
    currentUser: owner,
    ADOPTED_OWNER_GENERATION: owner ? 7 : null,
    AUTH_SESSION_GENERATION: 2,
    LEARNING_ACCESS_STATES: { NO_SESSION: 'no-session' },
    clearNoSessionAuthority: guard => {
      events.push(['retire', guard.owner, guard.ownerGeneration, guard.sessionGeneration, guard.deferPresentation]);
      context.currentUser = null;
      context.AUTH_SESSION_GENERATION++;
      return cleanup;
    },
    applyLearningAccess: result => events.push(['view', result.state]),
    runAuthTransition: action => Promise.resolve().then(action),
  };
  vm.runInNewContext(observer + '\nobserveAndroidAuthority()', context);
  await new Promise(resolve => setImmediate(resolve));
  return { emit, events, unblock };
}

for (const status of ['expired', 'failed']) {
  test(`lost issued session (${status}) closes owner scope before asynchronous cleanup`, async () => {
    const { emit, events, unblock } = await runObserver({ status: 'signed-in', revision: 3, sessionLost: false }, 'test-owner');
    emit({ status, revision: 4, sessionLost: true });
    assert.deepEqual(events, [
      ['status', 'signed-in', false],
      ['status', status, true], ['hide'], ['retire', 'test-owner', 7, 2, true], ['view', 'no-session'],
    ]);
    emit({ status: 'signed-in', revision: 3, sessionLost: false });
    assert.equal(events.length, 5, 'older authority is ignored');
    unblock();
  });
}

test('terminal pending outcomes never retire a learner authority', async () => {
  const { emit, events, unblock } = await runObserver({ status: 'pending', revision: 3, sessionLost: false }, null);
  emit({ status: 'expired', revision: 4, sessionLost: false });
  emit({ status: 'failed', revision: 5, sessionLost: false });
  emit({ status: 'cancelled', revision: 6, sessionLost: false });
  assert.deepEqual(events, [
    ['status', 'pending', false], ['status', 'expired', false], ['status', 'failed', false], ['status', 'cancelled', false],
  ]);
  unblock();
});
