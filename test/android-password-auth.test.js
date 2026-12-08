import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const runtime = await readFile(new URL('../public/android-runtime.js', import.meta.url), 'utf8');

function nativeRuntime(bridge, origin = 'https://localhost') {
  const context = vm.createContext({ location: { origin }, Capacitor: {
    isNativePlatform: () => true,
    getPlatform: () => 'android',
    Plugins: { AisyStartup: bridge },
  } });
  vm.runInContext(runtime.replace(/^export /gmu, ''), context);
  return context.EasyBoostAndroidRuntime;
}

test('Android password login and registration delegate to the native settlement without exposing a credential', async () => {
  const password = randomBytes(18).toString('base64url');
  const modes = [];
  const auth = nativeRuntime({ passwordAuth: async (input) => {
    assert.equal(input.login, 'android_learner');
    assert.ok(input.password === password);
    modes.push(input.mode);
    return { status: 'signed-in', revision: 1, sessionLost: false, credential: 'private' };
  } });
  for (const mode of ['login', 'register']) {
    const state = await auth.passwordAuth(mode, 'android_learner', password);
    assert.equal(state.status, 'signed-in');
    assert.equal(state.revision, 1);
    assert.equal(state.sessionLost, false);
    assert.equal('credential' in state, false);
  }
  assert.deepEqual(modes, ['login', 'register']);
});

test('Android password login preserves the stable native rejection without a web fallback', async () => {
  const password = randomBytes(18).toString('base64url');
  const error = Object.assign(new Error('Sign-in rejected'), { code: 'AISY_INVALID_CREDENTIALS' });
  const auth = nativeRuntime({ passwordAuth: async () => { throw error; } });
  await assert.rejects(auth.passwordAuth('login', 'android_learner', password), { code: error.code });
  const untrusted = nativeRuntime({ passwordAuth: async () => assert.fail('Bridge call from another origin') }, 'https://elsewhere.invalid');
  await assert.rejects(untrusted.passwordAuth('login', 'android_learner', password), /Unexpected Android WebView origin/u);
});

test('Android account export forwards the current owner and resolves only the native save result', async () => {
  const owners = [];
  const responses = [{ saved: false }, { saved: true, account: 'private' }];
  const runtime = nativeRuntime({ exportAccount: async ({ owner }) => {
    owners.push(owner);
    return responses.shift();
  } });
  assert.equal(await runtime.exportAccount('owner-a'), false);
  assert.equal(await runtime.exportAccount('owner-b'), true);
  assert.deepEqual(owners, ['owner-a', 'owner-b']);
  await assert.rejects(runtime.exportAccount('owner-b'), /Unexpected Android export result/u);
});
