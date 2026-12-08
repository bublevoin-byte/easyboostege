import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { createAsyaConversationRoutes } from '../routes/asya-conversation.js';
import { createVoiceTutorRealtimeProxy } from '../voice-tutor/realtime-proxy.js';
import { asyaStrictSessionActive } from '../voice-tutor/conversation.js';
import { createFileRepository } from '../storage/file-repository.js';

const LIMITS = { dailySeconds: 600, monthlySeconds: 7200, sessionSeconds: 300 };
const message = (socket, predicate) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => { socket.off('message', read); reject(new Error('fake-provider event timed out')); }, 2000);
  function read(data) { const event = JSON.parse(data.toString()); if (predicate(event)) { clearTimeout(timer); socket.off('message', read); resolve(event); } }
  socket.on('message', read);
});

async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'asya-conversation-'));
  const dataFile = path.join(directory, 'data.json');
  const db = createFileRepository(dataFile);
  const username = await db.createTelegramUser(78884, 'Conversation');
  await db.grantDays(78884, 30, 'Conversation');
  await db.setEntitlement(username, 'voice_tutor', { startsAt: new Date(Date.now() - 1000), endsAt: new Date(Date.now() + 86400000) });
  await db.setPrivacyConsent(username, { text_processing: true, voice_processing: true, policy_version: 'current' });
  const policy = { enabled: true, costKillSwitch: false };
  let strict = false;
  const authentication = {
    auth(req, res, next) { req.user = username; next(); },
    async authenticateRequest() { return { username }; },
  };
  const providerServer = http.createServer(), providerWss = new WebSocketServer({ server: providerServer });
  const providerConnections = [], providerUpdates = [];
  providerWss.on('connection', socket => {
    providerConnections.push(socket);
    socket.on('message', data => { const event = JSON.parse(data.toString()); if (event.type === 'session.update') { providerUpdates.push(event); socket.send(JSON.stringify({ type: 'session.updated' })); } });
  });
  await new Promise(resolve => providerServer.listen(0, '127.0.0.1', resolve));
  const proxy = createVoiceTutorRealtimeProxy({
    authentication, db, apiKey: 'fake-only', model: 'grok-voice-think-fast-2.0', voice: 'ara',
    providerEndpoint: `ws://127.0.0.1:${providerServer.address().port}/v1/realtime`, allowInsecureProvider: true,
    policy: () => policy, authorize: async () => true, authorizeConversation: async () => !strict,
    authorizeConversationText: async () => (await db.getPrivacyConsent(username)).text_processing,
    resolveCapsule: () => { throw new Error('General conversation must not rebuild a capsule'); },
  });
  const app = express(); app.use(express.json());
  const wrapped = { ...db, getCurrentAdaptiveDiagnostic: async () => strict ? { status: 'active', expires_at: new Date(Date.now() + 10000).toISOString() } : null };
  app.use(createAsyaConversationRoutes({ authentication, db: wrapped, limits: LIMITS, configured: true, policy: () => policy,
    privacyPolicyVersion: 'current', stopSession: (...args) => proxy.stopSession(...args) }));
  app.use((error, req, res, _next) => res.status(500).json({ error: { code: error.code || error.message } }));
  const server = http.createServer(app); proxy.attach(server);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await proxy.close(); await new Promise(resolve => server.close(resolve));
    await new Promise(resolve => providerWss.close(resolve)); await new Promise(resolve => providerServer.close(resolve));
    await fs.rm(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  async function request(url, body, key = 'asya-test-key-001', owner = username) {
    const response = await fetch(base + '/api/v1/asya' + url, { method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', 'X-EasyBoost-Expected-Owner': owner, 'Idempotency-Key': key },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, data: await response.json() };
  }
  return { request, db, dataFile, username, policy, providerConnections, providerUpdates, strict: value => { strict = value; },
    socket: result => new WebSocket(base.replace('http:', 'ws:') + result.realtime.proxy_url, [`easyboost-voice-ticket.${result.realtime.ticket}`]) };
}

test('Asya capability distinguishes gates before reservation and checks current owner, consent and cross-tab strict state', async t => {
  const f = await fixture(t);
  assert.equal((await f.request('/capability')).data.available, true);
  f.policy.enabled = false;
  assert.equal((await f.request('/capability')).data.reasons[0].code, 'VOICE_TUTOR_DISABLED');
  assert.equal((await f.request('/sessions', {})).status, 409);
  f.policy.enabled = true;
  await f.db.setPrivacyConsent(f.username, { text_processing: false, voice_processing: true, policy_version: 'stale' });
  assert.equal((await f.request('/sessions', {})).data.error.code, 'PRIVACY_CONSENT_REQUIRED');
  assert.equal((await f.request('/capability', null, 'unused-key', 'another-account')).data.error.code, 'OWNER_CHANGED');
  f.strict(true);
  assert.equal((await f.request('/sessions', {})).data.error.code, 'ASYA_STRICT_SESSION_ACTIVE');
  const stored = JSON.parse(await fs.readFile(f.dataFile, 'utf8'));
  assert.equal(stored.voice_tutor_sessions.length, 0);
  assert.equal(f.providerConnections.length, 0);
});

test('real Asya route and proxy support multi-turn conversation with no fake attempt, transcript persistence or learning evidence', async t => {
  const f = await fixture(t);
  const created = await f.request('/sessions', {});
  assert.equal(created.status, 201);
  const sessionId = created.data.session.id;
  const repeat = await f.request('/sessions', {});
  assert.equal(repeat.data.session.id, sessionId, 'unknown result replay keeps one reservation');
  const browser = f.socket(repeat.data);
  await message(browser, e => e.type === 'easyboost.ready');
  const provider = f.providerConnections[0];
  assert.deepEqual(f.providerUpdates[0].session.tools, []);
  assert.match(f.providerUpdates[0].session.instructions, /not a graded attempt/u);
  for (let turn = 1; turn <= 2; turn++) {
    const incoming = message(provider, e => e.type === 'conversation.item.create');
    browser.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: `private learner turn ${turn}` }] } }));
    browser.send(JSON.stringify({ type: 'response.create' }));
    assert.equal((await incoming).item.content[0].text, `private learner turn ${turn}`);
    const caption = message(browser, e => e.type === 'response.output_audio_transcript.delta');
    for (const event of [
      { type: 'response.created', response: { id: `response-${turn}` } },
      { type: 'response.output_item.added', response_id: `response-${turn}`, item: { id: `item-${turn}`, type: 'message', role: 'assistant' } },
      { type: 'response.output_audio_transcript.delta', response_id: `response-${turn}`, delta: `private assistant turn ${turn}` },
      { type: 'response.output_audio.delta', response_id: `response-${turn}`, delta: Buffer.alloc(4800).toString('base64') },
      { type: 'response.done', response: { id: `response-${turn}` } },
    ]) provider.send(JSON.stringify(event));
    assert.equal((await caption).delta, `private assistant turn ${turn}`);
  }
  const closed = new Promise(resolve => browser.once('close', resolve));
  browser.send(JSON.stringify({ type: 'easyboost.close' })); await closed;
  assert.equal((await f.request(`/sessions/${sessionId}/finish`, {})).status, 200);
  const row = await f.db.getVoiceTutorSession(f.username, sessionId);
  assert.equal(row.session_kind, 'conversation'); assert.equal(row.prompt_version, 'asya-conversation-v1');
  assert.equal(row.capsule, null); assert.equal(row.pedagogical_state, null); assert.equal(row.outcome, null);
  assert.equal(row.status, 'completed'); assert.equal(row.billable_seconds, 1);
  const persisted = await fs.readFile(f.dataFile, 'utf8');
  assert.doesNotMatch(persisted, /private learner|private assistant/u);
  const state = JSON.parse(persisted);
  assert.equal(state.module_attempts.length, 0); assert.equal(state.voice_tutor_recoveries.length, 0);
});

