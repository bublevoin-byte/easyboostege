const browser = globalThis.window || globalThis;
const MESSAGES = Object.freeze({
  NETWORK_ERROR: 'Нет подключения. Проверьте сеть и обновите доступность.',
  REQUEST_TIMEOUT: 'Сервер не ответил вовремя. Повторите подключение: повтор не создаёт второй разговор.',
  OWNER_CHANGED: 'Аккаунт изменился. Откройте Асю заново после входа.',
  NotAllowedError: 'Браузер не разрешил микрофон. Разрешите его для этого сайта в настройках браузера и повторите.',
  NotFoundError: 'Микрофон не найден. Подключите его и повторите.',
  AUDIO_RESUME_REQUIRED: 'Браузер приостановил звук. Повторите включение звука или начните разговор заново.',
  VOICE_TUTOR_REALTIME_UNAVAILABLE: 'Не удалось подключиться к голосовому сервису. Проверьте сеть и повторите.',
  VOICE_TUTOR_PROVIDER_UNAVAILABLE: 'Связь с голосовым сервисом прервалась. Аудио остановлено. Начните новый разговор.',
});

export function createAsyaLiveConversation({ api = browser.EasyBoostApi, getOwner = () => '',
  generation = owner => browser.EasyBoostSync?.ownerBoundGeneration?.(owner) ?? null,
  realtime = null, mediaDevices = browser.navigator?.mediaDevices,
  onChange = () => {}, now = () => Date.now(),
} = {}) {
  let state = { phase: 'off', capability: null, error: '', session: null, captions: [] };
  let operation = 0, pendingStart = null, connection = null, stream = null, prepared = null, key = null, keyOwner = null, deadline = null;
  const authority = () => ({ owner: getOwner(), generation: generation(getOwner()) });
  const current = value => value && Number.isSafeInteger(value.generation) && value.owner && getOwner() === value.owner && generation(value.owner) === value.generation;
  const headers = value => ({ 'X-EasyBoost-Expected-Owner': value.owner });
  const update = patch => { state = { ...state, ...patch }; onChange(state); };
  const failure = error => MESSAGES[error?.code || error?.name || error?.message] || error?.message || 'Не удалось подключить Асю. Повторите позже.';
  function owned(payload, captured) {
    if (!current(captured) || api.responseOwner(payload) !== captured.owner) throw Object.assign(new Error('OWNER_CHANGED'), { code: 'OWNER_CHANGED' });
    return payload;
  }
  async function bounded(run) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 20_000);
    try { return await run(abort.signal); }
    catch (error) { if (abort.signal.aborted) throw Object.assign(new Error('REQUEST_TIMEOUT'), { code: 'REQUEST_TIMEOUT' }); throw error; }
    finally { clearTimeout(timer); }
  }
  function stopTracks() {
    stream?.getTracks?.().forEach(track => track.stop());
    stream = null;
    clearTimeout(deadline);
    deadline = null;
  }
  async function finishRemote(session, captured) {
    if (!session?.id || !captured.owner) return;
    try { await api.post(`/api/v1/asya/sessions/${session.id}/finish`, {}, headers(captured)); } catch {}
  }
  async function stop({ phase = 'off', clear = true } = {}) {
    ++operation;
    stopTracks();
    const captured = keyOwner || authority(), oldSession = state.session, oldConnection = connection, oldPrepared = prepared;
    connection = null; prepared = null;
    if (oldSession) { key = null; keyOwner = null; }
    update({ phase, session: null, ...(clear ? { captions: [], error: '' } : {}) });
    try { await oldConnection?.close?.({ clean: true }); } catch {}
    try { await oldPrepared?.close?.(); } catch {}
    await finishRemote(oldSession, captured);
  }
  async function refresh() {
    const captured = authority(), token = ++operation;
    if (!captured.owner || !api) { update({ phase: 'error', capability: null, error: 'Войдите в учебный аккаунт, чтобы подключить Асю.' }); return null; }
    update({ phase: 'checking', error: '' });
    try {
      const capability = owned(await bounded(signal => api.get('/api/v1/asya/capability', { headers: headers(captured), signal })), captured);
      if (token !== operation) return null;
      update({ capability, phase: 'off' });
      return capability;
    } catch (error) {
      if (token === operation) update({ phase: 'error', capability: null, error: failure(error) });
      return null;
    }
  }
  async function consent() {
    const captured = authority(), token = ++operation;
    update({ phase: 'saving-consent', error: '' });
    try {
      const existing = owned(await api.get('/api/v1/privacy/consent', { headers: headers(captured) }), captured);
      if (token !== operation) return;
      if (existing.current_policy_version !== state.capability?.policy_version) throw new Error('Политика обновилась. Обновите доступность и подтвердите новый текст.');
      owned(await api.put('/api/v1/privacy/consent', { text_processing: existing.text_processing === true, voice_processing: true }, headers(captured)), captured);
      if (token === operation) await refresh();
    } catch (error) { if (token === operation) update({ phase: 'error', error: failure(error) }); }
  }
  async function start() {
    if (!state.capability?.available || pendingStart || ['connecting', 'saving-consent'].includes(state.phase) || connection) return false;
    const captured = authority(), token = ++operation;
    if (!current(captured)) return false;
    if (!key || !current(keyOwner)) { key = browser.crypto?.randomUUID?.() || `asya-${now()}-${Math.random().toString(36).slice(2)}`; keyOwner = captured; }
    const startKey = key;
    const retireKey = () => { if (key === startKey) { key = null; keyOwner = null; } };
    let localConnection = null, localStream = null, reserved = null;
    // Called in the click stack so mobile browsers can unlock playback before network waits.
    try {
      if (realtime) prepared = realtime.prepareAudio?.();
      else {
        const context = new (browser.AudioContext || browser.webkitAudioContext)({ sampleRate: 24_000 });
        const ready = Promise.resolve(context.resume()); ready.catch(() => {});
        prepared = { context, ready, close: () => context.close() };
      }
    } catch (error) { update({ phase: 'error', error: failure(error) }); return false; }
    update({ phase: 'connecting', error: '', captions: [] });
    pendingStart = token;
    try {
      reserved = owned(await bounded(signal => api.postIdempotent('/api/v1/asya/sessions', {}, key, headers(captured), { signal })), captured);
      if (token !== operation) { retireKey(); await finishRemote(reserved.session, captured); return false; }
      update({ session: reserved.session });
      const connector = realtime || (await import('./realtime-transport.js')).browserRealtimeTransport;
      if (token !== operation || !current(captured)) { retireKey(); await finishRemote(reserved.session, captured); return false; }
      localConnection = await connector.connect({
        ...{ ticket: reserved.realtime.ticket, url: reserved.realtime.proxy_url }, conversation: true, preparedAudio: prepared,
        onState: phase => { if (token === operation && current(captured)) update({ phase }); },
        onSubtitle: (text, meta = {}) => {
          if (token !== operation || !current(captured)) return;
          const captions = state.captions.slice(-19), last = captions.at(-1);
          const id = meta.responseId || `user-${now()}`;
          if (meta.role === 'assistant' && last?.id === id) captions[captions.length - 1] = { ...last, text: (last.text + text).slice(-2000) };
          else captions.push({ id, role: meta.role || 'assistant', text: String(text).slice(-2000) });
          update({ captions });
        },
        onFailure: code => {
          if (token !== operation) return;
          void stop({ phase: 'error', clear: false });
          update({ error: failure({ code }) });
        },
      });
      if (token !== operation || !current(captured)) { await localConnection.close({ clean: true }); return false; }
      connection = localConnection;
      if (!mediaDevices?.getUserMedia) throw new Error('В этом браузере микрофон недоступен. Откройте сайт по HTTPS в браузере с поддержкой записи.');
      update({ phase: 'microphone-permission' });
      localStream = await mediaDevices.getUserMedia({ audio: true });
      if (token !== operation || !current(captured)) { localStream.getTracks().forEach(track => track.stop()); await localConnection.close({ clean: true }); return false; }
      stream = localStream;
      await localConnection.activate(stream);
      if (token !== operation || !current(captured)) return false;
      update({ phase: 'listening' });
      deadline = setTimeout(() => { void stop({ phase: 'paused' }); }, Math.max(1, new Date(reserved.session.expires_at).getTime() - now()));
      return true;
    } catch (error) {
      if (['VOICE_TUTOR_SESSION_EXPIRED', 'VOICE_TUTOR_PROXY_TICKET_REPLAYED', 'VOICE_TUTOR_PROXY_TICKET_REISSUE_LIMIT', 'IDEMPOTENCY_CONFLICT'].includes(error.code)) retireKey();
      localStream?.getTracks?.().forEach(track => track.stop());
      if (token !== operation) { try { await localConnection?.close?.({ clean: true }); } catch {} return false; }
      await stop({ phase: 'error', clear: false });
      update({ error: failure(error) });
      return false;
    } finally { if (pendingStart === token) pendingStart = null; }
  }
  function sendText(value) {
    const text = String(value || '').trim();
    if (!state.capability?.text_allowed || !connection || !current(keyOwner) || !connection.sendText(text)) return false;
    update({ captions: [...state.captions.slice(-19), { id: `typed-${now()}`, role: 'user', text }] });
    return true;
  }
  async function resumeAudio() {
    try { await connection?.resumeAudio?.(); } catch (error) { update({ error: failure(error) }); }
  }
  return Object.freeze({ refresh, consent, start, stop, sendText, resumeAudio, snapshot: () => state });
}
