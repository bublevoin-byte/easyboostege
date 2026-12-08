import assert from 'node:assert/strict';
import test from 'node:test';
import * as tts from '../public/tts.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));
let nextWord = 0;
function setup(overrides = {}) {
  tts.lStop();
  const audios = [];
  const utterances = [];
  let requests = 0;
  let legacyCalls = 0;
  let systemCancels = 0;
  const system = { cancel() { systemCancels += 1; }, speak(utterance) { utterances.push(utterance); } };
  tts.configureTts({
    apiGetBlob() { requests += 1; return Promise.resolve(new Blob(['audio'])); },
    createAudio(url) {
      const audio = { url, pauses: 0, pause() { this.pauses += 1; }, play() { return Promise.resolve(); } };
      audios.push(audio);
      return audio;
    },
    serverAvailable: () => true,
    wSpeakFallback() { legacyCalls += 1; return false; },
    lStopFallback() {}, lPlayBtn() {},
    getSpeechSynthesis: () => null,
    createSpeechUtterance: (text) => ({ text }),
    wordSpeechStartTimeoutMs: 1000,
    wordSpeechStallTimeoutMs: 1000,
    wordSpeechCompletionTimeoutMs: 1000,
    ttsFetchTimeoutMs: 1000,
    ...overrides,
  });
  return { audios, utterances, system, word: () => `speech-case-${++nextWord}`,
    requests: () => requests, legacyCalls: () => legacyCalls, systemCancels: () => systemCancels };
}
test.afterEach(() => tts.lStop());

test('word speech exposes immediate loading, real playing, idle and completion', async () => {
  const harness = setup();
  const states = [];
  const unsubscribe = tts.subscribeWordSpeech((state) => states.push(state));
  const word = harness.word();
  const playback = tts.wSpeak(`to ${word}`);
  assert.equal(tts.getWordSpeechState().status, 'loading');
  assert.equal(tts.getWordSpeechState().word, word);
  await tick();
  assert.equal(tts.getWordSpeechState().status, 'loading', 'play promise alone must not pretend audio started');
  harness.audios[0].onplaying();
  assert.equal(tts.getWordSpeechState().status, 'playing');
  harness.audios[0].onended();
  assert.equal(await playback, true);
  assert.equal(tts.getWordSpeechState().status, 'idle');
  assert.deepEqual(states.map((state) => state.status), ['idle', 'loading', 'playing', 'idle']);
  assert.ok(Object.isFrozen(states[1]));
  unsubscribe();
});

test('double cold tap shares one request and one promise without restarting playing audio', async () => {
  let release;
  let requests = 0;
  const harness = setup({ apiGetBlob() { requests += 1; return new Promise((resolve) => { release = resolve; }); } });
  const word = harness.word();
  const first = tts.wSpeak(word);
  assert.equal(tts.wSpeak(word), first);
  assert.equal(requests, 1);
  release(new Blob(['audio']));
  await tick();
  harness.audios[0].onplaying();
  assert.equal(tts.wSpeak(word), first);
  assert.equal(harness.audios.length, 1);
  harness.audios[0].onended();
  assert.equal(await first, true);
});

test('warm replay uses cached audio and cancellation during fetch retains pending deduplication', async () => {
  let release;
  let requests = 0;
  const harness = setup({ apiGetBlob() { requests += 1; return new Promise((resolve) => { release = resolve; }); } });
  const word = harness.word();
  const cancelled = tts.wSpeak(word);
  tts.stopWordSpeech();
  assert.equal(await cancelled, false);
  const replay = tts.wSpeak(word);
  assert.equal(requests, 1);
  release(new Blob(['audio']));
  await tick();
  assert.equal(harness.audios.length, 1);
  harness.audios[0].onplaying();
  harness.audios[0].onended();
  assert.equal(await replay, true);
  const warmReplay = tts.wSpeak(word);
  assert.equal(tts.getWordSpeechState().status, 'loading');
  await tick();
  assert.equal(requests, 1);
  harness.audios[1].onplaying();
  harness.audios[1].onended();
  assert.equal(await warmReplay, true);
});

test('new word or explicit leave settles old request and discards delayed audio', async () => {
  const releases = [];
  const harness = setup({ apiGetBlob: () => new Promise((resolve) => releases.push(resolve)) });
  const first = tts.wSpeak(harness.word());
  const second = tts.wSpeak(harness.word());
  assert.equal(await first, false);
  releases[0](new Blob(['old']));
  await tick();
  assert.equal(harness.audios.length, 0);
  tts.stopWordSpeech();
  assert.equal(await second, false);
  releases[1](new Blob(['new']));
  await tick();
  assert.equal(harness.audios.length, 0);
  assert.equal(tts.getWordSpeechState().status, 'idle');
});

test('new word stops currently playing audio and ignores stale media callbacks', async () => {
  const harness = setup();
  const first = tts.wSpeak(harness.word());
  await tick();
  const old = harness.audios[0];
  old.onplaying();
  const lateEnd = old.onended;
  const second = tts.wSpeak(harness.word());
  assert.equal(await first, false);
  assert.equal(old.pauses, 1);
  lateEnd();
  assert.equal(tts.getWordSpeechState().status, 'loading');
  tts.stopWordSpeech();
  assert.equal(await second, false);
});

