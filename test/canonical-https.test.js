import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import { createCanonicalHttpsRedirect } from '../middleware/canonical-https.js';

async function withApp(run, { isProduction = true, appUrl = 'https://aisy.example', trustProxy = 1 } = {}) {
  const app = express();
  app.set('trust proxy', trustProxy);
  app.use(createCanonicalHttpsRedirect({ isProduction, appUrl }));
  app.use(express.json());
  app.use((req, res) => res.json({ method: req.method, url: req.originalUrl, body: req.body }));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const request = (requestPath = '/', { method = 'GET', headers = {}, body } = {}) => new Promise((resolve, reject) => {
    const outgoing = http.request({
      hostname: '127.0.0.1', port: server.address().port, path: requestPath, method,
      headers: { host: 'aisy.example', ...headers },
    }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => resolve({
        status: response.statusCode, headers: response.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    outgoing.on('error', reject);
    outgoing.end(body);
  });
  try { await run(request); } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test('HTTP visitors redirect to the configured HTTPS origin with the original path and query', async () => {
  await withApp(async (request) => {
    for (const path of ['/', '/privacy.html', '/api/v1/auth/vk/callback?code=opaque%2Fvalue&state=x%2By', '/practice//words?word=hello&word=again']) {
      const response = await request(path, { headers: { 'x-forwarded-proto': 'http' } });
      assert.equal(response.status, 308);
      assert.equal(response.headers.location, `https://aisy.example${path}`);
      assert.match(response.headers['cache-control'], /no-store/u);
    }
  });
});

test('POST uses method-preserving 308 before body parsing or application actions', async () => {
  await withApp(async (request) => {
    const response = await request('/api/v1/progress?source=phone', {
      method: 'POST',
      headers: { 'x-forwarded-proto': 'http', 'content-type': 'application/json' },
      body: '{not parsed over HTTP',
    });
    assert.equal(response.status, 308);
    assert.equal(response.headers.location, 'https://aisy.example/api/v1/progress?source=phone');
    const secureResponse = await request('/api/v1/progress?source=phone', {
      method: 'POST', headers: { 'x-forwarded-proto': 'https', 'content-type': 'application/json' },
      body: '{"answer":"saved"}',
    });
    assert.equal(secureResponse.status, 200);
    assert.deepEqual(JSON.parse(secureResponse.body), {
      method: 'POST', url: '/api/v1/progress?source=phone', body: { answer: 'saved' },
    });
  });
});

test('Host, forwarded Host, double slashes, backslashes and absolute-form URLs cannot replace the configured authority', async () => {
  await withApp(async (request) => {
    const cases = [
      ['/words?q=1', '/words?q=1'],
      ['//attacker.example/words?q=1', '//attacker.example/words?q=1'],
      ['/\\attacker.example/words', '/\\attacker.example/words'],
      ['/%2f%2fattacker.example/words?next=https%3A%2F%2Fother.example', '/%2f%2fattacker.example/words?next=https%3A%2F%2Fother.example'],
      ['http://attacker.example/words?q=1', '/words?q=1'],
    ];
    for (const [requestPath, expectedPath] of cases) {
      const response = await request(requestPath, {
        headers: { host: 'attacker.example', 'x-forwarded-host': 'other.example', 'x-forwarded-proto': 'http' },
      });
      assert.equal(response.status, 308);
      assert.equal(response.headers.location, `https://aisy.example:8443${expectedPath}`);
      assert.equal(new URL(response.headers.location).origin, 'https://aisy.example:8443');
    }
    const invalidTarget = await request('mailto:learner@attacker.example', {
      headers: { 'x-forwarded-proto': 'http' },
    });
    assert.equal(invalidTarget.status, 400); // Rejected by Node's HTTP parser before Express.
    assert.equal(invalidTarget.headers.location, undefined);
  }, { appUrl: 'https://aisy.example:8443/unused-base?ignored=1#ignored' });
});

test('HTTPS edge requests and direct internal HTTP probes do not redirect or loop', async () => {
  await withApp(async (request) => {
    for (const path of ['/', '/health/live', '/health/ready', '/api/v1/me']) {
      for (const headers of [{}, { 'x-forwarded-proto': 'https' }]) {
        const response = await request(path, { headers });
        assert.equal(response.status, 200);
        assert.equal(response.headers.location, undefined);
        assert.equal(JSON.parse(response.body).url, path);
      }
    }
  });
});

test('forwarded protocol requires an Express-trusted socket and a single HTTP protocol', async () => {
  await withApp(async (request) => {
    const response = await request('/', { headers: { 'x-forwarded-proto': 'http' } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.location, undefined);
  }, { trustProxy: false });
  await withApp(async (request) => {
    for (const value of ['', 'https, http', 'http, https', 'ftp', 'httpevil']) {
      const response = await request('/', { headers: { 'x-forwarded-proto': value } });
      assert.equal(response.status, 200);
      assert.equal(response.headers.location, undefined);
    }
  });
});

test('development/test and a configured HTTP origin retain local HTTP behavior', async () => {
  for (const options of [
    { isProduction: false, appUrl: 'https://aisy.example' },
    { isProduction: false, appUrl: 'http://127.0.0.1:3000' },
    { isProduction: true, appUrl: 'http://aisy.example' },
  ]) {
    await withApp(async (request) => {
      const response = await request('/?preview=returning', { headers: { 'x-forwarded-proto': 'http' } });
      assert.equal(response.status, 200);
      assert.equal(response.headers.location, undefined);
    }, options);
  }
});
