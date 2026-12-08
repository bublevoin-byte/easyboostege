import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import { createFileRepository } from '../storage/file-repository.js';
import { createReadingRoutes } from '../routes/reading.js';
import { createProgressRoutes } from '../routes/progress.js';
import { READING_TASK10_SETS } from '../public/content/reading/task10-v1.js';
import { READING_TASK11_SETS } from '../public/content/reading/task11-v1.js';
import { READING_TASK12_18_SETS } from '../public/content/reading/task12-18-v1.js';
import { assertFullReadingCommitContract } from './support/reading-full-commit-contract.js';
import { readingFullSectionFixture } from './support/reading-report-contract.js';
import { compileOpenApiSchema } from './support/openapi-schema-evaluator.js';

const SETS = { task10: READING_TASK10_SETS[0], task11: READING_TASK11_SETS[0], task12_18: READING_TASK12_18_SETS[0] };

async function withReadingRepository(run) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-reading-full-commit-'));
  const repository = createFileRepository(path.join(directory, 'data.json'));
  try {
    const owner = await repository.createTelegramUser(83101, 'Reading commitment owner');
    const other = await repository.createTelegramUser(83102, 'Other Reading account');
    await repository.grantDays(83101, 30, owner);
    await run({ repository, owner, other });
  } finally {
    await repository.close();
    await fs.rm(directory, { recursive: true, force: true });
  }
}

test('file Reading full commitment is atomic and first-wins across replays and progress writes', async () => {
  await withReadingRepository(({ repository, owner, other }) => (
    assertFullReadingCommitContract(assert, repository, owner, other, SETS)
  ));
});

test('Reading full submission is an authenticated owner-bound receipt and protects legacy progress writes', async () => {
  await withReadingRepository(async ({ repository, owner, other }) => {
    const app = express();
    app.use(express.json());
    const authentication = {
      auth(req, res, next) {
        req.user = req.get('x-test-user');
        return req.user ? next() : res.status(401).json({ error: { code: 'UNAUTHORIZED' } });
      },
    };
    app.use(createReadingRoutes({ authentication, db: repository }));
    app.use(createProgressRoutes({ authentication, db: repository }));
    app.use((error, req, res, next) => res.status(500).json({ error: { code: error.message } }));
    const server = http.createServer(app);
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const request = (route, body, options = {}) => fetch('http://127.0.0.1:' + server.address().port + route, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'X-Test-User': options.user ?? owner, 'X-EasyBoost-Expected-Owner': options.expected ?? owner,
        'Content-Type': 'application/json', ...options.headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const route = '/api/v1/reading/full-submissions';
    const fixture = readingFullSectionFixture(SETS, { incomplete: false });
    const body = { attempts: fixture.slices };
    try {
      assert.equal((await request(route, body, { user: '' })).status, 401);
      assert.equal((await request(route, body, { expected: other })).status, 409);
      assert.equal((await request(route, body, { user: other, expected: other })).status, 403);
      assert.equal((await request(route + '?scope=base', body)).status, 400);
      assert.equal((await request(route, { attempts: fixture.slices.slice(0, 1) })).status, 400);
      assert.equal((await request(route, { ...body, oversized: 'a'.repeat(8192) })).status, 413);
      for (const invalid of [
        { ...fixture.slices[1], score: 9 },
        { ...fixture.slices[1], adaptiveExecutionClaim: 'a'.repeat(43) },
        { ...fixture.slices[1], metadata: { ...fixture.slices[1].metadata, readingIncomplete: true } },
      ]) assert.equal((await request(route, { attempts: [fixture.slices[0], invalid] })).status, 400);
      const noExpectedOwner = await fetch('http://127.0.0.1:' + server.address().port + route, {
        method: 'POST', headers: { 'X-Test-User': owner, Authorization: 'Bearer test', 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      assert.equal(noExpectedOwner.status, 400);
      assert.equal((await noExpectedOwner.json()).error.code, 'EXPECTED_OWNER_REQUIRED');
      assert.deepEqual(await repository.getReadingCompletedAttempts(owner), []);

      const sent = await request(route, body);
      assert.equal(sent.status, 201);
      assert.equal(sent.headers.get('X-EasyBoost-Response-Owner'), owner);
      assert.equal(sent.headers.get('Cache-Control'), 'no-store');
      const receipt = await sent.json();
      const specification = await fs.readFile(new URL('../docs/openapi.yaml', import.meta.url), 'utf8');
      const validate = compileOpenApiSchema(specification, 'ReadingFullSubmissionReceipt');
      assert.equal(validate(receipt), true, JSON.stringify(validate.errors));
      assert.equal(receipt.duplicate, false);
      assert.equal(receipt.conflict, false);
      assert.equal(receipt.readingFullProgress.completedSections, 1);
      assert.deepEqual(receipt.work.sets.map(({ answers }) => answers), fixture.answers);
      const again = await request(route, body);
      assert.equal(again.status, 200);
      assert.deepEqual(await again.json(), { ...receipt, duplicate: true });

      const legacyDuplicate = await request('/api/v1/module-attempts', { ...fixture.slices[0], owner });
      assert.equal(legacyDuplicate.status, 409);
      assert.equal((await legacyDuplicate.json()).error.code, 'READING_ATOMIC_SUBMISSION_REQUIRED');
      assert.equal((await request('/api/v1/module-attempts', { ...fixture.slices[0], owner,
        adaptiveExecutionClaim: 'a'.repeat(43) })).status, 400);
      assert.equal((await request('/api/v1/progress/modules', { owner, modules: {
        readingFullProgress: { version: 1, completedSections: 99 }, readingPilot: { completedSets: 5 },
      } })).status, 200);
      const current = await (await request('/api/v1/progress')).json();
      assert.deepEqual(current.readingFullProgress, receipt.readingFullProgress);
      assert.deepEqual(current.readingPilot, { completedSets: 5 });
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