test('media play rejection uses observable system fallback without fake playing', async () => {
  const harness = setup({ createAudio: () => ({ pause() {}, play: () => Promise.reject(new Error('NotAllowedError')) }) });
  tts.configureTts({ getSpeechSynthesis: () => harness.system });
  const playback = tts.wSpeak(harness.word());
  await tick();
  assert.equal(harness.utterances.length, 1);
  assert.equal(tts.getWordSpeechState().status, 'loading');
  harness.utterances[0].onstart();
  assert.equal(tts.getWordSpeechState().source, 'system');
  assert.equal(tts.getWordSpeechState().status, 'playing');
  harness.utterances[0].onend();
  assert.equal(await playback, true);
});

test('network rejection and unavailable speech report error and allow explicit retry', async () => {
  let requests = 0;
  const harness = setup({ apiGetBlob() { requests += 1; return Promise.reject(new Error('offline')); } });
  const word = harness.word();
  assert.equal(await tts.wSpeak(word), false);
  assert.equal(tts.getWordSpeechState().status, 'error');
  assert.equal(harness.legacyCalls(), 1);
  assert.equal(await tts.wSpeak(word), false);
  assert.equal(requests, 2, 'failed pending requests are evicted');
  assert.equal(harness.legacyCalls(), 2);
});

test('decode error cancels failed media and system speech failure is terminal', async () => {
  const harness = setup();
  tts.configureTts({ getSpeechSynthesis: () => harness.system });
  const playback = tts.wSpeak(harness.word());
  await tick();
  harness.audios[0].onerror();
  assert.equal(harness.audios[0].pauses, 1);
  harness.utterances[0].onerror({ error: 'not-allowed' });
  assert.equal(await playback, false);
  assert.equal(tts.getWordSpeechState().status, 'error');
});

test('word cancellation stops system speech and cannot overwrite later word state', async () => {
  const harness = setup({ serverAvailable: () => false });
  tts.configureTts({ getSpeechSynthesis: () => harness.system });
  const playback = tts.wSpeak(harness.word());
  const lateStart = harness.utterances[0].onstart;
  tts.stopWordSpeech();
  lateStart();
  assert.equal(await playback, false);
  assert.ok(harness.systemCancels() > 0);
  assert.equal(tts.getWordSpeechState().status, 'idle');
});

test('route invalidation guards completion of fetch without requiring a UI render', async () => {
  let release;
  let current = true;
  const harness = setup({ apiGetBlob: () => new Promise((resolve) => { release = resolve; }) });
  const playback = tts.wSpeak(harness.word(), { isCurrent: () => current });
  current = false;
  release(new Blob(['late audio']));
  assert.equal(await playback, false);
  assert.equal(harness.audios.length, 0);
  assert.equal(tts.getWordSpeechState().status, 'idle');
});

test('a hanging audio start ends in recoverable error instead of indefinite loading', async () => {
  const harness = setup({ wordSpeechStartTimeoutMs: 5 });
  const playback = tts.wSpeak(harness.word());
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(await playback, false);
  assert.equal(tts.getWordSpeechState().status, 'error');
});

test('word playback cancels listening and listening cancels word without overlay', async () => {
  const harness = setup();
  const listening = tts.lPlayRaw([{ s: 1, t: harness.word() }]);
  await tick();
  const word = tts.wSpeak(harness.word());
  assert.equal(await listening, false);
  assert.equal(harness.audios[0].pauses, 1);
  await tick();
  const nextListening = tts.lPlayRaw([{ s: 1, t: harness.word() }]);
  assert.equal(await word, false);
  assert.equal(harness.audios[1].pauses, 1);
  await tick();
  tts.stopWordSpeech();
  assert.equal(harness.audios[2].pauses, 0, 'word-only cancellation must leave listening alone');
  tts.lStop();
  assert.equal(await nextListening, false);
});

test('timed out word fetch is aborted and retry replaces it without a late cache overwrite', async () => {
  const requests = [];
  const harness = setup({
    wordSpeechStartTimeoutMs: 5,
    apiGetBlob(path, options) {
      let resolve;
      const promise = new Promise(done => { resolve = done; });
      requests.push({ path, options, resolve });
      return promise;
    },
  });
  const word = harness.word();
  const first = tts.wSpeak(word);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(await first, false);
  assert.equal(requests[0].options?.signal?.aborted, true, 'the UI deadline must also release its hung transport');
  const retry = tts.wSpeak(word);
  assert.equal(requests.length, 2, 'retry must not share the timed out request');
  requests[1].resolve(new Blob(['new audio']));
  await tick();
  const retryUrl = harness.audios[0].url;
  harness.audios[0].onplaying();
  harness.audios[0].onended();
  assert.equal(await retry, true);
  requests[0].resolve(new Blob(['late old audio']));
  await tick();
  const warm = tts.wSpeak(word);
  await tick();
  assert.equal(harness.audios[1].url, retryUrl);
  assert.equal(requests.length, 2);
  harness.audios[1].onended();
  assert.equal(await warm, true);
});

