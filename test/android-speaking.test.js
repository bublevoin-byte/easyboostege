import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { encodePcm16Mono16kWav } from '../public/speaking-pronunciation-audio.js';

const [runtime, manifest] = await Promise.all([
  fs.readFile(new URL('../public/android-runtime.js', import.meta.url), 'utf8'),
  fs.readFile(new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8'),
]);
const base = '/api/v1/speaking/task-2/sessions/8493c99e-32ba-43e5-86fe-bfa6663a7466';
const path = base + '/pronunciation-assessment';
const fullPath = '/api/v1/speaking/full-sessions/8493c99e-32ba-43e5-86fe-bfa6663a7466/pronunciation-assessment';
const ttsPath = '/api/v1/tts?text=How%20do%20you%20study%3F&voice=en-GB-SoniaNeural';
const wavHeaders = {
  'Content-Type': 'audio/wav',
  'X-Speech-Locale': 'en-GB',
  'X-Audio-Duration-Seconds': '1',
  'Idempotency-Key': 'e760fec7-ef26-4679-99bf-52cae8c1d367',
  'X-Speaking-Item': '2',
  'X-EasyBoost-Expected-Owner': 'fixture-learner',
};
function setup(reply = { status: 201, body: '{"accepted":true}' }) {
  const calls = [];
  const ctx = vm.createContext({
    Blob, Headers, Response, URL, btoa, atob, Uint8Array,
    location: { origin: 'https://localhost' },
    Capacitor: {
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      Plugins: { AisyStartup: { request: async (request) => { calls.push(request); return reply; } } },
    },
  });
  vm.runInContext(runtime.replace(/^export /gmu, ''), ctx);
  return { fetch: ctx.EasyBoostAndroidRuntime.fetch, calls };
}

test('Android declares both permissions needed for a user-requested WebView audio stream', () => {
  assert.match(manifest, /<uses-permission android:name="android\.permission\.RECORD_AUDIO"\s*\/>/u);
  assert.match(manifest, /<uses-permission android:name="android\.permission\.MODIFY_AUDIO_SETTINGS"\s*\/>/u);
});

test('native Speaking keeps regular JSON and encodes a WAV only for approved uploads', async () => {
  const { fetch, calls } = setup();
  const data = Buffer.from(encodePcm16Mono16kWav(new Float32Array(16_000).fill(.25)));
  const wav = new Blob([data], { type: 'audio/wav' });
  assert.equal((await fetch(base, { method: 'GET' })).status, 201);
  assert.deepEqual(await (await fetch(path, { method: 'POST', headers: wavHeaders, body: wav })).json(), { accepted: true });
  assert.equal(calls[0].path, base);
  assert.equal(calls[1].method, 'POST');
  assert.equal(calls[1].path, path);
  assert.equal(calls[1].headers['x-speaking-item'], '2');
  assert.equal(calls[1].body, undefined);
  assert.deepEqual(Buffer.from(calls[1].audioBase64, 'base64'), data);
  const denied = [
    ['/api/v1/progress', { method: 'POST', headers: wavHeaders, body: wav }],
    [path + '?unknown=1', { method: 'POST', headers: wavHeaders, body: wav }],
    [path, { method: 'GET', headers: wavHeaders, body: wav }],
    [path, { method: 'POST', headers: { 'Content-Type': 'audio/mpeg' }, body: wav }],
    [path, { method: 'POST', headers: wavHeaders, body: new Blob(['RIFF'], { type: 'audio/wav' }) }],
    [path, { method: 'POST', headers: wavHeaders, body: new Blob([new Uint8Array(640_045)]) }],
    [path, { method: 'POST', headers: wavHeaders, body: 'not audio' }],
  ];
  for (const [url, options] of denied) await assert.rejects(fetch(url, options), /Unsupported Android API/u);
  assert.equal(calls.length, 2);
});

test('native Speaking keeps full-section uploads scoped to the supplied task budget', async () => {
  const { fetch, calls } = setup();
  const wav = new Blob([encodePcm16Mono16kWav(new Float32Array(16_000 * 21))], { type: 'audio/wav' });
  const request = (task) => fetch(fullPath, { method: 'POST', headers: { ...wavHeaders, 'X-Speaking-Task': task }, body: wav });
  await assert.rejects(request('2'), /Unsupported Android API/u);
  await assert.rejects(request('5'), /Unsupported Android API/u);
  assert.equal((await request('3')).status, 201);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].headers['x-speaking-task'], '3');
});

test('native Speaking does not queue a WAV after its request is cancelled', async () => {
  const { fetch, calls } = setup();
  const token = new AbortController();
  const wav = new Blob([encodePcm16Mono16kWav(new Float32Array(16_000))], { type: 'audio/wav' });
  token.abort();
  await assert.rejects(fetch(path, { method: 'POST', body: wav, headers: wavHeaders, signal: token.signal }), {
    name: 'AbortError',
  });
  assert.equal(calls.length, 0);
});

test('native Speaking recovers playable TTS bytes only on the exact requested TTS path', async () => {
  const audio = Uint8Array.from([255, 254, 31, 212, 7]);
  const { fetch } = setup({
    status: 200, body: '', audioBase64: Buffer.from(audio).toString('base64'),
    headers: { 'content-type': 'audio/mpeg', 'x-easyboost-response-owner': 'fixture-learner' },
  });
  const result = await fetch(ttsPath);
  assert.equal(result.headers.get('x-easyboost-response-owner'), 'fixture-learner');
  assert.deepEqual(new Uint8Array(await result.arrayBuffer()), audio);
  await assert.rejects(fetch('/api/v1/me'), /Unexpected Android API response/u);
});
