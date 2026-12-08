import { transcribeXaiAudio, XAI_TRANSCRIPTION_MODEL } from '../audio/xai-transcription.js';
import { withTimeout } from '../audio/controls.js';
import { SpeakingPronunciationError, validateAssessmentInput } from './pronunciation-provider.js';

export function createXaiSpeakingProvider({
  apiKey = '', enabled = true, fetch: providerFetch = globalThis.fetch,
  timeoutMs = 30_000, maxAudioBytes = 10 * 1024 * 1024, maxDurationSeconds = 180,
  logger = () => {},
} = {}) {
  const configured = Boolean(enabled && String(apiKey).trim());
  const identity = { provider: 'xai-stt', evidenceType: 'transcript_only' };
  const log = (event, code) => {
    try { logger({ type: 'speaking_transcript_provider', ...identity, event, ...(code ? { code } : {}) }); } catch {}
  };
  async function status() {
    return { available: configured, ...identity, mode: 'xai_transcript', reason: configured ? null : 'provider_not_configured' };
  }
  async function assess(input, { onProcessingStarted } = {}) {
    const validated = validateAssessmentInput(input, { maxAudioBytes, maxDurationSeconds });
    if (!configured) throw new SpeakingPronunciationError('SPEAKING_PRONUNCIATION_UNAVAILABLE');
    try {
      // Persist the paid dispatch marker before any network call. A hanging
      // database write leaves the service's durable dispatch lease recoverable.
      const deadlineAt = Date.now() + timeoutMs;
      await withTimeout(Promise.resolve().then(() => onProcessingStarted?.()), timeoutMs, 'STT_TIMEOUT');
      const result = await transcribeXaiAudio({
        apiKey, audio: validated.audio, mimeType: validated.mimeType,
        fetch: providerFetch, timeoutMs: Math.max(1, deadlineAt - Date.now()),
        maxDurationSeconds: validated.durationSeconds + 1, allowEmpty: true,
      });
      if (result.text && Math.abs(result.duration - validated.durationSeconds) > 1) {
        throw new Error('STT_PROVIDER_CONTRACT');
      }
      log('completed');
      return {
        status: result.text ? 'success' : 'no_speech', available: Boolean(result.text), isFinal: true,
        ...identity, providerModel: XAI_TRANSCRIPTION_MODEL,
        locale: validated.locale, mode: validated.mode, transcript: result.text,
        // Billing uses the actual validated WAV, not untrusted response metadata.
        processedDurationSeconds: validated.durationSeconds,
        capabilities: { pronunciation: false, fluency: false, prosody: false },
        reason: result.text ? null : 'speech_not_recognized',
      };
    } catch (error) {
      const code = error?.code === 'STT_TIMEOUT'
        ? 'SPEAKING_PRONUNCIATION_TIMEOUT' : 'SPEAKING_PRONUNCIATION_PROVIDER_ERROR';
      log('failed', code);
      throw new SpeakingPronunciationError(code, { processingStarted: true });
    }
  }
  return Object.freeze({ status, assess });
}