test('conversation reservation shares quota, rejects context injection and releases unused minutes', async t => {
  const f = await fixture(t);
  assert.equal((await f.request('/sessions', { capsule: { fake: true } })).status, 400);
  const first = await f.request('/sessions', {});
  assert.equal((await f.request('/sessions', {}, 'asya-second-key')).data.error.code, 'VOICE_TUTOR_SESSION_ACTIVE');
  await assert.rejects(f.db.reserveVoiceTutorSession(f.username, { id: crypto.randomUUID(), idempotencyKey: 'checked-error-other-key', limits: LIMITS }), { code: 'VOICE_TUTOR_SESSION_ACTIVE' });
  await f.request(`/sessions/${first.data.session.id}/finish`, {});
  const row = await f.db.getVoiceTutorSession(f.username, first.data.session.id);
  assert.equal(row.billable_seconds, 0); assert.equal((await f.request('/capability')).data.voice_tutor.daily_remaining_seconds, 600);
});

test('active conversation closes if strict assessment starts in another tab', async t => {
  const f = await fixture(t);
  const created = await f.request('/sessions', {}), browser = f.socket(created.data);
  await message(browser, e => e.type === 'easyboost.ready');
  const closed = new Promise(resolve => browser.once('close', resolve));
  f.strict(true); await closed;
  assert.equal((await f.db.getVoiceTutorSession(f.username, created.data.session.id)).proxy_finalization_reason, 'authorization_revoked');
  assert.equal(await asyaStrictSessionActive({ getCurrentAdaptiveDiagnostic: async () => ({ status: 'active', expires_at: '2000-01-01' }), getCurrentEgeMockAttempt: async () => null }, 'owner'), false);
});

