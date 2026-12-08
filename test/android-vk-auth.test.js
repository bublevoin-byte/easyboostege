import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, readFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import { availablePort, stopProcess } from '../e2e/browser-server-harness.js';
import { startAndroidFixture, subjects } from '../evidence/04-local-backend.mjs';

const androidPath = '/api/v1/auth/android';
const callbackPath = '/api/v1/auth/vk/callback';
const returnPath = 'https://app-staging.aisy.space/return/android-v1';
const credentialPattern = /^ad1_[A-Za-z0-9_-]{43}$/u;
const opaquePattern = /^[A-Za-z0-9_-]+$/u;

function request(url, { method = 'GET', body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const outgoing = data ? { 'content-type': 'application/json', 'content-length': data.length, ...headers } : headers;
    const req = http.request(url, { method, headers: outgoing }, response => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch {}
        resolve({ status: response.statusCode, headers: response.headers, json, text });
      });
      response.on('error', () => reject(new Error('TEST_RESPONSE_ERROR')));
    });
    req.setTimeout(4000, () => req.destroy(new Error('TEST_LOOPBACK_TIMEOUT')));
    req.on('error', () => reject(new Error('TEST_LOOPBACK_REQUEST_ERROR')));
    req.end(data ?? undefined);
  });
}

function resultCookie(response, name) {
  const raw = (response.headers['set-cookie'] ?? []).map(value => value.split(';', 1)[0]);
  return raw.find(value => value.startsWith(name + '=') && value !== name + '=') ?? null;
}

function get(origin, route, headers) {
  return request(origin + route, { headers });
}

function post(origin, route, body, headers) {
  return request(origin + route, { method: 'POST', body, headers });
}

function privateResponse(response) {
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.headers['referrer-policy'], 'no-referrer');
}

function denied(response) {
  assert.ok(response.status >= 400 && response.status < 500, 'Expected client rejection, status ' + response.status);
  assert.ok(!response.json?.credential, 'Rejection must not issue a credential');
}

function localCallback(value, origin) {
  assert.ok(typeof value === 'string', 'Expected callback URL');
  let url;
  try { url = new URL(value, origin); } catch {}
  assert.ok(url?.origin === origin && url.pathname === callbackPath, 'Expected exact provider callback');
  return url;
}

function returnFragment(response) {
  assert.equal(response.status, 200);
  privateResponse(response);
  assert.match(response.headers['content-type'] ?? '', /^text\/html/iu);
  assert.equal(resultCookie(response, 'eb_token'), null);
  // Report only the structure even when a malformed URL contains secret fragments.
  const match = response.text.match(/href="(https:\/\/app-staging\.aisy\.space\/return\/android-v1#[^"]+)"/u);
  assert.ok(Boolean(match), 'Expected the configured return anchor');
  const raw = match[1].replaceAll('&amp;', '&');
  const url = new URL(raw);
  assert.equal(url.origin + url.pathname, returnPath);
  assert.equal(url.search, '');
  return new URLSearchParams(url.hash.slice(1));
}

