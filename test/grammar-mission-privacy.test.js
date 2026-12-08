import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createFileRepository } from '../storage/file-repository.js';
import { createGrammarMissionService } from '../services/grammar-missions.js';
import { grammarMissionFixture } from './support/grammar-mission-repository-contract.js';

const RETENTION_MS = 90 * 24 * 60 * 60 * 1_000;
const digestKey = 'grammar-privacy-test-key-with-stable-length';
const projectDirectory = fileURLToPath(new URL('..', import.meta.url));
const serverPath = fileURLToPath(new URL('../server.js', import.meta.url));

async function availablePort() {
  const listener = net.createServer();
  await new Promise((resolve, reject) => listener.once('error', reject)
    .listen(0, '127.0.0.1', resolve));
  const port = listener.address().port;
  await new Promise((resolve) => listener.close(resolve));
  return port;
}

async function waitForExit(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) return true;
  return new Promise((resolve) => {
    const timer = setTimeout(() => { child.off('exit', onExit); resolve(false); }, timeoutMs);
    const onExit = () => { clearTimeout(timer); resolve(true); };
    child.once('exit', onExit);
  });
}

async function withFile(run) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'grammar-privacy-'));
  const file = path.join(directory, 'data.json');
  let clock = 1_000_000;
  const repository = createFileRepository(file, {
    grammarMissionDigestKey: digestKey, grammarMissionNow: () => clock,
  });
  try { await run({ repository, file, setClock: (value) => { clock = value; } }); }
  finally {
    await repository.close();
    await fs.rm(directory, { recursive: true, force: true });
  }
}

test('file retention cuts off raw reads/export at 90 days, physically purges, and preserves replay', async () => {
  await withFile(async ({ repository, file, setClock }) => {
    const owner = await repository.createTelegramUser(910034, 'Privacy owner');
    const fixture = grammarMissionFixture(341);
    await repository.issueGrammarMission(owner, fixture);
    const receipt = await repository.completeGrammarMission(owner, fixture.envelope,
      { resolveItem: fixture.resolveItem });
    const cutoff = receipt.acceptedAt + RETENTION_MS;
    setClock(cutoff - 1);
    assert.equal((await repository.getGrammarMissionDetail(owner, receipt.missionId)).detail.answers.length, 4);
    const before = await repository.exportUserData(owner);
    assert.equal(before.grammar_missions[0].detail.answers.length, 4);
    assert.equal(before.grammar_missions[0].manifest.serverToken, undefined);
    assert.equal(before.grammar_missions[0].receipt.payloadDigest, undefined);
    assert.equal(before.grammar_missions[0].receipt.completionId, undefined);
    assert.deepEqual(await repository.purgeExpiredGrammarMissionDetails({ now: cutoff - 1 }),
      { deletedDetails: 0 });

    setClock(cutoff);
    assert.equal((await repository.getGrammarMissionDetail(owner, receipt.missionId)).detail, null);
    assert.equal((await repository.exportUserData(owner)).grammar_missions[0].detail, null);
    assert.deepEqual(await repository.purgeExpiredGrammarMissionDetails({ now: cutoff, limit: 1 }),
      { deletedDetails: 1 });
    const disk = JSON.parse(await fs.readFile(file, 'utf8'));
    assert.equal(disk.grammar_missions[0].detail, null);
    assert.equal(JSON.stringify(disk.grammar_missions).includes('rawAnswer'), false);
    assert.deepEqual(await repository.completeGrammarMission(owner, fixture.envelope,
      { resolveItem: fixture.resolveItem }), receipt);
    await assert.rejects(repository.completeGrammarMission(owner, {
      ...fixture.envelope, answers: fixture.envelope.answers.map((answer, index) => index
        ? answer : { ...answer, rawAnswer: 'wrong', selectedOptionId: 'wrong' }),
    }, { resolveItem: fixture.resolveItem }), { code: 'PAYLOAD_CONFLICT' });
    assert.equal((await repository.getGrammarMissionFacts(owner)).participation.length, 1);
    await repository.deleteUserData(owner);
    assert.equal((await repository.getUser(owner)), null);
    assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).grammar_missions.length, 0);
  });
});

