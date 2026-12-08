import assert from 'node:assert/strict';
import test from 'node:test';

import {
  convertRecordingToPcm16Wav,
  encodePcm16Mono16kWav,
} from '../public/speaking-pronunciation-audio.js';
import { parsePcm16Mono16kWav } from '../speaking/wav-audio.js';
import { validateAssessmentInput } from '../speaking/pronunciation-provider.js';

test('pronunciation encoder produces a valid mono PCM16 16 kHz WAV', () => {
  const samples = new Float32Array(16_000);
  samples[0] = -1;
  samples[1] = 1;
  const encoded = encodePcm16Mono16kWav(samples);
  const parsed = parsePcm16Mono16kWav(Buffer.from(encoded));

  assert.equal(parsed.sampleRate, 16_000);
  assert.equal(parsed.channels, 1);
  assert.equal(parsed.bitsPerSample, 16);
  assert.equal(parsed.durationSeconds, 1);
});

test('browser conversion downmixes stereo and resamples before upload', async () => {
  const left = new Float32Array(8_000).fill(0.5);
  const right = new Float32Array(8_000).fill(-0.25);
  let closed = false;
  class FakeAudioContext {
    async decodeAudioData() {
      return {
        numberOfChannels: 2,
        length: 8_000,
        sampleRate: 8_000,
        getChannelData(channel) { return channel === 0 ? left : right; },
      };
    }

    async close() { closed = true; }
  }

  const converted = await convertRecordingToPcm16Wav(new Blob(['encoded browser audio']), {
    AudioContext: FakeAudioContext,
    Blob,
  });
  const parsed = parsePcm16Mono16kWav(Buffer.from(await converted.blob.arrayBuffer()));

  assert.equal(converted.blob.type, 'audio/wav');
  assert.equal(converted.durationSeconds, 1);
  assert.equal(parsed.sampleRate, 16_000);
  assert.equal(parsed.durationSeconds, 1);
  assert.equal(closed, true);
});

test('a late MediaRecorder stop at the three-minute limit still reaches the real assessment validator', async () => {
  const samples = new Float32Array(16_000 * 180 + 800).fill(0.25);
  samples[16_000 * 180 - 1] = 0.5;
  const recording = new Blob(['unchanged local playback recording']);
  class LateStopAudioContext {
    async decodeAudioData() {
      return { numberOfChannels: 1, length: samples.length, sampleRate: 16_000,
        getChannelData() { return samples; } };
    }
    async close() {}
  }
  const converted = await convertRecordingToPcm16Wav(recording, { AudioContext: LateStopAudioContext, Blob });
  const audio = Buffer.from(await converted.blob.arrayBuffer());
  const validated = validateAssessmentInput({ audio, mimeType: 'audio/wav',
    durationSeconds: converted.durationSeconds, mode: 'unscripted', locale: 'en-GB' },
  { maxAudioBytes: 10 * 1024 * 1024, maxDurationSeconds: 180 });
  assert.equal(validated.durationSeconds, 180);
  assert.equal(audio.readInt16LE(audio.length - 2), 16383, 'retain speech through the allowed endpoint');
  assert.equal(await recording.text(), 'unchanged local playback recording');
});

test('a late stop in an individual 20-second answer stays below the task-specific upload limit', async () => {
  const samples = new Float32Array(16_000 * 20 + 800).fill(0.25);
  class LateStopAudioContext {
    async decodeAudioData() {
      return { numberOfChannels: 1, length: samples.length, sampleRate: 16_000,
        getChannelData() { return samples; } };
    }
    async close() {}
  }
  const wav = await convertRecordingToPcm16Wav(new Blob(['local review audio']), {
    AudioContext: LateStopAudioContext, maxDurationSeconds: 20,
  });
  assert.equal(wav.durationSeconds, 20);
  assert.equal(parsePcm16Mono16kWav(Buffer.from(await wav.blob.arrayBuffer())).durationSeconds, 20);
});
