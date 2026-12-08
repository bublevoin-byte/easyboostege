export const isAndroidRuntime = globalThis.Capacitor?.isNativePlatform?.() === true
  && globalThis.Capacitor?.getPlatform?.() === 'android';

const CALIBRATION_SAMPLE_PATH = '/api/v1/speaking/calibration-samples';
const SPEAKING_WAV_PATH = /^\/api\/v1\/speaking\/task-([1-4])\/sessions\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/pronunciation-assessment$/iu;
const FULL_SPEAKING_WAV_PATH = /^\/api\/v1\/speaking\/full-sessions\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/pronunciation-assessment$/iu;
const TTS_PATH = '/api/v1/tts';
const MAX_TTS_BYTES = 4 * 1024 * 1024;
const WAV_LAYOUT_BYTES = 44;
const WAV_BYTES_PER_SECOND = 32_000;

function startupBridge() {
  if (globalThis.location.origin !== 'https://localhost') throw new Error('Unexpected Android WebView origin');
  const bridge = globalThis.Capacitor.Plugins?.AisyStartup;
  if (!bridge) throw new Error('Android authority bridge unavailable');
  return bridge;
}

export async function androidPasswordAuth(mode, login, password) {
  if (!isAndroidRuntime) throw new Error('Android runtime unavailable');
  const state = await startupBridge().passwordAuth({ mode, login, password });
  if (state?.status !== 'signed-in' || !Number.isSafeInteger(state.revision) || state.revision < 1
    || state.sessionLost !== false) {
    throw new Error('Unexpected Android sign-in result');
  }
  return { status: state.status, revision: state.revision, sessionLost: false };
}

export async function androidExportAccount(owner) {
  if (!isAndroidRuntime) throw new Error('Android runtime unavailable');
  const result = await startupBridge().exportAccount({ owner });
  if (typeof result?.saved !== 'boolean') throw new Error('Unexpected Android export result');
  return result.saved;
}

function waitForRequest(request, signal) {
  if (!signal) return request();
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve().then(request).then(resolve, reject).finally(() => {
      signal.removeEventListener('abort', abort);
    });
  });
}

function speakingWavLimit(path, headers) {
  const task = FULL_SPEAKING_WAV_PATH.test(path) ? headers.get('x-speaking-task') : SPEAKING_WAV_PATH.exec(path)?.[1];
  const seconds = path === CALIBRATION_SAMPLE_PATH ? 180 : ({ 1: 90, 2: 20, 3: 40, 4: 180 })[task];
  return seconds ? WAV_LAYOUT_BYTES + seconds * WAV_BYTES_PER_SECOND : 0;
}

async function encodeAudio(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const chunkSize = 24 * 1024; // Multiple of three, so only the last chunk can contain padding.
  let encoded = '';
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    encoded += btoa(String.fromCharCode(...bytes.subarray(offset, offset + chunkSize)));
  }
  return encoded;
}

export async function runtimeFetch(input, options = {}) {
  if (!isAndroidRuntime) return globalThis.fetch(input, options);
  const url = new URL(input, globalThis.location.origin);
  if (url.origin !== globalThis.location.origin || url.username || url.password || url.hash) {
    throw new Error('Unsupported Android API request');
  }
  const bridge = startupBridge();
  const method = options.method ?? 'GET';
  const localCatalog = url.pathname === '/task-bank.json'
    || /^\/audio\/listening\/[a-z0-9-]+\/manifest\.json$/u.test(url.pathname);
  if (localCatalog && method === 'GET' && !url.search && options.body == null) {
    return globalThis.fetch(url, { ...options, credentials: 'omit' });
  }
  if (!url.pathname.startsWith('/api/v1/')) throw new Error('Unsupported Android API path');
  const headers = new Headers(options.headers);
  const wavLimit = speakingWavLimit(url.pathname, headers);
  const body = options.body;
  const wantsAudio = method === 'POST' && !url.search && wavLimit > 0;
  let payload = {};
  if (wantsAudio) {
    if (!(body instanceof Blob) || body.type !== 'audio/wav' || headers.get('content-type') !== 'audio/wav'
      || body.size < WAV_LAYOUT_BYTES + WAV_BYTES_PER_SECOND || body.size > wavLimit) {
      throw new Error('Unsupported Android API audio request');
    }
    options.signal?.throwIfAborted();
    payload = { audioBase64: await encodeAudio(body) };
  } else if (body != null) {
    if (typeof body !== 'string') throw new Error('Unsupported Android API request');
    payload = { body };
  }
  const result = await waitForRequest(() => bridge.request({
    path: url.pathname + url.search,
    method,
    headers: Object.fromEntries(headers),
    ...payload,
  }), options.signal);
  if (!Number.isInteger(result?.status) || result.status < 200 || result.status > 599
    || (result.status >= 300 && result.status < 400) || typeof result.body !== 'string') {
    throw new Error('Unexpected Android API response');
  }
  const empty = [204, 205].includes(result.status);
  let responseBody = empty ? null : result.body;
  if (result.audioBase64 !== undefined) {
    if (method !== 'GET' || url.pathname !== TTS_PATH || result.status !== 200 || result.body !== ''
      || new Headers(result.headers).get('content-type') !== 'audio/mpeg'
      || typeof result.audioBase64 !== 'string' || result.audioBase64.length > 4 * Math.ceil(MAX_TTS_BYTES / 3)) {
      throw new Error('Unexpected Android API response');
    }
    const bytes = Uint8Array.from(atob(result.audioBase64), (char) => char.charCodeAt(0));
    if (!bytes.length || bytes.length > MAX_TTS_BYTES) throw new Error('Unexpected Android API response');
    responseBody = bytes;
  }
  return new Response(responseBody, { status: result.status, headers: result.headers });
}

function androidReadingDraftRequest(owner, generation, draft) {
  if (globalThis.location.origin !== 'https://localhost') throw new Error('Unexpected Android WebView origin');
  const writing = draft !== undefined;
  const request = new XMLHttpRequest();
  request.open(writing ? 'POST' : 'GET', '/__aisy_android/reading-draft', false);
  request.setRequestHeader('X-Aisy-Reading-Owner', owner);
  request.setRequestHeader('X-Aisy-Reading-Generation', String(generation));
  if (writing) {
    const bytes = new TextEncoder().encode(JSON.stringify(draft));
    const payload = btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
    request.setRequestHeader('X-Aisy-Reading-Draft', payload);
  }
  request.send(null);
  return request;
}

if (isAndroidRuntime) {
  globalThis.EasyBoostAndroidRuntime = Object.freeze({
    fetch: runtimeFetch,
    beginLogin: () => startupBridge().beginLogin(),
    passwordAuth: androidPasswordAuth,
    exportAccount: androidExportAccount,
    cancelLogin: () => startupBridge().cancelLogin(),
    getState: () => startupBridge().getState(),
    subscribe: (listener) => startupBridge().addListener('authState', listener),
    readReadingDraft(owner, generation) {
      try {
        const request = androidReadingDraftRequest(owner, generation);
        return request.status === 200 ? JSON.parse(request.responseText) : undefined;
      } catch (_) { return undefined; }
    },
    writeReadingDraft(owner, generation, draft) {
      try {
        return androidReadingDraftRequest(owner, generation, draft).status === 204;
      } catch (_) { return false; }
    },
    vkUnavailableMessage: 'Вход через VK ID недоступен в этой конфигурации Android.',
  });
}
