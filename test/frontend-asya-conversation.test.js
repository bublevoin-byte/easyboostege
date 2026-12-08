import assert from 'node:assert/strict';
import test from 'node:test';
import { createAsyaLiveConversation } from '../public/asya-conversation.js';
import { createBrowserRealtimeTransport } from '../public/realtime-transport.js';

function harness(options = {}) {
  let owner = 'owner-a', generation = 1, hooks, stopped = 0, prepared = 0, activated = 0, closed = 0;
  const posts = [], turns = [], events = [], consents = [];
  let capability = { available: true, consent_required: false, policy_version: 'p1', text_allowed: true, reasons: [], session_seconds: 300 };
  const api = {
    responseOwner: payload => payload.owner,
    async get(url) { return { owner, ...(url.includes('/privacy/') ? { text_processing: false, current_policy_version: 'p1' } : capability) }; },
    async put(url, body) { consents.push(body); capability = { ...capability, available: true, consent_required: false }; return { owner }; },
    async postIdempotent(url, body, key, headers) { posts.push({ url, body, key, headers }); return { owner, session: { id: 'session-one', expires_at: new Date(Date.now() + 300000).toISOString() }, realtime: { ticket: 'ticket', proxy_url: '/api/v1/voice-tutor/realtime' } }; },
    async post(url) { posts.push({ url }); return { owner }; },
    ...options.api,
  };
  const connection = { async activate() { activated++; hooks.onState('listening'); }, async close() { closed++; }, sendText(text) { turns.push(text); hooks.onState('thinking'); return true; }, async resumeAudio() { hooks.onState('listening'); } };
  const realtime = { prepareAudio() { prepared++; return { close() {} }; }, async connect(callbacks) { hooks = callbacks; return connection; }, ...options.realtime };
  const controller = createAsyaLiveConversation({ api, getOwner: () => owner, generation: () => generation, realtime,
    mediaDevices: { async getUserMedia() { return { getTracks: () => [{ stop() { stopped++; } }] }; }, ...options.mediaDevices },
    onChange: state => events.push(state.phase),
  });
  return { controller, posts, turns, events, consents, api, hooks: () => hooks, counts: () => ({ stopped, prepared, activated, closed }),
    switchOwner: () => { owner = 'owner-b'; generation++; }, capability: value => { capability = value; } };
}

test('opening preflights without microphone; deliberate start unlocks audio, supports follow-ups and clears transient text on stop', async () => {
  const h = harness();
  await h.controller.refresh(); assert.equal(h.counts().prepared, 0); assert.equal(h.counts().activated, 0);
  assert.equal(await h.controller.start(), true); assert.equal(h.counts().prepared, 1); assert.equal(h.counts().activated, 1);
  assert.equal(h.controller.sendText('Hello, I like music.'), true);
  h.hooks().onSubtitle('What music ', { role: 'assistant', responseId: 'one' });
  h.hooks().onSubtitle('do you enjoy?', { role: 'assistant', responseId: 'one' });
  assert.equal(h.controller.snapshot().captions.at(-1).text, 'What music do you enjoy?');
  h.hooks().onState('listening'); assert.equal(h.controller.sendText('Mostly jazz.'), true);
  assert.deepEqual(h.turns, ['Hello, I like music.', 'Mostly jazz.']);
  await h.controller.stop(); assert.equal(h.counts().stopped, 1); assert.equal(h.counts().closed, 1);
  assert.deepEqual(h.controller.snapshot().captions, []); assert.equal(h.controller.snapshot().session, null);
  assert.equal(h.posts.filter(item => item.url.endsWith('/finish')).length, 1);
});

test('inline voice consent preserves declined text consent and returns to the same preflight', async () => {
  const h = harness(); h.capability({ available: false, consent_required: true, policy_version: 'p1', reasons: [{ code: 'PRIVACY_CONSENT_REQUIRED' }] });
  await h.controller.refresh(); assert.equal(await h.controller.start(), false); assert.equal(h.counts().prepared, 0);
  await h.controller.consent();
  assert.deepEqual(h.consents, [{ text_processing: false, voice_processing: true }]);
  assert.equal(h.controller.snapshot().capability.available, true); assert.equal(h.counts().activated, 0);
});

test('a late reservation after panel close is finished without requesting a microphone', async () => {
  let resolve;
  const reservation = new Promise(done => { resolve = done; });
  const keys = [];
  const h = harness({ api: { postIdempotent: (_url, _body, key) => { keys.push(key); return reservation; } } });
  await h.controller.refresh(); const starting = h.controller.start(); await h.controller.stop();
  resolve({ owner: 'owner-a', session: { id: 'late-session', expires_at: new Date(Date.now() + 300000).toISOString() }, realtime: {} });
  assert.equal(await starting, false); assert.equal(h.counts().activated, 0);
  assert.equal(h.posts[0].url, '/api/v1/asya/sessions/late-session/finish');
  await h.controller.refresh(); await h.controller.start();
  assert.notEqual(keys[1], keys[0], 'a cancelled completed reservation must not poison later starts');
  await h.controller.stop();
});

