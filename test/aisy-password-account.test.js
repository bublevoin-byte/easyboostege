import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import { createAisyPasswordService } from '../security/aisy-password.js';
import { createJsonImportPlan, importJsonData } from '../scripts/import-json.js';
import { createFileRepository } from '../storage/file-repository.js';
import { createPostgresRepository } from '../storage/postgres-repository.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const productionPath = '/api/v1/auth/aisy';
const postgresUrl = process.env.TEST_DATABASE_URL;

async function getAvailablePort() {
  const listener = net.createServer();
  await new Promise((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', resolve);
  });
  const { port } = listener.address();
  await new Promise((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function stopChild(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((resolve) => child.once('exit', resolve));
  child.kill();
  await exited;
}

async function withApplication({ connectionString, enabled = true, vkEnabled = enabled }, run) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-password-test-'));
  const dataFile = path.join(folder, 'data.json');
  const port = await getAvailablePort();
  const origin = 'http://127.0.0.1:' + port;
  const subject = 'account18-' + randomBytes(8).toString('hex');
  const repository = connectionString
    ? createPostgresRepository(connectionString)
    : createFileRepository(dataFile);
  const oldUser = await repository.findOrCreateProviderUser({ provider: 'vk', subject, displayName: 'Учебный профиль' });
  const requestId = randomUUID();
  await repository.createPaymentRequestForUser(requestId, oldUser.username);
  await repository.resolvePaymentRequest(requestId, 'approved', 1, 3);
  const secret = randomBytes(32).toString('hex');
  const staleSid = randomUUID();
  await repository.createSession(staleSid, oldUser.username, Date.now() + 60_000, { verifiedLogin: true });
  const staleCreatedAt = new Date(Date.now() - 16 * 60_000);
  if (connectionString) {
    const client = new pg.Client({ connectionString });
    await client.connect();
    try {
      await client.query('UPDATE sessions SET created_at = $1 WHERE id = $2', [staleCreatedAt, staleSid]);
    } finally {
      await client.end();
    }
  } else {
    const state = JSON.parse(await fs.readFile(dataFile, 'utf8'));
    state.sessions[staleSid].created_at = Number(staleCreatedAt);
    await fs.writeFile(dataFile, JSON.stringify(state));
  }
  const staleCookie = 'eb_token=' + jwt.sign({ u: oldUser.username, sid: staleSid }, secret);
  const legacyCookie = 'eb_token=' + jwt.sign({ u: oldUser.username }, secret);
  const child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: {
      ...process.env,
      NODE_ENV: 'test',
      EASYBOOST_DISABLE_DOTENV: 'true',
      PORT: String(port),
      APP_URL: origin,
      DATABASE_PROVIDER: connectionString ? 'postgres' : 'file',
      DATABASE_URL: connectionString || '',
      DATA_FILE: dataFile,
      JWT_SECRET: secret,
      VK_ID_MODE: vkEnabled ? 'local' : 'disabled',
      VK_ID_LOCAL_SUBJECT: subject,
      VK_ID_REDIRECT_URI: '',
      VK_ANDROID_RETURN_URL: '',
      TELEGRAM_BOT_TOKEN: '',
      ADMIN_TELEGRAM_ID: '',
      AISY_PASSWORD_AUTH_ENABLED: String(enabled),
    },
    stdio: 'ignore',
    windowsHide: true,
  });
  const nativeRequest = (route, method, headers, body) => new Promise((resolve, reject) => {
    const encoded = body === undefined ? undefined : JSON.stringify(body);
    const outgoing = http.request(origin + route, {
      method,
      headers: { ...headers, ...(encoded ? {
        'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(encoded),
      } : {}) },
    }, (response) => {
      const blocks = [];
      response.on('data', (chunk) => blocks.push(chunk));
      response.on('error', reject);
      response.on('end', () => resolve({
        status: response.statusCode,
        headers: new Headers(response.headers),
        json: async () => JSON.parse(Buffer.concat(blocks).toString()),
      }));
    });
    outgoing.on('error', reject);
    outgoing.end(encoded);
  });
  const request = (route, { body, method = body === undefined ? 'GET' : 'POST', headers = {}, browser = true } = {}) => (
    !browser ? nativeRequest(route, method, headers, body) : fetch(origin + route, {
      method,
      redirect: 'manual',
      headers: {
        ...(browser && method !== 'GET' ? { Origin: origin } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  );
  try {
    let ready = false;
    for (let attempt = 0; attempt < 120 && child.exitCode === null; attempt += 1) {
      const response = await request('/health/ready').catch(() => null);
      if (response?.ok) {
        ready = true;
        await response.body?.cancel();
        break;
      }
      await delay(50);
    }
    assert.ok(ready, 'Isolated application must start.');
    await run({ request, oldUser, origin, staleCookie, legacyCookie, port });
  } finally {
    await stopChild(child);
    await repository.deleteUserData(oldUser.username);
    await repository.close();
    await fs.rm(folder, { recursive: true, force: true });
  }
}

function cookie(response, name = 'eb_token') {
  return response.headers.getSetCookie().map((entry) => entry.split(';', 1)[0])
    .filter((entry) => entry.startsWith(name + '=')).join('; ');
}

async function existingVkLogin(request) {
  const start = await request('/api/v1/auth/vk/start');
  assert.equal(start.status, 302);
  const callback = new URL(start.headers.get('location'));
  const session = await request(callback.pathname + callback.search, {
    headers: { Cookie: cookie(start, 'eb_vk_flow') },
  });
  assert.equal(session.status, 303);
  return cookie(session);
}

async function verifyAccountRoutes(fixture) {
  const { request, oldUser, staleCookie, legacyCookie } = fixture;
  const login = 'card18_' + randomBytes(8).toString('hex');
  const password = randomBytes(24).toString('base64url');
  const credentials = { login, password: ' ' + password + ' ' };
  const discover = await request('/api/v1/auth/providers');
  assert.deepEqual((await discover.json()).aisy, { enabled: true, androidEnabled: true });
  const direct = await request(productionPath + '/register', { body: credentials, browser: false });
  assert.equal(direct.status, 403);
  const oldCookie = await existingVkLogin(request);
  const ownerHeaders = { Cookie: oldCookie, 'X-EasyBoost-Expected-Owner': oldUser.username };
  const before = await request('/api/v1/me', { headers: ownerHeaders });
  assert.equal((await before.json()).active, true);
  const mismatch = await request(productionPath + '/link', { body: credentials, headers: {
    ...ownerHeaders, 'X-EasyBoost-Expected-Owner': 'different-learner',
  } });
  assert.equal(mismatch.status, 409);
  assert.equal((await mismatch.json()).error.code, 'OWNER_CHANGED');

  const legacyIdentity = await request('/api/v1/me', { headers: { Cookie: legacyCookie } });
  assert.equal(legacyIdentity.status, 200);
  const refreshedCookie = cookie(legacyIdentity);
  for (const rejectedCookie of [staleCookie, refreshedCookie]) {
    const stale = await request(productionPath + '/link', { body: credentials, headers: {
      ...ownerHeaders, Cookie: rejectedCookie,
    } });
    assert.equal(stale.status, 403);
    assert.equal((await stale.json()).error.code, 'AISY_RECENT_LOGIN_REQUIRED');
  }
  const statusBefore = await request(productionPath + '/link', { headers: ownerHeaders });
  assert.deepEqual(await statusBefore.json(), { enabled: true, linked: false });

  const conflict = await Promise.all([
    request(productionPath + '/link', { body: credentials, headers: ownerHeaders }),
    request(productionPath + '/register', { body: credentials }),
  ]);
  assert.ok(conflict[0].status === 200 || conflict[0].status === 409);
  assert.equal(conflict[1].status, conflict[0].status === 200 ? 409 : 201);
  if (conflict[0].status === 409) {
    const registeredCookie = cookie(conflict[1]);
    const registered = await (await request('/api/v1/me', { headers: { Cookie: registeredCookie } })).json();
    assert.equal(registered.active, false);
    assert.equal(registered.username !== oldUser.username, true);
    const conflictResponse = await request(productionPath + '/link', { body: credentials, headers: ownerHeaders });
    assert.equal(conflictResponse.status, 409);
    assert.equal((await conflictResponse.json()).error.code, 'AISY_LOGIN_UNAVAILABLE');
    const deletion = await request('/api/v1/account', {
      method: 'DELETE', body: { confirmation: 'DELETE', owner: registered.username },
      headers: { Cookie: registeredCookie },
    });
    assert.equal(deletion.status, 200);
    const retried = await request(productionPath + '/link', { body: credentials, headers: ownerHeaders });
    assert.equal(retried.status, 200);
  } else {
    assert.equal(conflict[0].headers.get('x-easyboost-response-owner') === oldUser.username, true);
  }

  const loginResponse = await request(productionPath + '/login', {
    body: { ...credentials, login: login.toUpperCase() },
  });
  assert.equal(loginResponse.status, 200);
  assert.deepEqual(await loginResponse.json(), { authenticated: true });
  const authed = cookie(loginResponse);
  const existing = await (await request('/api/v1/me', { headers: { Cookie: authed } })).json();
  assert.equal(existing.username === oldUser.username, true);
  assert.equal(existing.active, true);
  assert.equal(existing.role, 'student');
  const bound = await request(productionPath + '/link', { headers: ownerHeaders });
  assert.equal(bound.headers.get('x-easyboost-response-owner') === oldUser.username, true);
  assert.deepEqual(await bound.json(), { enabled: true, linked: true });

  const rejected = await request(productionPath + '/login', { body: { login, password } });
  assert.equal(rejected.status, 401);
  assert.equal((await rejected.json()).error.code, 'AISY_INVALID_CREDENTIALS');
  const exported = await request('/api/v1/account/export', { headers: ownerHeaders });
  const dump = await exported.json();
  assert.equal(dump.account.aisy_login === login, true);
  assert.equal(/scrypt|password_hash/u.test(JSON.stringify(dump)), false);

  const nativeResponse = await request(productionPath + '/android/login', { body: credentials, browser: false });
  assert.equal(nativeResponse.status, 200);
  const native = await nativeResponse.json();
  assert.equal(typeof native.credential === 'string' && native.credential.startsWith('ad1_'), true);
  assert.ok(native.expiresAt > Date.now());
  assert.equal(nativeResponse.headers.get('set-cookie'), null);
  const nativeMe = await request('/api/v1/me', {
    browser: false, headers: { Authorization: 'Bearer ' + native.credential },
  });
  assert.equal(nativeMe.status, 200);
  assert.equal((await nativeMe.json()).username === oldUser.username, true);

  const removed = await request('/api/v1/account', {
    method: 'DELETE', body: { confirmation: 'DELETE', owner: oldUser.username }, headers: ownerHeaders,
  });
  assert.equal(removed.status, 200);
  const invalidated = await request(productionPath + '/login', { body: credentials });
  assert.equal(invalidated.status, 401);
}

test('Aisy password HTTP contract preserves a VK learner and handles conflicts on File', async () => {
  await withApplication({}, verifyAccountRoutes);
});

test('Aisy password HTTP contract preserves a VK learner and handles conflicts on PostgreSQL', {
  skip: !postgresUrl,
}, async () => {
  await withApplication({ connectionString: postgresUrl }, verifyAccountRoutes);
});

test('Aisy password gate is disabled by default and preserves VK provider discovery', async () => {
  await withApplication({ enabled: false }, async ({ request }) => {
    assert.deepEqual(await (await request('/api/v1/auth/providers')).json(), { vk: { enabled: false } });
    const denied = await request(productionPath + '/login', { body: {} });
    assert.equal(denied.status, 503);
    assert.equal((await denied.json()).error.code, 'AISY_AUTH_UNAVAILABLE');
    assert.equal(denied.headers.get('set-cookie'), null);
  });
});

test('standalone password mode accepts only its configured direct loopback listener', async () => {
  await withApplication({ vkEnabled: false }, async ({ request, origin, port }) => {
    const discovery = await request('/api/v1/auth/providers');
    assert.deepEqual(await discovery.json(), { vk: { enabled: false }, aisy: { enabled: true, androidEnabled: true } });
    const wrongHost = await request('/api/v1/auth/providers', {
      browser: false, headers: { Host: 'localhost:' + port },
    });
    assert.equal(wrongHost.status, 404);
    const forwarded = await request('/api/v1/auth/providers', {
      browser: false, headers: { 'X-Forwarded-Host': new URL(origin).host },
    });
    assert.equal(forwarded.status, 404);

    const otherIPv4 = Object.values(os.networkInterfaces()).flat().find((address) =>
      address && !address.internal && address.family === 'IPv4');
    if (otherIPv4) {
      const connected = await new Promise((resolve) => {
        const socket = net.createConnection({ host: otherIPv4.address, port });
        socket.setTimeout(1_000);
        socket.once('connect', () => { socket.destroy(); resolve(true); });
        socket.once('error', () => resolve(false));
        socket.once('timeout', () => { socket.destroy(); resolve(false); });
      });
      assert.equal(connected, false, 'The same local server port must not accept connections on a non-loopback interface.');
    }

    const credentials = { login: 'student_' + randomBytes(8).toString('hex'), password: randomBytes(20).toString('hex') };
    const register = await request(productionPath + '/register', { body: credentials });
    assert.equal(register.status, 201);
    const learner = await (await request('/api/v1/me', { headers: { Cookie: cookie(register) } })).json();
    assert.equal(learner.authenticated, true);
    assert.equal(learner.role, 'student');
    assert.equal(learner.active, false);
  });
});

async function importedFileSnapshot() {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-import-source-'));
  const filename = path.join(folder, 'data.json');
  const file = createFileRepository(filename);
  const suffix = randomBytes(8).toString('hex');
  const standalone = { login: 'student_' + suffix, password: randomBytes(20).toString('hex') };
  const attached = { login: 'linked_' + suffix, password: randomBytes(20).toString('hex') };
  const hashes = createAisyPasswordService();
  try {
    const registered = await file.registerAisyPasswordUser({
      login: standalone.login, passwordHash: await hashes.hash(standalone.password),
    });
    const old = await file.findOrCreateProviderUser({ provider: 'vk', subject: suffix, displayName: 'Импортируемый' });
    const sid = randomUUID();
    await file.createSession(sid, old.username, Date.now() + 60_000, { verifiedLogin: true });
    const added = await file.linkAisyPasswordCredential({
      username: old.username, sessionId: sid, login: attached.login,
      passwordHash: await hashes.hash(attached.password), recentAfter: Date.now() - 60_000,
    });
    assert.equal(added, 'linked');
    return {
      data: JSON.parse(await fs.readFile(filename, 'utf8')),
      linkedOwner: old.username,
      standaloneOwner: registered.username,
      standalone,
      attached,
    };
  } finally {
    await file.close();
    await fs.rm(folder, { recursive: true, force: true });
  }
}

test('File import plans both new and linked learners and rejects ambiguous credentials', async () => {
  const { data } = await importedFileSnapshot();
  const report = createJsonImportPlan(data).report;
  assert.equal(report.users, 2);
  assert.equal(report.learnerIdentities, 1);
  assert.equal(report.aisyPasswordCredentials, 2);
  assert.equal(JSON.stringify(report).includes(data.aisy_password_credentials[0].password_hash), false);
  const duplicate = structuredClone(data);
  duplicate.aisy_password_credentials[1].login = duplicate.aisy_password_credentials[0].login;
  assert.throws(() => createJsonImportPlan(duplicate), /IMPORT_AISY_PASSWORD_CREDENTIAL_CONFLICT/u);
  const unknownOwner = structuredClone(data);
  unknownOwner.aisy_password_credentials[0].username = 'missing-user';
  assert.throws(() => createJsonImportPlan(unknownOwner), /IMPORT_AISY_PASSWORD_CREDENTIAL_INVALID/u);
});

test('PostgreSQL import retains password login of both kinds and rolls back a credential conflict', {
  skip: !postgresUrl,
}, async () => {
  const { data, linkedOwner, standaloneOwner, standalone, attached } = await importedFileSnapshot();
  const client = new pg.Client({ connectionString: postgresUrl });
  const repository = createPostgresRepository(postgresUrl);
  const conflictOwner = 'learner_' + randomBytes(8).toString('hex');
  try {
    await client.connect();
    const report = await importJsonData(data, { client });
    assert.equal(report.aisyPasswordCredentials, 2);
    await withApplication({ connectionString: postgresUrl, vkEnabled: false }, async ({ request }) => {
      for (const [credentials, owner] of [[standalone, standaloneOwner], [attached, linkedOwner]]) {
        const login = await request(productionPath + '/login', { body: credentials });
        assert.equal(login.status, 200);
        const learner = await (await request('/api/v1/me', { headers: { Cookie: cookie(login) } })).json();
        assert.equal(learner.username === owner, true);
      }
    });
    const conflict = {
      users: { [conflictOwner]: data.users[standaloneOwner] },
      aisy_password_credentials: [{ ...data.aisy_password_credentials[0], username: conflictOwner }],
    };
    await assert.rejects(importJsonData(conflict, { client }), /IMPORT_AISY_PASSWORD_CREDENTIAL_CONFLICT/u);
    assert.equal(await repository.getUser(conflictOwner), null);
  } finally {
    await repository.deleteUserData(linkedOwner);
    await repository.deleteUserData(standaloneOwner);
    await repository.deleteUserData(conflictOwner);
    await repository.close();
    await client.end();
  }
});