test('help before any answer survives purge, while unknown local history remains unknown', async () => {
  await withFile(async ({ repository, setClock }) => {
    const owner = await repository.createTelegramUser(910035, 'Help owner');
    const fixture = grammarMissionFixture(342);
    await repository.issueGrammarMission(owner, fixture);
    const event = { eventId: '30000000-0000-4000-8000-000000000034', kind: 'rule',
      questionInstanceId: fixture.envelope.answers[0].questionInstanceId };
    const receipt = await repository.completeGrammarMission(owner, {
      ...fixture.envelope, terminalReason: 'partial', answers: [], supportEvents: [event],
    }, { resolveItem: fixture.resolveItem });
    const service = createGrammarMissionService({ db: repository });
    assert.deepEqual((await repository.getGrammarMissionHistory(owner)).items[0]
      .recordedSupportKinds, ['rule']);
    assert.equal((await service.history(owner)).items[0].assistanceState, 'used');
    setClock(receipt.acceptedAt + RETENTION_MS);
    await repository.purgeExpiredGrammarMissionDetails({ now: new Date(receipt.acceptedAt + RETENTION_MS) });
    assert.deepEqual((await repository.getGrammarMissionHistory(owner)).items[0]
      .recordedSupportKinds, ['rule']);
    assert.equal((await service.history(owner)).items[0].assistanceState, 'used');
    assert.equal((await service.historyDetail(owner, receipt.missionId)).assistanceState, 'used');
  });
  await withFile(async ({ repository, setClock }) => {
    const owner = await repository.createTelegramUser(910036, 'Unknown owner');
    const fixture = grammarMissionFixture(343);
    await repository.issueGrammarMission(owner, fixture);
    const receipt = await repository.abandonGrammarMission(owner, fixture.manifest.missionId,
      { expectedMissionRevision: 0 });
    const service = createGrammarMissionService({ db: repository });
    assert.equal((await repository.getGrammarMissionHistory(owner)).items[0]
      .recordedSupportKinds, null);
    assert.equal((await service.history(owner)).items[0].assistanceState, 'unknown');
    setClock(receipt.acceptedAt + RETENTION_MS);
    await repository.purgeExpiredGrammarMissionDetails({ now: receipt.acceptedAt + RETENTION_MS });
    assert.equal((await repository.getGrammarMissionHistory(owner)).items[0]
      .recordedSupportKinds, null);
    assert.equal((await service.history(owner)).items[0].assistanceState, 'unknown');
  });
});

test('file cleanup backfills support from a pre-summary record before erasing detail', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'grammar-privacy-legacy-'));
  const file = path.join(directory, 'data.json');
  let clock = 1_000_000;
  const create = () => createFileRepository(file, {
    grammarMissionDigestKey: digestKey, grammarMissionNow: () => clock,
  });
  try {
    const repository = create();
    const owner = await repository.createTelegramUser(910037, 'Legacy summary');
    const fixture = grammarMissionFixture(346);
    await repository.issueGrammarMission(owner, fixture);
    const event = { eventId: '30000000-0000-4000-8000-000000000036', kind: 'rule',
      questionInstanceId: fixture.envelope.answers[0].questionInstanceId };
    const receipt = await repository.completeGrammarMission(owner, {
      ...fixture.envelope, terminalReason: 'partial', answers: [], supportEvents: [event],
    }, { resolveItem: fixture.resolveItem });
    await repository.close();
    const disk = JSON.parse(await fs.readFile(file, 'utf8'));
    delete disk.grammar_missions[0].recordedSupportKinds;
    await fs.writeFile(file, JSON.stringify(disk));
    const reopened = create();
    clock = receipt.acceptedAt + RETENTION_MS;
    assert.deepEqual((await reopened.getGrammarMissionHistory(owner)).items[0]
      .recordedSupportKinds, ['rule']);
    assert.deepEqual(await reopened.purgeExpiredGrammarMissionDetails({ now: clock }),
      { deletedDetails: 1 });
    const purged = JSON.parse(await fs.readFile(file, 'utf8'));
    assert.equal(purged.grammar_missions[0].detail, null);
    assert.deepEqual(purged.grammar_missions[0].recordedSupportKinds, ['rule']);
    await reopened.close();
  } finally { await fs.rm(directory, { recursive: true, force: true }); }
});

