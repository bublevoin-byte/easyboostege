import assert from 'node:assert/strict';
import test from 'node:test';

import { createXaiSpeakingProvider } from '../speaking/xai-transcript-provider.js';
import { testPcmWavAudio } from './support/wav-audio.js';

const input = (overrides = {}) => ({
  audio: testPcmWavAudio(), mimeType: 'audio/wav', durationSeconds: 3,
  locale: 'en-GB', mode: 'unscripted', ...overrides,
});
const json = (body) => new Response(JSON.stringify(body), {
  headers: { 'Content-Type': 'application/json' },
});

test('xAI is independently available without Azure and preserves learner speech without invented acoustic scores', async () => {
  let started = false;
  const provider = createXaiSpeakingProvider({ apiKey: 'test-key', fetch: async (url, options) => {
    assert.equal(started, true, 'durable billing start precedes any external request');
    assert.equal(url, 'https://api.x.ai/v1/stt');
    assert.deepEqual([...options.body.keys()], ['model', 'language', 'format', 'filler_words', 'file']);
    assert.equal(options.body.get('model'), 'grok-voice-transcribe-2.0');
    assert.equal(options.body.get('format'), 'false');
    assert.equal(options.body.get('filler_words'), 'true');
    assert.equal(options.redirect, 'error');
    return json({ text: '  I, um, enjoy this hobby. ', duration: 3, language: 'en', words: [] });
  } });
  assert.deepEqual(await provider.status(), {
    available: true, provider: 'xai-stt', evidenceType: 'transcript_only', mode: 'xai_transcript', reason: null,
  });
  const result = await provider.assess(input(), { onProcessingStarted() { started = true; } });
  assert.equal(result.status, 'success');
  assert.equal(result.evidenceType, 'transcript_only');
  assert.equal(result.transcript, 'I, um, enjoy this hobby.');
  assert.equal(result.isFinal, true);
  assert.equal(result.processedDurationSeconds, 3);
  for (const field of ['signal', 'confidence', 'accuracyScore', 'overallScore', 'fluencyScore', 'words']) {
    assert.equal(Object.hasOwn(result, field), false, field);
  }
});

test('empty recognition is an explicit no-speech result without a fabricated score', async () => {
  const provider = createXaiSpeakingProvider({ apiKey: 'test-key', fetch: async () => json({ text: ' ', duration: 3 }) });
  const result = await provider.assess(input());
  assert.equal(result.status, 'no_speech');
  assert.equal(result.available, false);
  assert.equal(result.reason, 'speech_not_recognized');
  assert.equal(result.transcript, '');
});

test('missing credentials and invalid audio fail before paid dispatch', async () => {
  let calls = 0;
  const fetch = async () => { calls++; throw new Error('must not call'); };
  const unavailable = createXaiSpeakingProvider({ fetch });
  assert.equal((await unavailable.status()).available, false);
  await assert.rejects(unavailable.assess(input()), { code: 'SPEAKING_PRONUNCIATION_UNAVAILABLE' });
  const configured = createXaiSpeakingProvider({ apiKey: 'test-key', fetch });
  for (const bad of [{ audio: Buffer.from('not-wav') }, { durationSeconds: 181 }, { locale: 'ru-RU' }, { mode: 'other' }]) {
    await assert.rejects(configured.assess(input(bad)));
  }
  assert.equal(calls, 0);
});

test('provider response is bounded and contract failures do not leak bodies or credentials', async () => {
  for (const response of [
    json({ text: 'answer', duration: 3, confidence: 0.9 }),
    json({ text: 'answer', duration: '3' }),
    json({ text: 'answer', duration: 4.1 }),
    json({ text: 'answer', duration: 0 }),
    json({ text: 'x'.repeat(10_001), duration: 3 }),
    new Response('private provider message test-key', { status: 403 }),
    new Response('private body', { headers: { 'Content-Type': 'application/json', 'Content-Length': '65537' } }),
  ]) {
    const logs = [];
    const provider = createXaiSpeakingProvider({ apiKey: 'test-key', fetch: async () => response, logger: (entry) => logs.push(entry) });
    await assert.rejects(provider.assess(input()), (error) => {
      assert.equal(error.processingStarted, true);
      assert.equal(/private|test-key/u.test(error.message), false);
      return true;
    });
    assert.equal(/private|test-key/u.test(JSON.stringify(logs)), false);
  }
});

test('the timeout covers reading a stalled response body after HTTP headers arrive', async () => {
  let canceled = false;
  const provider = createXaiSpeakingProvider({
    apiKey: 'test-key', timeoutMs: 15,
    fetch: async () => new Response(new ReadableStream({ cancel() { canceled = true; } }), {
      headers: { 'Content-Type': 'application/json' },
    }),
  });
  await assert.rejects(provider.assess(input()), { code: 'SPEAKING_PRONUNCIATION_TIMEOUT', processingStarted: true });
  assert.equal(canceled, true);
});

test('a stalled durable start is bounded and never dispatches audio', async () => {
  let calls = 0;
  const provider = createXaiSpeakingProvider({ apiKey: 'test-key', timeoutMs: 15,
    fetch: async () => { calls++; return json({ text: 'answer', duration: 3 }); },
  });
  await assert.rejects(provider.assess(input(), { onProcessingStarted: () => new Promise(() => {}) }), {
    code: 'SPEAKING_PRONUNCIATION_TIMEOUT', processingStarted: true,
  });
  assert.equal(calls, 0);
});
