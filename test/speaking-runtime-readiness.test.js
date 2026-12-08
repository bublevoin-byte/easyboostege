import assert from 'node:assert/strict';
import test from 'node:test';
import { createAzurePronunciationProvider } from '../speaking/pronunciation-provider.js';

test('the packaged Speech SDK loads at the real adapter seam without an audio request', async () => {
  const provider = createAzurePronunciationProvider({
    subscriptionKey: 'offline-module-load-only-not-an-azure-key',
    region: 'uksouth',
  });
  assert.deepEqual(await provider.status(), { available: true, provider: 'azure-speech', reason: null });
  const imported = await import('microsoft-cognitiveservices-speech-sdk');
  const sdk = imported.default || imported;
  assert.equal(typeof sdk.SpeechConfig.fromSubscription, 'function');
  assert.equal(typeof sdk.AudioConfig.fromWavFileInput, 'function');
  assert.equal(typeof sdk.SpeechRecognizer, 'function');
  assert.equal(typeof sdk.PronunciationAssessmentConfig, 'function');
  assert.equal(typeof sdk.PronunciationAssessmentConfig.prototype.applyTo, 'function');
});

test('installing the SDK does not silently enable a resource without credentials', async () => {
  const provider = createAzurePronunciationProvider();
  assert.deepEqual(await provider.status(), { available: false, provider: 'azure-speech', reason: 'provider_not_configured' });
});