test('decode failure evicts the broken blob so an explicit retry fetches fresh audio', async () => {
  const harness = setup();
  const word = harness.word();
  const first = tts.wSpeak(word);
  await tick();
  const brokenUrl = harness.audios[0].url;
  harness.audios[0].onerror();
  assert.equal(await first, false);
  const retry = tts.wSpeak(word);
  await tick();
  assert.equal(harness.requests(), 2);
  assert.notEqual(harness.audios[1].url, brokenUrl);
  harness.audios[1].onplaying();
  harness.audios[1].onended();
  assert.equal(await retry, true);
});

test('decode rejection before the media error event also evicts the unsupported blob', async () => {
  let audioCount = 0;
  const audios = [];
  const harness = setup({ createAudio(url) {
    const unsupported = audioCount++ === 0;
    const media = { url, pause() {}, play: () => unsupported
      ? Promise.reject(Object.assign(new Error('Cannot decode'), { name: 'NotSupportedError' }))
      : Promise.resolve() };
    audios.push(media);
    return media;
  } });
  const word = harness.word();
  assert.equal(await tts.wSpeak(word), false);
  const retry = tts.wSpeak(word);
  await tick();
  assert.equal(harness.requests(), 2);
  assert.notEqual(audios[0].url, audios[1].url);
  audios[1].onplaying();
  audios[1].onended();
  assert.equal(await retry, true);
});

test('a media playing event without advancing playback cannot leave the word button stuck playing', async () => {
  const harness = setup({ wordSpeechStallTimeoutMs: 5 });
  const playback = tts.wSpeak(harness.word());
  await tick();
  harness.audios[0].currentTime = 0;
  harness.audios[0].onplaying();
  assert.equal(tts.getWordSpeechState().status, 'playing');
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(tts.getWordSpeechState().status, 'error');
  assert.equal(await playback, false);
});

test('advancing media time keeps playback alive until completion', async (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const harness = setup({ wordSpeechStallTimeoutMs: 30 });
  const playback = tts.wSpeak(harness.word());
  await tick();
  const media = harness.audios[0];
  media.currentTime = 0;
  media.onplaying();
  for (let index = 1; index <= 4; index += 1) {
    context.mock.timers.tick(15);
    media.currentTime = index / 10;
    media.ontimeupdate();
    assert.equal(tts.getWordSpeechState().status, 'playing');
  }
  media.onended();
  assert.equal(await playback, true);
});

test('cached retry calls media play directly in the click stack after an activation rejection', async () => {
  let inClick = false;
  let playCalls = 0;
  const audios = [];
  const harness = setup({ createAudio(url) {
    const media = { url, pause() {}, play() {
      playCalls += 1;
      return inClick ? Promise.resolve() : Promise.reject(Object.assign(new Error('Needs a gesture'), { name: 'NotAllowedError' }));
    } };
    audios.push(media);
    return media;
  } });
  const word = harness.word();
  inClick = true;
  const cold = tts.wSpeak(word);
  inClick = false;
  assert.equal(await cold, false);
  inClick = true;
  const retry = tts.wSpeak(word);
  assert.equal(playCalls, 2, 'cached play must happen before returning from the click handler');
  inClick = false;
  await tick();
  assert.equal(harness.requests(), 1, 'activation denial does not invalidate valid audio');
  audios[1].onplaying();
  audios[1].onended();
  assert.equal(await retry, true);
});

test('word fetch deadline invokes speech fallback and releases the shared pending request', async () => {
  const requests = [];
  const harness = setup({ ttsFetchTimeoutMs: 5,
    apiGetBlob(path, options) { requests.push(options); return new Promise(() => {}); },
  });
  tts.configureTts({ getSpeechSynthesis: () => harness.system });
  const word = harness.word();
  const playback = tts.wSpeak(word);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(requests[0].signal.aborted, true);
  assert.equal(harness.utterances.length, 1);
  assert.equal(tts.getWordSpeechState().status, 'loading');
  harness.utterances[0].onstart();
  harness.utterances[0].onend();
  assert.equal(await playback, true);
  const retry = tts.wSpeak(word);
  assert.equal(requests.length, 2);
  tts.stopWordSpeech();
  assert.equal(await retry, false);
});

test('system speech start without completion cannot leave a permanent playing state', async () => {
  const harness = setup({ serverAvailable: () => false, wordSpeechCompletionTimeoutMs: 5 });
  tts.configureTts({ getSpeechSynthesis: () => harness.system });
  const playback = tts.wSpeak(harness.word());
  harness.utterances[0].onstart();
  assert.equal(tts.getWordSpeechState().status, 'playing');
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(await playback, false);
  assert.equal(tts.getWordSpeechState().error, 'playback-timeout');
  assert.equal(tts.getWordSpeechState().status, 'error');
});
