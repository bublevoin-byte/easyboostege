import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createFileRepository } from '../storage/file-repository.js';
import { createPostgresRepository } from '../storage/postgres-repository.js';

const ESTIMATE = 'speaking-text-estimate-v1';
const LEGACY = 'speaking-transcript-feedback-v1';

async function assertVersionCompatibility(repository, username, status) {
  const input = { taskType: 2, assignment: { ad: 'Synthetic course', points: ['cost', 'place', 'time', 'equipment'] },
    transcript: 'How much is the course? Where is it? When does it start? What equipment is available?' };
  const fingerprint = crypto.randomBytes(32).toString('hex');
  const originalAt = new Date('2026-09-22T10:00:00.000Z');
  const retryAt = new Date('2026-09-22T10:10:00.000Z');
  const original = await repository.claimSpeakingEvaluation(username, input, ESTIMATE, fingerprint,
    { now: originalAt, supportedPromptVersions: [LEGACY, ESTIMATE] });
  assert.equal(original.created, true);
  if (status === 'failed') await repository.finishSpeakingAttempt(original.attempt.id,
    { status: 'failed', errorCode: 'AI_NOT_CONFIGURED' }, { claimGeneration: 1 });

  const refused = await repository.claimSpeakingEvaluation(username, input, LEGACY, fingerprint,
    { now: retryAt, supportedPromptVersions: [LEGACY] });
  assert.equal(refused.created, false);
  assert.equal(refused.attempt.id, original.attempt.id);
  assert.equal(refused.attempt.status, status);
  assert.equal(Number(refused.attempt.evaluation_claim_generation), 1);
  assert.equal(new Date(refused.attempt.evaluation_claimed_at).getTime(), originalAt.getTime());
  assert.equal(refused.attempt.prompt_version, ESTIMATE);

  const [oldClient, modernClient] = await Promise.all([
    repository.claimSpeakingEvaluation(username, input, LEGACY, fingerprint,
      { now: retryAt, supportedPromptVersions: [LEGACY] }),
    repository.claimSpeakingEvaluation(username, input, ESTIMATE, fingerprint,
      { now: retryAt, supportedPromptVersions: [LEGACY, ESTIMATE] }),
  ]);
  assert.equal(oldClient.created, false, 'the unsupported worker never acquires even during concurrent recovery');
  assert.equal(modernClient.created, true);
  assert.equal(modernClient.attempt.id, original.attempt.id);
  assert.equal(modernClient.attempt.prompt_version, ESTIMATE);
  assert.equal(Number(modernClient.attempt.evaluation_claim_generation), 2);
  const saved = await repository.getSpeakingEvaluationClaim(username, fingerprint);
  assert.equal(saved.status, 'pending');
  assert.equal(saved.prompt_version, ESTIMATE);
  assert.equal(Number(saved.evaluation_claim_generation), 2);
}

for (const status of ['pending', 'failed']) {
  test(`file claim keeps an incompatible ${status} estimate unchanged and permits one compatible recovery`, async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'speaking-estimate-claim-'));
    const repository = createFileRepository(path.join(directory, 'data.json'));
    try {
      const username = await repository.createTelegramUser(9_820_001, 'Estimate Claim File');
      await assertVersionCompatibility(repository, username, status);
    } finally {
      await repository.close();
      await fs.rm(directory, { recursive: true, force: true });
    }
  });

  test(`PostgreSQL claim keeps an incompatible ${status} estimate unchanged and permits one compatible recovery`,
    { skip: !process.env.TEST_DATABASE_URL }, async () => {
      const repository = createPostgresRepository(process.env.TEST_DATABASE_URL);
      let username;
      try {
        username = await repository.createTelegramUser(1_600_000_000 + crypto.randomInt(1, 100_000_000), 'Estimate Claim PG');
        await assertVersionCompatibility(repository, username, status);
      } finally {
        if (username) await repository.deleteUserData(username);
        await repository.close();
      }
    });
}