test('owner switch drops late captions and typed turns; denied microphone stops and releases the reservation', async () => {
  const h = harness(); await h.controller.refresh(); await h.controller.start(); h.switchOwner();
  h.hooks().onSubtitle('Old private response', { role: 'assistant', responseId: 'late' });
  assert.deepEqual(h.controller.snapshot().captions, []); assert.equal(h.controller.sendText('new owner'), false); await h.controller.stop();
  const denied = harness({ mediaDevices: { async getUserMedia() { throw Object.assign(new Error('denied'), { name: 'NotAllowedError' }); } } });
  await denied.controller.refresh(); assert.equal(await denied.controller.start(), false);
  assert.match(denied.controller.snapshot().error, /не разрешил микрофон/u);
  assert.equal(denied.counts().closed, 1); assert.equal(denied.posts.filter(item => item.url.endsWith('/finish')).length, 1);
});

test('a definite expired reservation retires its retry key while an unknown network outcome preserves it', async () => {
  const keys = []; let errorCode = 'NETWORK_ERROR';
  const h = harness({ api: { async postIdempotent(_url, _body, key) { keys.push(key); throw Object.assign(new Error(errorCode), { code: errorCode }); } } });
  await h.controller.refresh(); await h.controller.start(); await h.controller.start();
  assert.equal(keys[0], keys[1], 'unknown transport outcome replays the same reservation');
  errorCode = 'VOICE_TUTOR_SESSION_EXPIRED'; await h.controller.start(); await h.controller.start();
  assert.equal(keys[2], keys[1]); assert.notEqual(keys[3], keys[2], 'definite terminal response permits a fresh conversation');
});

test('audio transport waits for running AudioContext and reports interruptions with explicit resume', async () => {
  let socket, resumeCount = 0; const statuses = [], phases = [];
  const context = { state: 'suspended', destination: {}, async resume() { resumeCount++; this.state = 'running'; this.onstatechange?.(); },
    createMediaStreamSource: () => ({ connect() {}, disconnect() {} }), createScriptProcessor: () => ({ connect() {}, disconnect() {} }),
    createGain: () => ({ gain: {}, connect() {}, disconnect() {} }), close() {} };
  const transport = createBrowserRealtimeTransport({ audioContextFactory: () => context,
    webSocketFactory: () => { socket = { readyState: 1, send() {}, close() { this.onclose?.(); } }; queueMicrotask(() => socket.onmessage({ data: JSON.stringify({ type: 'easyboost.ready' }) })); return socket; } });
  const preparedAudio = transport.prepareAudio(); assert.equal(resumeCount, 1, 'resume starts within the user action');
  const connection = await transport.connect({ ticket: 'x'.repeat(43), url: '/api/v1/voice-tutor/realtime', preparedAudio, onStatus: value => statuses.push(value), onState: value => phases.push(value) });
  await connection.activate({}); assert.match(statuses.at(-1), /подключён/u); assert.equal(context.state, 'running');
  context.state = 'interrupted'; context.onstatechange(); assert.equal(phases.at(-1), 'audio-blocked');
  await connection.resumeAudio(); assert.equal(phases.at(-1), 'listening'); await connection.close({ clean: false });
});

test('audio transport never announces connected when resume leaves the context suspended', async () => {
  let socket; const statuses = [];
  const transport = createBrowserRealtimeTransport({ audioContextFactory: () => ({ state: 'suspended', async resume() {}, close() {} }),
    webSocketFactory: () => { socket = { readyState: 1, send(value) { if (JSON.parse(value).type === 'easyboost.close') this.close(); }, close() { this.onclose?.(); } }; queueMicrotask(() => socket.onmessage({ data: JSON.stringify({ type: 'easyboost.ready' }) })); return socket; } });
  const connection = await transport.connect({ ticket: 'x'.repeat(43), url: '/api/v1/voice-tutor/realtime', onStatus: value => statuses.push(value) });
  await assert.rejects(connection.activate({}), /AUDIO_RESUME_REQUIRED/u);
  assert.equal(statuses.some(value => /подключён/u.test(value)), false);
});

test('conversation barge-in accepts automatic VAD response.done and drops only the interrupted response tail', async () => {
  let socket; const sent = [], failures = [];
  const transport = createBrowserRealtimeTransport({
    audioContextFactory: () => ({ destination: {}, createMediaStreamSource: () => ({ connect() {} }), createScriptProcessor: () => ({ connect() {} }), createGain: () => ({ gain: {}, connect() {} }), close() {} }),
    webSocketFactory: () => { socket = { readyState: 1, send: value => sent.push(JSON.parse(value)), close() { this.onclose?.(); } }; queueMicrotask(() => socket.onmessage({ data: JSON.stringify({ type: 'easyboost.ready' }) })); return socket; },
  });
  const connection = await transport.connect({ ticket: 'x'.repeat(43), url: '/api/v1/voice-tutor/realtime', conversation: true, onFailure: value => failures.push(value) });
  await connection.activate({});
  const emit = event => socket.onmessage({ data: JSON.stringify(event) });
  emit({ type: 'response.created', response_id: 'old-response' });
  emit({ type: 'response.output_item.added', response_id: 'old-response', item: { id: 'old-item', type: 'message', role: 'assistant' } });
  emit({ type: 'input_audio_buffer.speech_started' });
  emit({ type: 'response.output_audio_transcript.delta', response_id: 'old-response', delta: 'queued tail' });
  emit({ type: 'response.done', response_id: 'old-response' });
  emit({ type: 'response.created', response_id: 'next-response' });
  emit({ type: 'response.done', response_id: 'next-response' });
  assert.deepEqual(failures, []);
  assert.equal(sent.some(event => event.type === 'response.cancel'), false, 'server VAD owns automatic cancellation');
  assert.equal(sent.some(event => event.type === 'conversation.item.truncate'), true);
  await connection.close({ clean: false });
});
