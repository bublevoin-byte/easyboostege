import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const [runtime, plugin] = await Promise.all([
  fs.readFile(new URL('../public/android-runtime.js', import.meta.url), 'utf8'),
  fs.readFile(new URL('../android/app/src/main/java/space/aisy/app/AisyStartupPlugin.java', import.meta.url), 'utf8'),
]);

test('Android sends adaptive JSON to the native bridge with its owner and idempotency key', async () => {
  const calls = [];
  const ctx = vm.createContext({
    Blob, Headers, Response, URL,
    location: { origin: 'https://localhost' },
    Capacitor: {
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      Plugins: { AisyStartup: { request: async (request) => {
        calls.push(request);
        return { status: 201, body: '{}', headers: { 'x-easyboost-response-owner': 'fixture-learner' } };
      } } },
    },
  });
  vm.runInContext(runtime.replace(/^export /gmu, ''), ctx);
  const path = '/api/v1/adaptive-learning/diagnostics/start';
  const options = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-EasyBoost-Expected-Owner': 'fixture-learner',
      'Idempotency-Key': 'fixture-diagnostic-start',
    },
    body: '{"depth":"short"}',
  };
  const reply = await ctx.EasyBoostAndroidRuntime.fetch(path, options);
  assert.equal(reply.status, 201);
  assert.equal(reply.headers.get('x-easyboost-response-owner'), 'fixture-learner');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, options.method);
  assert.equal(calls[0].path, path);
  assert.equal(calls[0].body, options.body);
  assert.equal(calls[0].headers['x-easyboost-expected-owner'], 'fixture-learner');
  assert.equal(calls[0].headers['idempotency-key'], 'fixture-diagnostic-start');
});

test('native adaptive routes use the exact policy and require the expected owner before dispatch', () => {
  assert.match(plugin, /if \(question < 0 && AisyAdaptiveTransport\.allows\(route, method\)\) return url;/u);
  const pageRequest = plugin.slice(plugin.indexOf('private void requestOnPage('), plugin.indexOf('private static byte[] speakingWavBody('));
  assert.match(pageRequest, /boolean adaptiveWorkflow = AisyAdaptiveTransport\.allows\(route, safeMethod\);/u);
  const ownerMatch = pageRequest.indexOf('!session.owner.equals(expected)');
  const requiredOwner = pageRequest.indexOf('|| adaptiveWorkflow) && expected == null');
  const dispatch = pageRequest.indexOf('enqueue(request.build()');
  assert.ok(ownerMatch >= 0 && ownerMatch < requiredOwner && requiredOwner < dispatch);
});