function createVerifier() {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

async function createFlow(origin) {
  const { verifier, challenge } = createVerifier();
  const flow = await post(origin, androidPath + '/flows', { challenge });
  assert.equal(flow.status, 201);
  privateResponse(flow);
  assert.equal(resultCookie(flow, 'eb_token'), null);
  assert.equal(resultCookie(flow, 'eb_vk_flow'), null);
  assert.ok(opaquePattern.test(flow.json?.flowId ?? ''), 'Expected an opaque flow ID');
  assert.ok(Number.isSafeInteger(flow.json?.expiresAt) && flow.json.expiresAt > Date.now());
  let start;
  try { start = new URL(flow.json.startUrl, origin); } catch {}
  assert.ok(start?.origin === origin && start.pathname === androidPath + '/start', 'Expected exact browser start');
  assert.deepEqual([...start.searchParams.keys()], ['launch']);
  assert.ok(opaquePattern.test(start.searchParams.get('launch') ?? ''));
  return { flowId: flow.json.flowId, start: start.pathname + start.search, verifier };
}

async function startFlow(origin, flow) {
  const response = await get(origin, flow.start, { accept: 'text/html' });
  assert.equal(response.status, 302);
  privateResponse(response);
  const cookie = resultCookie(response, 'eb_vk_flow');
  assert.ok(Boolean(cookie), 'Expected the browser flow cookie');
  const callback = localCallback(response.headers.location, origin);
  return { callback, cookie };
}

async function approve(origin, flow, beginning) {
  const response = await request(beginning.callback, { headers: { cookie: beginning.cookie } });
  const fragment = returnFragment(response);
  assert.ok(fragment.get('flow') === flow.flowId, 'Returned the native-generated flow');
  assert.ok(opaquePattern.test(fragment.get('ticket') ?? ''), 'Expected a single-use ticket');
  assert.deepEqual([...fragment.keys()].sort(), ['flow', 'ticket']);
  assert.equal(resultCookie(response, 'eb_vk_flow'), null);
  return fragment.get('ticket');
}

function redeem(origin, flow, ticket, verifier = flow.verifier, headers) {
  return post(origin, androidPath + '/redeem', { flowId: flow.flowId, ticket, verifier }, headers);
}

function credential(response) {
  assert.equal(response.status, 201);
  privateResponse(response);
  assert.ok(credentialPattern.test(response.json?.credential ?? ''), 'Expected opaque Android-only session');
  assert.ok(Number.isSafeInteger(response.json?.expiresAt) && response.json.expiresAt > Date.now());
  assert.equal(resultCookie(response, 'eb_token'), null);
  return response.json.credential;
}

function bearer(token, owner) {
  return { authorization: 'Bearer ' + token, ...(owner ? { 'x-easyboost-expected-owner': owner } : {}) };
}

function checkMe(response, subject, active) {
  assert.equal(response.status, 200);
  assert.equal(response.json?.authenticated, true);
  assert.equal(response.json?.username === subject.username, true, 'Expected the server-bound synthetic owner');
  assert.equal(response.json?.active, active);
  assert.equal(response.headers['x-easyboost-response-owner'] === subject.username, true);
  assert.ok(!response.json?.credential);
}

async function browserLogin(origin) {
  const start = await get(origin, '/api/v1/auth/vk/start?response=json');
  assert.equal(start.status, 200);
  const cookie = resultCookie(start, 'eb_vk_flow');
  assert.ok(Boolean(cookie));
  const end = await request(localCallback(start.json.authorizationUrl, origin), { headers: { cookie } });
  assert.equal(end.status, 303);
  assert.equal(end.headers.location, '/');
  const userCookie = resultCookie(end, 'eb_token');
  assert.ok(Boolean(userCookie), 'Browser gets the ordinary cookie session');
  return userCookie;
}

async function fixtureFor(t, { native = true } = {}) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'aisy-android04-backend-'));
  const port = await availablePort();
  let server = await startAndroidFixture({ directory, port, native });
  t.after(async () => { await stopProcess(server.child); });
  return {
    origin: server.origin, dataFile: server.dataFile,
    async use(selector) {
      await stopProcess(server.child);
      server = await startAndroidFixture({ selector, port, directory, native });
    },
  };
}

test('synthetic subjects retain distinct legacy web access across a fixture restart', async t => {
  const fixture = await fixtureFor(t, { native: false });
  const { origin } = fixture;
  const providers = await get(origin, '/api/v1/auth/providers');
  assert.equal(providers.status, 200);
  assert.equal(providers.json?.vk?.enabled, true);
  assert.notEqual(providers.json?.android?.enabled, true);
  const unavailable = await post(origin, androidPath + '/flows', { challenge: createVerifier().challenge });
  assert.ok([404, 503].includes(unavailable.status));
  assert.ok(!unavailable.json?.credential);
  const a = await browserLogin(origin);
  checkMe(await get(origin, '/api/v1/me', { cookie: a }), subjects.A, true);
  await fixture.use('B');
  checkMe(await get(origin, '/api/v1/me', { cookie: a }), subjects.A, true);
  const b = await browserLogin(origin);
  checkMe(await get(origin, '/api/v1/me', { cookie: b }), subjects.B, false);
});