test('typed frames require current text consent and stop forwarding immediately after consent revocation', async t => {
  const f = await fixture(t);
  const created = await f.request('/sessions', {}), browser = f.socket(created.data);
  await message(browser, e => e.type === 'easyboost.ready');
  const forwarded = [];
  f.providerConnections[0].on('message', data => forwarded.push(JSON.parse(data.toString())));
  await f.db.setPrivacyConsent(f.username, { text_processing: false, voice_processing: true, policy_version: 'current' });
  const closed = new Promise(resolve => browser.once('close', resolve));
  browser.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'must not be sent' }] } }));
  browser.send(JSON.stringify({ type: 'response.create' }));
  await closed;
  assert.equal(forwarded.length, 0);
  assert.equal((await f.db.getVoiceTutorSession(f.username, created.data.session.id)).proxy_finalization_reason, 'text_consent_revoked');
  assert.equal((await f.request('/capability')).data.text_allowed, false);
});

test('provider tool calls cannot turn a conversation into a graded attempt', async t => {
  const f = await fixture(t);
  const created = await f.request('/sessions', {}), browser = f.socket(created.data);
  await message(browser, e => e.type === 'easyboost.ready');
  const closed = new Promise(resolve => browser.once('close', resolve));
  f.providerConnections[0].send(JSON.stringify({ type: 'response.output_item.added', response_id: 'tool-response', item: { id: 'tool-item', type: 'function_call', name: 'advance_pedagogy', call_id: 'illegal-call' } }));
  await closed;
  const session = await f.db.getVoiceTutorSession(f.username, created.data.session.id);
  assert.equal(session.proxy_finalization_reason, 'conversation_tool_rejected');
  assert.equal(session.pedagogical_state, null); assert.equal(session.outcome, null);
});

test('parallel identical starts retain one reservation and return bounded recovery outcomes', async t => {
  const f = await fixture(t);
  const results = await Promise.all([f.request('/sessions', {}), f.request('/sessions', {})]);
  assert.equal(results.every(result => [200, 201, 409].includes(result.status)), true);
  const stored = JSON.parse(await fs.readFile(f.dataFile, 'utf8'));
  assert.equal(stored.voice_tutor_sessions.length, 1);
});
