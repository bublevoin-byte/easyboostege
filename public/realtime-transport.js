const browser = globalThis.window || globalThis;
const MAX_EVENT_BYTES = 262_144;
const MAX_AUDIO_DELTA_CHARS = 131_072;
const MAX_TOOL_ARGUMENT_CHARS = 512;
const MAX_TOOL_CALL_ID_CHARS = 128;
const PEDAGOGICAL_EVENTS = new Set(['diagnosis_complete', 'explanation_complete', 'check_answer', 'transfer_answer']);
const SAFE_CALL_ID = /^[A-Za-z0-9._:-]{1,128}$/u;
const SAFE_TICKET = /^[A-Za-z0-9_-]{32,128}$/u;
const MAX_TOOL_CALLS_PER_RESPONSE = 1;
const PASSIVE_SERVER_EVENTS = new Set([
  'session.created', 'conversation.created', 'conversation.item.created',
  'input_audio_buffer.committed', 'input_audio_buffer.cleared', 'input_audio_buffer.speech_stopped',
  'rate_limits.updated', 'response.content_part.added', 'response.content_part.done',
  'response.audio.done', 'response.output_audio.done',
  'response.audio_transcript.done', 'response.output_audio_transcript.done',
]);
const INVALID_STREAM_MESSAGE = 'Voice API прислал недопустимый поток. Переключаемся на безопасный режим.';

function bytesToBase64(bytes) {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index]);
  return browser.btoa(binary);
}

function floatAudioToBase64(samples) {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (let index = 0; index < samples.length; index += 1) {
    const value = Math.max(-1, Math.min(1, samples[index]));
    view.setInt16(index * 2, value < 0 ? value * 0x8000 : value * 0x7fff, true);
  }
  return bytesToBase64(bytes);
}