test('real server startup purges expired details with mission issuance disabled',
  { timeout: 25_000 }, async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'grammar-privacy-startup-'));
    const file = path.join(directory, 'data.json');
    const seedAt = Date.now() - RETENTION_MS - 60_000;
    let child;
    const output = [];
    const raw = 'PRIVATE_RAW_34_NEVER_LOG';
    let token;
    try {
      const repository = createFileRepository(file, {
        grammarMissionDigestKey: digestKey, grammarMissionNow: () => seedAt,
      });
      let receipt;
      let missionId;
      try {
        const owner = await repository.createTelegramUser(910038, 'Startup retention');
        const fixture = grammarMissionFixture(347, seedAt);
        missionId = fixture.manifest.missionId;
        await repository.issueGrammarMission(owner, fixture);
        receipt = await repository.completeGrammarMission(owner, {
          ...fixture.envelope,
          answers: fixture.envelope.answers.map((answer, index) => index === 1
            ? { ...answer, rawAnswer: raw } : answer),
        }, { resolveItem: fixture.resolveItem });
      } finally { await repository.close(); }
      const seeded = JSON.parse(await fs.readFile(file, 'utf8'));
      const receiptBytes = JSON.stringify(seeded.grammar_missions[0].receipt);
      assert.equal(seeded.grammar_missions[0].detail.answers[1].rawAnswer, raw);
      token = seeded.grammar_missions[0].manifest.serverToken;
      assert.equal(typeof token, 'string');

      const port = await availablePort();
      const origin = `http://127.0.0.1:${port}`;
      child = spawn(process.execPath, [serverPath], {
        cwd: projectDirectory, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, EASYBOOST_DISABLE_DOTENV: 'true', NODE_ENV: 'test',
          PORT: String(port), APP_URL: origin, DATABASE_PROVIDER: 'file', DATA_FILE: file,
          DATABASE_URL: '', JWT_SECRET: digestKey, TELEGRAM_BOT_TOKEN: '', XAI_API_KEY: '',
          GROQ_API_KEY: '', GROQ_ENABLED: 'false', VK_ID_MODE: 'local', VK_ID_REDIRECT_URI: '',
          GRAMMAR_MISSIONS_ENABLED: 'false', GRAMMAR_MISSIONS_TEST_CATALOG: '' },
      });
      const capture = (chunk) => {
        const currentLength = output.join('').length;
        if (currentLength < 20_000) output.push(String(chunk).slice(0, 20_000 - currentLength));
      };
      child.stdout.on('data', capture);
      child.stderr.on('data', capture);
      let ready = false;
      let purged = false;
      let lastStored = null;
      const deadline = Date.now() + 12_000;
      while (Date.now() < deadline) {
        if (child.exitCode !== null || child.signalCode !== null) break;
        if (!ready) {
          try {
            const response = await fetch(`${origin}/health/ready`, {
              signal: AbortSignal.timeout(700),
            });
            ready = response.ok;
          } catch { /* The socket may not yet be open. */ }
        }
        lastStored = JSON.parse(await fs.readFile(file, 'utf8'));
        purged = lastStored.grammar_missions[0].detail === null;
        if (ready && purged) break;
        await new Promise((resolve) => setTimeout(resolve, 75));
      }
      assert.equal(ready, true, `server did not become ready: ${output.join('')}`);
      assert.equal(purged, true, `startup retention did not persist its purge: ${JSON.stringify({
        acceptedAt: lastStored?.grammar_missions?.[0]?.receipt?.acceptedAt,
        now: Date.now(), hasDetail: Boolean(lastStored?.grammar_missions?.[0]?.detail),
        seededTasks: lastStored?.task_bank?.length,
        retentionLog: output.join('').includes('grammar_mission_retention'),
      })}`);
      const stored = JSON.parse(await fs.readFile(file, 'utf8'));
      assert.equal(stored.grammar_missions.length, 1);
      assert.equal(stored.grammar_missions[0].missionId, missionId);
      assert.equal(JSON.stringify(stored.grammar_missions[0].receipt), receiptBytes);
      assert.deepEqual(stored.grammar_missions[0].receipt, receipt);
      assert.equal(stored.grammar_missions[0].detail, null);
      assert.equal(JSON.stringify(stored.grammar_missions).includes(raw), false);
    } finally {
      let graceful = true;
      try {
        if (child && child.exitCode === null && child.signalCode === null) {
          child.kill('SIGTERM');
          graceful = await waitForExit(child, 3_000);
          if (!graceful) {
            child.kill('SIGKILL');
            assert.equal(await waitForExit(child, 3_000), true, 'server child did not stop');
          }
        }
      } finally {
        await fs.rm(directory, { recursive: true, force: true });
      }
      assert.equal(graceful, true, 'server child required SIGKILL');
    }
    assert.doesNotMatch(output.join(''), new RegExp(`${raw}|${token}`, 'u'));
  });