test('loopback VK Android authorization, one-time proofs, account isolation and browser cookie separation', async t => {
  const fixture = await fixtureFor(t);
  const { origin, dataFile } = fixture;
  const providers = await get(origin, '/api/v1/auth/providers');
  assert.equal(providers.status, 200);
  assert.equal(providers.json?.vk?.enabled, true);
  assert.equal(providers.json?.android?.enabled, true);

  // Local provider and Android mutation boundaries are independent from browser CORS.
  for (const headers of [
    { origin: 'https://outside.invalid' }, { origin },
    { cookie: 'fixture=present' }, { 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' },
    { host: 'outside.invalid' }, { 'x-forwarded-host': 'outside.invalid' },
  ]) {
    const rejected = await post(origin, androidPath + '/flows', { challenge: createVerifier().challenge }, headers);
    denied(rejected);
    assert.equal(rejected.headers['access-control-allow-origin'], undefined);
  }

  const a = await createFlow(origin);
  const aStart = await startFlow(origin, a);
  const doubleStart = await get(origin, a.start, { accept: 'text/html' });
  assert.ok(doubleStart.status !== 302, 'Browser start ticket cannot redirect twice');
  const tampered = await request(aStart.callback, { headers: { cookie: 'eb_vk_flow=' + createVerifier().verifier } });
  assert.equal(tampered.status, 303);
  assert.equal(resultCookie(tampered, 'eb_token'), null);

  const aTicket = await approve(origin, a, aStart);
  const repeatedCallback = await request(aStart.callback, { headers: { cookie: aStart.cookie } });
  assert.ok(!repeatedCallback.text.includes(aTicket) && !/[#&]ticket=/u.test(repeatedCallback.text),
    'Repeated callback must not reissue any ticket');
  assert.equal(resultCookie(repeatedCallback, 'eb_token'), null);
  denied(await redeem(origin, a, aTicket, createVerifier().verifier));
  denied(await redeem(origin, a, aTicket, a.verifier, { origin: 'https://outside.invalid' }));
  const competing = await Promise.all([redeem(origin, a, aTicket), redeem(origin, a, aTicket)]);
  assert.equal(competing.filter(response => response.status === 201).length, 1);
  const aCredential = credential(competing.find(response => response.status === 201));
  denied(competing.find(response => response.status !== 201));
  denied(await redeem(origin, a, aTicket));
  const persisted = await readFile(dataFile, 'utf8');
  for (const value of [aCredential, aTicket, a.verifier, new URLSearchParams(a.start.split('?')[1]).get('launch')]) {
    assert.equal(persisted.includes(value), false, 'Raw native authority was persisted');
  }

  const aNativeMe = await get(origin, '/api/v1/me', bearer(aCredential));
  checkMe(aNativeMe, subjects.A, true);
  assert.equal(resultCookie(aNativeMe, 'eb_token'), null);
  assert.equal((await get(origin, '/api/v1/progress', bearer(aCredential, subjects.A.username))).json?.coins, 104);
  assert.equal((await get(origin, '/api/v1/progress', bearer(aCredential))).status, 400);
  assert.equal((await get(origin, '/api/v1/progress', bearer(aCredential, subjects.B.username))).status, 409);

  const aBrowserCookie = await browserLogin(origin);
  checkMe(await get(origin, '/api/v1/me', { cookie: aBrowserCookie }), subjects.A, true);
  const mixedMe = await get(origin, '/api/v1/me', { ...bearer(aCredential), cookie: aBrowserCookie });
  denied(mixedMe);
  for (const headers of [
    { cookie: aBrowserCookie, origin: 'https://outside.invalid' },
    { cookie: aBrowserCookie, origin, 'sec-fetch-site': 'cross-site' },
    { cookie: aBrowserCookie },
  ]) {
    assert.equal((await post(origin, '/api/v1/logout', {}, headers)).status, 403);
  }

  const cancelled = await createFlow(origin);
  const beganCancellation = await startFlow(origin, cancelled);
  beganCancellation.callback.searchParams.delete('code');
  beganCancellation.callback.searchParams.set('error', 'access_denied');
  const cancellation = returnFragment(await request(beganCancellation.callback, { headers: { cookie: beganCancellation.cookie } }));
  assert.ok(cancellation.get('flow') === cancelled.flowId);
  assert.equal(cancellation.get('status'), 'cancelled');
  assert.equal(cancellation.get('ticket'), null);

  const closed = await createFlow(origin);
  denied(await post(origin, androidPath + '/cancel', { flowId: closed.flowId, verifier: createVerifier().verifier }));
  const close = await post(origin, androidPath + '/cancel', { flowId: closed.flowId, verifier: closed.verifier });
  assert.equal(close.status, 200);
  assert.equal(close.json?.cancelled, true);
  assert.notEqual((await get(origin, closed.start, { accept: 'text/html' })).status, 302);

  const closedAfterStart = await createFlow(origin);
  const lateBrowser = await startFlow(origin, closedAfterStart);
  const stopped = await post(origin, androidPath + '/cancel', {
    flowId: closedAfterStart.flowId, verifier: closedAfterStart.verifier,
  });
  assert.equal(stopped.status, 200);
  const lateCallback = await request(lateBrowser.callback, { headers: { cookie: lateBrowser.cookie } });
  assert.ok(!/[#&]ticket=/u.test(lateCallback.text), 'Cancelled flow cannot issue a ticket on a late callback');
  assert.equal(resultCookie(lateCallback, 'eb_token'), null);

  // Keep the same storage and signing key across a process/device-independent account switch.
  await fixture.use('B');
  checkMe(await get(origin, '/api/v1/me', bearer(aCredential)), subjects.A, true);
  const b = await createFlow(origin);
  const bCredential = credential(await redeem(origin, b, await approve(origin, b, await startFlow(origin, b))));
  checkMe(await get(origin, '/api/v1/me', bearer(bCredential)), subjects.B, false);
  const inaccessible = await get(origin, '/api/v1/speaking/learning-report', bearer(bCredential, subjects.B.username));
  assert.equal(inaccessible.status, 403);
  assert.equal(inaccessible.json?.error?.code, 'SUBSCRIPTION_REQUIRED');
  assert.equal((await get(origin, '/api/v1/progress', bearer(bCredential, subjects.B.username))).json?.coins, 204);
  assert.equal((await get(origin, '/api/v1/progress', bearer(bCredential, subjects.A.username))).status, 409);

  const wrongOwner = await post(origin, '/api/v1/logout', {}, bearer(aCredential, subjects.B.username));
  assert.equal(wrongOwner.status, 409);
  checkMe(await get(origin, '/api/v1/me', bearer(aCredential)), subjects.A, true);
  assert.equal((await post(origin, '/api/v1/logout', {}, bearer(aCredential, subjects.A.username))).status, 200);
  assert.equal((await get(origin, '/api/v1/me', bearer(aCredential))).status, 401);
  checkMe(await get(origin, '/api/v1/me', bearer(bCredential)), subjects.B, false);
  checkMe(await get(origin, '/api/v1/me', { cookie: aBrowserCookie }), subjects.A, true);
  assert.equal((await post(origin, '/api/v1/logout', {}, { cookie: aBrowserCookie, origin })).status, 200);
  assert.equal((await get(origin, '/api/v1/me', { cookie: aBrowserCookie })).status, 401);
});

test('Android callback ticket really expires on the controlled provider', { timeout: 55_000 }, async t => {
  const { origin } = await fixtureFor(t);
  const flow = await createFlow(origin);
  const ticket = await approve(origin, flow, await startFlow(origin, flow));
  // The local provider contour uses a 30 second handoff TTL.
  await delay(31_000);
  const expired = await redeem(origin, flow, ticket);
  denied(expired);
  assert.equal(expired.status, 410);
  assert.equal(expired.json?.error?.code, 'ANDROID_FLOW_EXPIRED');
  const anonymous = await get(origin, '/api/v1/me');
  assert.equal(anonymous.status, 401);
  assert.equal(resultCookie(anonymous, 'eb_token'), null);
});

function fixtureEvent(child, stage) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      child.off('message', observe);
      reject(new Error('Fixture did not report ' + stage));
    }, 5000);
    function observe(message) {
      if (message?.stage !== stage) return;
      clearTimeout(timeout);
      child.off('message', observe);
      resolve(message);
    }
    child.on('message', observe);
  });
}

test('the controlled delay holds the serialized old-owner response until after revocation', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'aisy-android04-held-response-'));
  const { child, origin } = await startAndroidFixture({
    port: await availablePort(), directory, progressControl: true,
  });
  t.after(async () => { await stopProcess(child); });
  const a = await createFlow(origin);
  const token = credential(await redeem(origin, a, await approve(origin, a, await startFlow(origin, a))));
  const headers = bearer(token, subjects.A.username);
  const armed = fixtureEvent(child, 'progress-armed');
  child.send({ operation: 'hold-progress' });
  await armed;

  const held = fixtureEvent(child, 'progress-held');
  const old = get(origin, '/api/v1/progress', headers).catch(() => null);
  assert.equal((await held).status, 200);
  assert.equal((await post(origin, '/api/v1/logout', {}, headers)).status, 200);
  assert.equal((await get(origin, '/api/v1/progress', headers)).status, 401);
  const release = fixtureEvent(child, 'progress-released');
  child.send({ operation: 'release-progress' });
  assert.deepEqual(await release, {
    stage: 'progress-released', attempted: true, flushed: true, reason: 'requested',
  });
  const late = await old;
  assert.equal(late?.status, 200);
  assert.equal(late?.json?.coins, 104);
});