function parsePedagogicalToolEvent(value) {
  const raw = String(value || '');
  if (!raw || raw.length > MAX_TOOL_ARGUMENT_CHARS) return null;
  let parsed;
  try { parsed = JSON.parse(raw); } catch { return null; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const keys = Object.keys(parsed);
  if (keys.some((key) => !['type', 'answer'].includes(key)) || !PEDAGOGICAL_EVENTS.has(parsed.type)) return null;
  const requiresAnswer = parsed.type === 'check_answer' || parsed.type === 'transfer_answer';
  if (requiresAnswer !== keys.includes('answer')) return null;
  if (requiresAnswer && (typeof parsed.answer !== 'string' || parsed.answer.length > 200)) return null;
  return { type: parsed.type, ...(requiresAnswer ? { answer: parsed.answer } : {}) };
}

function proxyWebSocketUrl(value) {
  try {
    const origin = browser.location?.origin || 'http://localhost';
    const url = new URL(String(value || ''), origin);
    const expected = new URL(origin);
    if (url.origin !== expected.origin || url.pathname !== '/api/v1/voice-tutor/realtime' || url.search || url.hash) return null;
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    return url.toString();
  } catch { return null; }
}

export function createBrowserRealtimeTransport({
  webSocketFactory = (url, protocols) => new browser.WebSocket(url, protocols),
  audioContextFactory = () => new (browser.AudioContext || browser.webkitAudioContext)({ sampleRate: 24_000 }),
  now = () => Date.now(),
  maxEventsPerSecond = 120,
  ackTimeoutMs = 10_000,
  setTimeoutImpl = (callback, delay) => browser.setTimeout(callback, delay),
  clearTimeoutImpl = (timer) => browser.clearTimeout(timer),
} = {}) {
  function prepareAudio() {
    const context = audioContextFactory();
    const ready = context.state && context.state !== 'running'
      ? Promise.resolve(context.resume?.()) : Promise.resolve();
    ready.catch(() => {});
    return { context, ready, close: () => context.close?.() };
  }
  return Object.freeze({
    prepareAudio,
    async connect({
      ticket, url, onSubtitle = () => {}, onStatus = () => {},
      onPedagogicalEvent = null, onFailure = () => {}, onState = () => {}, preparedAudio = null, conversation = false,
    }) {
      const appTicket = String(ticket || '');
      const proxyUrl = proxyWebSocketUrl(url);
      if (!proxyUrl || !SAFE_TICKET.test(appTicket)
        || !Number.isInteger(ackTimeoutMs) || ackTimeoutMs < 1 || ackTimeoutMs > 30_000) {
        throw new Error('VOICE_TUTOR_REALTIME_INVALID');
      }
      const socket = webSocketFactory(proxyUrl, [`easyboost-voice-ticket.${appTicket}`]);
      let audioContext = null;
      let source = null;
      let processor = null;
      let silentGain = null;
      let closed = false;
      let playbackAt = 0;
      let responseOpen = false;
      let activeResponseId = null;
      let activeAssistantItemId = null;
      let responseAudioStartedAt = null;
      let activeResponse = null;
      let learnerTurnRequired = false;
      let sessionAcknowledged = false;
      let sessionConfigured = false;
      let textResponsePending = false;
      let textTurns = 0;
      let intentionalClose = false;
      let connectSettled = false;
      let resolveConnect;
      let rejectConnect;
      let resolveClosed;
      let ackTimer = null;
      let cleanCloseTimer = null;
      let eventWindowStartedAt = now();
      let eventCount = 0;
      const seenResponseIds = new Set();
      const seenItemIds = new Set();
      const seenCallIds = new Set();
      const interruptedResponseIds = new Set();
      const activeOutputs = new Set();
      const connected = new Promise((resolve, reject) => {
        resolveConnect = resolve;
        rejectConnect = reject;
      });
      const socketClosed = new Promise((resolve) => { resolveClosed = resolve; });

      function send(value) {
        if (socket.readyState === 1 && !closed) socket.send(JSON.stringify(value));
      }

      function cleanup({ closeSocket = true } = {}) {
        if (closed) return;
        closed = true;
        if (ackTimer != null) clearTimeoutImpl(ackTimer);
        if (cleanCloseTimer != null) clearTimeoutImpl(cleanCloseTimer);
        ackTimer = null;
        cleanCloseTimer = null;
        sessionConfigured = false;
        if (processor) processor.onaudioprocess = null;
        processor?.disconnect?.();
        source?.disconnect?.();
        silentGain?.disconnect?.();
        for (const output of activeOutputs) {
          try { output.stop(); } catch {}
          try { output.disconnect?.(); } catch {}
        }
        activeOutputs.clear();
        if (closeSocket) {
          try { socket.close(); } catch {}
        }
        try {
          const closing = audioContext?.close?.();
          closing?.catch?.(() => {});
        } catch {}
        resolveClosed();
      }

      function fail() {
        if (closed || intentionalClose) return;
        const configured = sessionConfigured;
        cleanup();
        if (!connectSettled) {
          connectSettled = true;
          rejectConnect(new Error('VOICE_TUTOR_REALTIME_UNAVAILABLE'));
        } else if (configured) {
          try { onFailure('VOICE_TUTOR_PROVIDER_UNAVAILABLE'); } catch {}
        }
      }

      function closeInvalidStream() {
        if (closed) return;
        onStatus(INVALID_STREAM_MESSAGE);
        fail();
      }

      function acceptsEvent(raw) {
        if (closed || typeof raw !== 'string' || !raw) return false;
        if (new TextEncoder().encode(raw).byteLength > MAX_EVENT_BYTES) {
          closeInvalidStream();
          return false;
        }
        const observedAt = now();
        if (observedAt - eventWindowStartedAt >= 1_000) {
          eventWindowStartedAt = observedAt;
          eventCount = 0;
        }
        eventCount += 1;
        if (!Number.isInteger(maxEventsPerSecond) || maxEventsPerSecond < 1 || eventCount > maxEventsPerSecond) {
          closeInvalidStream();
          return false;
        }
        return true;
      }

      function playPcm(value) {
        if (audioContext?.state && audioContext.state !== 'running') { onState('audio-blocked'); return; }
        if (!responseOpen || !value || typeof browser.atob !== 'function' || typeof audioContext.createBuffer !== 'function') return;
        let binary;
        try { binary = browser.atob(value); } catch { return; }
        const sampleCount = Math.floor(binary.length / 2);
        const buffer = audioContext.createBuffer(1, sampleCount, 24_000);
        const channel = buffer.getChannelData(0);
        for (let index = 0; index < sampleCount; index += 1) {
          const low = binary.charCodeAt(index * 2);
          const high = binary.charCodeAt(index * 2 + 1);
          const signed = (high << 8) | low;
          channel[index] = (signed & 0x8000 ? signed - 0x10000 : signed) / 0x8000;
        }
        const output = audioContext.createBufferSource();
        output.buffer = buffer;
        output.connect(audioContext.destination);
        playbackAt = Math.max(audioContext.currentTime || 0, playbackAt);
        if (responseAudioStartedAt == null) responseAudioStartedAt = audioContext.currentTime || 0;
        output.start(playbackAt);
        onState('speaking');
        playbackAt += buffer.duration;
        activeOutputs.add(output);
        output.onended = () => { activeOutputs.delete(output); if (!closed && !activeOutputs.size && !responseOpen) onState('listening'); };
      }

      function interruptAssistant() {
        if (!responseOpen || !activeResponseId || activeResponse?.phase !== 'streaming'
          || interruptedResponseIds.has(activeResponseId)) return;
        interruptedResponseIds.add(activeResponseId);
        for (const output of activeOutputs) {
          try { output.stop(); } catch {}
          try { output.disconnect?.(); } catch {}
        }
        activeOutputs.clear();
        playbackAt = audioContext?.currentTime || 0;
        if (!conversation) send({ type: 'response.cancel' });
        if (activeAssistantItemId) {
          const elapsed = Math.max(0, Math.min(60_000, Math.round(((audioContext?.currentTime || 0) - (responseAudioStartedAt || 0)) * 1_000)));
          send({
            type: 'conversation.item.truncate', item_id: activeAssistantItemId,
            content_index: 0, audio_end_ms: elapsed,
          });
        }
        responseOpen = false;
        activeResponse.phase = 'awaiting_cancel';
        activeAssistantItemId = null;
        responseAudioStartedAt = null;
      }

      async function completeToolResponse(response) {
        const outputs = [];
        for (const call of response.calls) {
          let output;
          try {
            const result = await onPedagogicalEvent(call.event, { callId: call.callId });
            output = JSON.stringify({ accepted: true, state: result?.session?.state || null });
          } catch {
            output = JSON.stringify({ accepted: false });
          }
          outputs.push({ callId: call.callId, output });
        }
        if (closed || activeResponse !== response || response.phase !== 'processing') return;
        for (const result of outputs) {
          send({
            type: 'conversation.item.create',
            item: { type: 'function_call_output', call_id: result.callId, output: result.output },
          });
        }
        if (closed || activeResponse !== response) return;
        response.phase = 'awaiting_continuation';
        send({ type: 'response.create' });
      }

      function lifecycleId(message, field = 'response_id') {
        const value = message[field];
        return typeof value === 'string' && SAFE_CALL_ID.test(value) ? value : null;
      }

      function matchesActiveResponse(message) {
        return activeResponse && lifecycleId(message) === activeResponse.id;
      }

      socket.onmessage = (event) => {
        const raw = typeof event.data === 'string' ? event.data : '';
        if (!acceptsEvent(raw)) return;
        let message;
        try { message = JSON.parse(raw); } catch { return closeInvalidStream(); }
        if (!message || typeof message !== 'object' || Array.isArray(message) || Object.keys(message).length > 20
          || typeof message.type !== 'string' || message.type.length > 100) return closeInvalidStream();
        if (message.type === 'easyboost.ready') {
          if (sessionAcknowledged) return closeInvalidStream();
          if (ackTimer != null) clearTimeoutImpl(ackTimer);
          ackTimer = null;
          sessionAcknowledged = true;
          if (!connectSettled) {
            connectSettled = true;
            resolveConnect();
          }
          return;
        }
        if (message.type === 'error') {
          onStatus('Voice API временно недоступен.');
          fail();
          return;
        }
        if (!sessionConfigured) {
          if (message.type === 'session.created' || message.type === 'conversation.created') return;
          return closeInvalidStream();
        }
        if (message.type === 'response.created') {
          textResponsePending = false;
          onState('thinking');
          const responseId = message.response_id ?? message.response?.id;
          if (typeof responseId !== 'string' || !SAFE_CALL_ID.test(responseId)
            || responseOpen || seenResponseIds.has(responseId) || interruptedResponseIds.has(responseId)
            || (activeResponse && activeResponse.phase !== 'awaiting_continuation')) return closeInvalidStream();
          seenResponseIds.add(responseId);
          activeResponse = {
            id: responseId, phase: 'streaming', items: new Map(), calls: [], callById: new Map(),
          };
          activeResponseId = responseId;
          activeAssistantItemId = null;
          responseAudioStartedAt = null;
          responseOpen = true;
          return;
        }
        if (message.type === 'response.output_item.added') {
          const item = message.item;
          if (!responseOpen || activeResponse?.phase !== 'streaming' || !matchesActiveResponse(message)
            || typeof item?.id !== 'string' || !SAFE_CALL_ID.test(item.id) || seenItemIds.has(item.id)) {
            return closeInvalidStream();
          }
          seenItemIds.add(item.id);
          if (item.type === 'function_call') {
            if (item.name !== 'advance_pedagogy' || typeof item.call_id !== 'string'
              || !SAFE_CALL_ID.test(item.call_id) || item.call_id.length > MAX_TOOL_CALL_ID_CHARS
              || seenCallIds.has(item.call_id) || activeResponse.calls.length >= MAX_TOOL_CALLS_PER_RESPONSE
              || learnerTurnRequired || typeof onPedagogicalEvent !== 'function') return closeInvalidStream();
            seenCallIds.add(item.call_id);
            learnerTurnRequired = true;
            const call = { itemId: item.id, callId: item.call_id, name: item.name, event: null, itemDone: false };
            activeResponse.items.set(item.id, { type: item.type, done: false, callId: item.call_id });
            activeResponse.calls.push(call);
            activeResponse.callById.set(item.call_id, call);
            return;
          }
          if (item.type !== 'message' || item.role !== 'assistant') return closeInvalidStream();
          activeResponse.items.set(item.id, { type: item.type, done: false });
          activeAssistantItemId = item.id;
          return;
        }
        if (message.type === 'input_audio_buffer.speech_started') {
          if (conversation) {
            for (const output of activeOutputs) { try { output.stop(); } catch {} }
            activeOutputs.clear(); playbackAt = audioContext?.currentTime || 0;
          }
          onState('listening');
          learnerTurnRequired = false;
          if (responseOpen) interruptAssistant();
          return;
        }
        if (message.type === 'input_audio_buffer.speech_stopped') { onState('thinking'); return; }
        if (conversation && interruptedResponseIds.has(message.response_id) && message.type !== 'response.done' && message.type !== 'response.cancelled') return;
        if (message.type === 'response.output_item.done') {
          const itemId = lifecycleId(message, 'item_id');
          const item = activeResponse?.items.get(itemId);
          if (!responseOpen || activeResponse?.phase !== 'streaming' || !matchesActiveResponse(message)
            || !item || item.done) return closeInvalidStream();
          item.done = true;
          const call = item.callId ? activeResponse.callById.get(item.callId) : null;
          if (call) call.itemDone = true;
          return;
        }
        if (message.type === 'response.function_call_arguments.delta') {
          const callId = lifecycleId(message, 'call_id');
          const itemId = lifecycleId(message, 'item_id');
          const call = activeResponse?.callById.get(callId);
          if (!responseOpen || activeResponse?.phase !== 'streaming' || !matchesActiveResponse(message)
            || !call || call.itemId !== itemId || call.event || typeof message.delta !== 'string'
            || message.delta.length > MAX_TOOL_ARGUMENT_CHARS) return closeInvalidStream();
          return;
        }
        if (message.type === 'response.function_call_arguments.done') {
          const callId = lifecycleId(message, 'call_id');
          const itemId = lifecycleId(message, 'item_id');
          const call = activeResponse?.callById.get(callId);
          const eventValue = parsePedagogicalToolEvent(message.arguments);
          if (!responseOpen || activeResponse?.phase !== 'streaming' || !matchesActiveResponse(message)
            || !call || call.itemId !== itemId || call.event
            || (message.name != null && message.name !== call.name) || !eventValue) return closeInvalidStream();
          call.event = eventValue;
          return;
        }
        if (message.type === 'response.done') {
          if (conversation && activeResponse?.phase === 'awaiting_cancel' && matchesActiveResponse(message)) {
            activeResponse = null; activeResponseId = null; activeAssistantItemId = null; responseAudioStartedAt = null; onState('listening'); return;
          }
          if (!responseOpen || activeResponse?.phase !== 'streaming' || !matchesActiveResponse(message)
            || activeResponse.calls.some((call) => !call.event)) return closeInvalidStream();
          responseOpen = false;
          activeResponseId = null;
          activeAssistantItemId = null;
          responseAudioStartedAt = null;
          if (activeResponse.calls.length) {
            activeResponse.phase = 'processing';
            void completeToolResponse(activeResponse);
          } else {
            activeResponse = null;
            if (!activeOutputs.size) onState('listening');
          }
          return;
        }
        if (message.type === 'response.cancelled') {
          if (activeResponse?.phase !== 'awaiting_cancel' || !matchesActiveResponse(message)) return closeInvalidStream();
          activeResponse = null;
          activeResponseId = null;
          return;
        }
        if (['response.audio_transcript.delta', 'response.output_audio_transcript.delta', 'conversation.item.input_audio_transcription.completed'].includes(message.type)) {
          if (message.type !== 'conversation.item.input_audio_transcription.completed'
            && (!responseOpen || !matchesActiveResponse(message))) return closeInvalidStream();
          const rawCaption = message.delta || message.transcript || '';
          if (typeof rawCaption !== 'string' || new TextEncoder().encode(rawCaption).byteLength > 4_096) return closeInvalidStream();
          const caption = rawCaption.slice(0, 1_000);
          if (caption) onSubtitle(caption, { role: message.type === 'conversation.item.input_audio_transcription.completed' ? 'user' : 'assistant', responseId: message.response_id || null });
          return;
        }
        if (message.type === 'response.audio.delta' || message.type === 'response.output_audio.delta') {
          if (!responseOpen || !matchesActiveResponse(message)) return closeInvalidStream();
          if (typeof message.delta === 'string' && message.delta.length <= MAX_AUDIO_DELTA_CHARS && /^[A-Za-z0-9+/]*={0,2}$/u.test(message.delta)) {
            playPcm(message.delta);
          } else return closeInvalidStream();
          return;
        }
        if (PASSIVE_SERVER_EVENTS.has(message.type)) return;
        return closeInvalidStream();
      };

      socket.onerror = () => { if (!intentionalClose) fail(); };
      socket.onclose = () => {
        if (intentionalClose) cleanup({ closeSocket: false });
        else fail();
      };
      socket.onopen = () => {
        ackTimer = setTimeoutImpl(() => fail(), ackTimeoutMs);
      };

      await connected;

      return Object.freeze({
        async activate(stream) {
          if (closed || !sessionAcknowledged) throw new Error('VOICE_TUTOR_REALTIME_UNAVAILABLE');
          if (sessionConfigured) return;
          if (!stream) throw new Error('VOICE_TUTOR_REALTIME_INVALID');
          try {
            const prepared = preparedAudio || prepareAudio();
            audioContext = prepared.context;
            if (audioContext.state && audioContext.state !== 'running') await prepared.ready;
            if (closed) throw new Error('VOICE_TUTOR_REALTIME_UNAVAILABLE');
            if (audioContext.state && audioContext.state !== 'running') {
              onState('audio-blocked');
              throw Object.assign(new Error('AUDIO_RESUME_REQUIRED'), { code: 'AUDIO_RESUME_REQUIRED' });
            }
            audioContext.onstatechange = () => {
              if (!closed && sessionConfigured) onState(audioContext.state === 'running' ? 'listening' : 'audio-blocked');
            };
            source = audioContext.createMediaStreamSource(stream);
            processor = audioContext.createScriptProcessor(4_096, 1, 1);
            silentGain = audioContext.createGain();
            silentGain.gain.value = 0;
            processor.onaudioprocess = (audioEvent) => {
              const samples = audioEvent.inputBuffer?.getChannelData?.(0);
              if (samples && sessionConfigured && (!audioContext.state || audioContext.state === 'running')) send({ type: 'input_audio_buffer.append', audio: floatAudioToBase64(samples) });
            };
            source.connect(processor);
            processor.connect(silentGain);
            silentGain.connect(audioContext.destination);
            sessionConfigured = true;
            onStatus('Голосовой репетитор подключён.');
            onState('listening');
          } catch (error) {
            // Setup failed before sending audio. Ask the proxy for a clean zero-audio
            // settlement instead of turning a refused browser resume into a full charge.
            intentionalClose = true;
            sessionConfigured = false;
            if (socket.readyState === 1 && !closed) {
              send({ type: 'easyboost.close' });
              if (!closed) cleanCloseTimer = setTimeoutImpl(() => cleanup(), 2_000);
            } else cleanup();
            throw error;
          }
        },
        async resumeAudio() {
          if (closed || !sessionConfigured) throw new Error('VOICE_TUTOR_REALTIME_UNAVAILABLE');
          await audioContext.resume?.();
          if (audioContext.state && audioContext.state !== 'running') throw new Error('AUDIO_RESUME_REQUIRED');
          onState('listening');
        },
        sendText(value) {
          const text = String(value || '').trim();
          if (!conversation || closed || !sessionConfigured || responseOpen || textResponsePending || !text || text.length > 1000 || textTurns >= 20) return false;
          textTurns += 1;
          textResponsePending = true;
          send({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } });
          send({ type: 'response.create' });
          onState('thinking');
          return true;
        },
        close({ clean = true } = {}) {
          if (closed || intentionalClose) return socketClosed;
          intentionalClose = true;
          for (const output of activeOutputs) { try { output.stop(); } catch {} }
          activeOutputs.clear();
          if (clean && socket.readyState === 1) {
            send({ type: 'easyboost.close' });
            sessionConfigured = false;
            if (processor) processor.onaudioprocess = null;
            processor?.disconnect?.();
            source?.disconnect?.();
            silentGain?.disconnect?.();
            cleanCloseTimer = setTimeoutImpl(() => cleanup(), 2_000);
            return socketClosed;
          }
          cleanup();
          return socketClosed;
        },
      });
    },
  });
}

export const browserRealtimeTransport = createBrowserRealtimeTransport();
