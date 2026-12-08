import { baseMimeType } from './controls.js';

export const XAI_TRANSCRIPTION_MODEL = 'grok-voice-transcribe-2.0';
const RESPONSE_FIELDS = new Set(['text', 'duration', 'language', 'words', 'channels']);
const MAX_RESPONSE_BYTES = 64 * 1024;

function failure(code) {
  return Object.assign(new Error(code), { code });
}

// Shared by the generic STT route and server-owned speaking evidence. Never accepts
// a caller-supplied URL, forwards provider bodies, or biases STT with reference text.
export async function transcribeXaiAudio({
  apiKey, audio, mimeType, fetch: providerFetch = globalThis.fetch,
  timeoutMs = 30_000, maxDurationSeconds = 300, allowEmpty = false,
}) {
  if (!String(apiKey || '').trim()) throw failure('STT_NOT_CONFIGURED');
  const controller = new AbortController();
  let reader;
  let timer;
  const deadline = new Promise((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reader?.cancel().catch(() => {});
      reject(failure('STT_TIMEOUT'));
    }, timeoutMs);
  });
  const request = async () => {
    const form = new FormData();
    form.append('model', XAI_TRANSCRIPTION_MODEL);
    form.append('language', 'en');
    form.append('format', 'false');
    form.append('filler_words', 'true');
    const extension = mimeType === 'audio/mp4' ? 'mp4' : mimeType === 'audio/mpeg' ? 'mp3'
      : mimeType.includes('wav') ? 'wav' : mimeType === 'audio/ogg' ? 'ogg' : 'webm';
    // xAI requires options before file; later fields may be ignored by its parser.
    form.append('file', new Blob([audio], { type: mimeType }), `rec.${extension}`);
    const response = await providerFetch('https://api.x.ai/v1/stt', {
      method: 'POST', headers: { Authorization: `Bearer ${apiKey}` },
      body: form, signal: controller.signal, redirect: 'error',
    });
    if (controller.signal.aborted) throw failure('STT_TIMEOUT');
    if (!response.ok) throw failure('STT_PROVIDER_UNAVAILABLE');
    if (baseMimeType(response.headers.get('content-type')) !== 'application/json') throw failure('STT_PROVIDER_CONTRACT');
    const declared = response.headers.get('content-length');
    if (declared !== null && (!Number.isSafeInteger(Number(declared))
      || Number(declared) < 0 || Number(declared) > MAX_RESPONSE_BYTES)) throw failure('STT_PROVIDER_CONTRACT');
    let bytes;
    if (response.body?.getReader) {
      reader = response.body.getReader();
      const chunks = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (controller.signal.aborted) throw failure('STT_TIMEOUT');
        if (done) break;
        total += value.byteLength;
        if (total > MAX_RESPONSE_BYTES) throw failure('STT_PROVIDER_CONTRACT');
        chunks.push(Buffer.from(value));
      }
      bytes = Buffer.concat(chunks, total);
    } else {
      bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > MAX_RESPONSE_BYTES) throw failure('STT_PROVIDER_CONTRACT');
    }
    let payload;
    try { payload = JSON.parse(bytes.toString('utf8')); } catch { throw failure('STT_PROVIDER_CONTRACT'); }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)
      || Object.keys(payload).some((field) => !RESPONSE_FIELDS.has(field))
      || typeof payload.text !== 'string') throw failure('STT_PROVIDER_CONTRACT');
    const text = payload.text.trim().normalize('NFC');
    if ((!allowEmpty && !text) || text.length > 10_000
      || typeof payload.duration !== 'number' || !Number.isFinite(payload.duration)
      || payload.duration < 0 || payload.duration > maxDurationSeconds) throw failure('STT_PROVIDER_CONTRACT');
    return { text, duration: payload.duration };
  };
  try {
    return await Promise.race([request(), deadline]);
  } catch (error) {
    controller.abort();
    reader?.cancel().catch(() => {});
    if (['STT_TIMEOUT', 'STT_NOT_CONFIGURED', 'STT_PROVIDER_UNAVAILABLE', 'STT_PROVIDER_CONTRACT'].includes(error?.code)) throw error;
    throw failure('STT_PROVIDER_UNAVAILABLE');
  } finally {
    clearTimeout(timer);
  }
}
