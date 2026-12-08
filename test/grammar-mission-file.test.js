import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createFileRepository } from '../storage/file-repository.js';
import { assertGrammarMissionRepositoryContract, grammarMissionFixture } from './support/grammar-mission-repository-contract.js';
import { grammarMissionQuestionInstanceId } from '../public/grammar-mission-domain.js';

const key = 'grammar-mission-test-digest-key-with-stable-length';

async function withFile(run, fileSystem = fs, clock = () => 1_000_000) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'grammar-mission-file-'));
  const file = path.join(directory, 'data.json');
  const create = () => createFileRepository(file, { grammarMissionDigestKey: key,
    grammarMissionNow: clock, fileSystem });
  try { await run({ create, file }); }
  finally { await fs.rm(directory, { recursive: true, force: true }); }
}

function offlineFixture(serial, issuedAt, terminalReason) {
  const fixture = grammarMissionFixture(serial);
  const items = Array.from({ length: 6 }, (_, order) => {
    const { options, correctOptionId, ...source } = fixture.resolveItem(
      fixture.manifest.roleAssignments[order % 4].itemRef);
    return { ...source, itemId: `offline-${serial}-${order}`,
      familyId: `offline-family-${serial}-${order}`, roleEligibility: ['guided'],
      taskKind: 'input', responseKind: 'sentence', acceptedVariants: ['I finished.'] };
  });
  const manifest = { schemaVersion: 1, localMissionId: fixture.manifest.missionId,
    offlineTraining: true, objectiveRef: fixture.manifest.objectiveRef, topicId: 3,
    policyVersion: fixture.manifest.policyVersion, catalogVersion: fixture.manifest.catalogVersion,
    mode: 'offlineTraining', checkpointKind: null, issuedAt,
    roleAssignments: items.map((item, order) => ({
      itemRef: { catalogVersion: fixture.manifest.catalogVersion, itemId: item.itemId,
        itemRevision: 1 }, familyId: item.familyId, role: 'guided', order,
    })), manifestDigest: 'c'.repeat(64) };
  const answers = manifest.roleAssignments.map((assignment, order) => ({
    answerId: `20000000-0000-4000-8000-${String(serial * 10 + order).padStart(12, '0')}`,
    itemRef: assignment.itemRef,
    questionInstanceId: grammarMissionQuestionInstanceId(manifest.localMissionId, 'guided', order),
    role: 'guided', ordinal: order, rawAnswer: 'I finished.', supportEvents: [],
    action: 'answered', localSequence: order + 1,
  }));
  const envelope = { schemaVersion: 1, missionId: manifest.localMissionId,
    completionId: fixture.envelope.completionId, manifestDigest: manifest.manifestDigest,
    terminalReason, answers: terminalReason === 'partial' ? answers.slice(0, 1) : answers,
    supportEvents: [], offlineTraining: true, localManifest: manifest };
  return { envelope, resolveItem: (ref) => items.find((item) => item.itemId === ref.itemId) || null };
}

test('file adapter accepts offline practice across device clock skew and keeps server time authoritative', async () => {
  for (const terminalReason of ['completed', 'partial']) {
    for (const [index, issuedAt] of [900_000, 1_100_000].entries()) {
      await withFile(async ({ create, file }) => {
        const repository = create();
        const owner = await repository.createTelegramUser(43200 + index, 'Offline clock');
        const fixture = offlineFixture(80 + index, issuedAt, terminalReason);
        const receipt = await repository.completeGrammarMission(owner, fixture.envelope,
          { resolveItem: fixture.resolveItem });
        assert.equal(receipt.acceptedAt, 1_000_000);
        assert.equal(receipt.evidenceStage, 'learning');
        assert.equal(receipt.resultKind, terminalReason === 'completed' ? 'guided' : 'partial');
        assert.equal(receipt.rewardFacts.length, 0);
        const objective = await repository.getGrammarMissionObjective(owner,
          fixture.envelope.localManifest.objectiveRef.objectiveId);
        assert.equal(objective.lastRecordedTeachingAt, 1_000_000);
        assert.equal(objective.scheduleDueAt, null);
        assert.equal(objective.lastSuccessfulCheckAt, null);
        assert.equal(objective.retryNotBefore, null);
        const facts = await repository.getGrammarMissionFacts(owner);
        assert.equal(facts.participation[0].completedAt, 1_000_000);
        assert.equal(facts.unlocks.some((fact) => fact.criterionId.includes('independent')), false);
        assert.deepEqual(await repository.completeGrammarMission(owner,
          structuredClone(fixture.envelope), { resolveItem: fixture.resolveItem }), receipt);
        await assert.rejects(repository.completeGrammarMission(owner, {
          ...fixture.envelope,
          localManifest: { ...fixture.envelope.localManifest, issuedAt: issuedAt + 1 },
        }, { resolveItem: fixture.resolveItem }), { code: 'PAYLOAD_CONFLICT' });
        const disk = JSON.parse(await fs.readFile(file, 'utf8'));
        assert.equal(disk.grammar_missions[0].manifest.issuedAt, issuedAt);
        await repository.close();
      });
    }
  }
});

test('file adapter refuses an online manifest issued after server time', async () => {
  await withFile(async ({ create }) => {
    const repository = create();
    const owner = await repository.createTelegramUser(43210, 'Online clock');
    const fixture = grammarMissionFixture(90);
    await assert.rejects(repository.issueGrammarMission(owner, {
      ...fixture, createManifest: () => ({ ...fixture.manifest, issuedAt: 1_000_001,
        expiresAt: fixture.manifest.expiresAt + 1 }),
    }), { code: 'VALIDATION_ERROR' });
    await repository.close();
  });
});

test('file mission repository persists one owner-bound receipt and all canonical facts', async () => {
  await withFile(async ({ create, file }) => {
    const repository = create();
    const owner = await repository.createTelegramUser(43101, 'Owner');
    const stranger = await repository.createTelegramUser(43102, 'Stranger');
    const receipt = await assertGrammarMissionRepositoryContract(repository, owner, stranger);
    await repository.close();
    const reopened = create();
    assert.deepEqual(await reopened.getGrammarMissionReceipt(owner, receipt.missionId), receipt);
    const retried = grammarMissionFixture(1);
    assert.deepEqual(await reopened.completeGrammarMission(owner, retried.envelope,
      { resolveItem: retried.resolveItem }), receipt);
    const disk = JSON.parse(await fs.readFile(file, 'utf8'));
    assert.equal(disk.grammar_missions.length, 1);
    assert.equal(disk.grammar_participation.length, 1);
    assert.equal(disk.grammar_unlocks.length, 1);
    assert.equal((await reopened.getProgress(owner)).grammarMission, undefined);
    const exported = await reopened.exportUserData(owner);
    assert.equal(exported.grammar_missions.length, 1);
    assert.equal(exported.grammar_participation.length, 1);
    assert.equal(exported.grammar_unlocks.length, 1);
    await reopened.deleteUserData(owner);
    const deleted = JSON.parse(await fs.readFile(file, 'utf8'));
    assert.equal(deleted.grammar_missions.length, 0);
    assert.equal(deleted.grammar_participation.length, 0);
    assert.equal(deleted.grammar_unlocks.length, 0);
    await reopened.close();
  });
});

test('partial answer is durable participation without reward eligibility or advancement', async () => {
  await withFile(async ({ create }) => {
    const repository = create();
    const owner = await repository.createTelegramUser(43103, 'Partial');
    const fixture = grammarMissionFixture(3);
    await repository.issueGrammarMission(owner, fixture);
    const receipt = await repository.completeGrammarMission(owner, {
      ...fixture.envelope, terminalReason: 'partial', answers: fixture.envelope.answers.slice(0, 1),
    }, { resolveItem: fixture.resolveItem });
    assert.equal(receipt.resultKind, 'partial');
    assert.equal(receipt.evidenceStage, 'learning');
    assert.equal(receipt.rewardFacts.length, 0);
    assert.equal((await repository.getGrammarMissionFacts(owner)).participation[0].rewardEligible, false);
    await repository.close();
  });
});

test('failed atomic replace leaves no receipt, evidence, participation or unlock on reload', async () => {
  let failRename = false;
  const fileSystem = { ...fs, async rename(...args) {
    if (failRename) { failRename = false; throw Object.assign(new Error('disk failure'), { code: 'EIO' }); }
    return fs.rename(...args);
  } };
  await withFile(async ({ create }) => {
    const repository = create();
    const owner = await repository.createTelegramUser(43104, 'Crash');
    const fixture = grammarMissionFixture(4);
    await repository.issueGrammarMission(owner, fixture);
    failRename = true;
    await assert.rejects(repository.completeGrammarMission(owner, fixture.envelope,
      { resolveItem: fixture.resolveItem }), { code: 'EIO' });
    await repository.close();
    const reopened = create();
    assert.equal(await reopened.getGrammarMissionReceipt(owner, fixture.manifest.missionId), null);
    assert.equal((await reopened.getGrammarMissionFacts(owner)).participation.length, 0);
    assert.equal((await reopened.getGrammarMissionFacts(owner)).unlocks.length, 0);
    const receipt = await reopened.completeGrammarMission(owner, fixture.envelope,
      { resolveItem: fixture.resolveItem });
    assert.deepEqual(await reopened.getGrammarMissionReceipt(owner, fixture.manifest.missionId), receipt);
    await reopened.close();
  }, fileSystem);
});

test('concurrent completion has one terminal receipt and owner isolation', async () => {
  await withFile(async ({ create }) => {
    const repository = create();
    const owner = await repository.createTelegramUser(43105, 'Race');
    const stranger = await repository.createTelegramUser(43106, 'Other');
    const fixture = grammarMissionFixture(5);
    await repository.issueGrammarMission(owner, fixture);
    assert.equal((await repository.getGrammarMission(owner, fixture.manifest.missionId))
      .manifest.serverToken, undefined);
    await assert.rejects(repository.completeGrammarMission(stranger, fixture.envelope,
      { resolveItem: fixture.resolveItem }), { code: 'MISSION_NOT_FOUND' });
    const results = await Promise.all(Array.from({ length: 5 }, () =>
      repository.completeGrammarMission(owner, fixture.envelope,
        { resolveItem: fixture.resolveItem })));
    assert.ok(results.every((receipt) => receipt.receiptId === results[0].receiptId));
    assert.equal((await repository.getGrammarMissionFacts(owner)).participation.length, 1);
    assert.equal((await repository.getGrammarMissionExposure(owner,
      fixture.manifest.objectiveRef.objectiveId)).length, 4);
    await repository.close();
  });
});

test('late checkpoint after newer objective evidence is recorded as stale practice', async () => {
  await withFile(async ({ create }) => {
    const repository = create();
    const owner = await repository.createTelegramUser(43107, 'Stale');
    const initial = grammarMissionFixture(6);
    await repository.issueGrammarMission(owner, initial);
    const training = grammarMissionFixture(7);
    const items = Array.from({ length: 6 }, (_, index) => {
      const source = training.resolveItem(training.manifest.roleAssignments[index % 4].itemRef);
      return { ...source, itemId: `offline-${index}`, familyId: `offline-family-${index}`,
        roleEligibility: ['guided'], taskKind: 'input', responseKind: 'sentence',
        acceptedVariants: ['I finished.'], options: undefined, correctOptionId: undefined };
    }).map(({ options, correctOptionId, ...item }) => item);
    const localMissionId = training.manifest.missionId;
    const roleAssignments = items.map((item, order) => ({
      itemRef: { catalogVersion: training.manifest.catalogVersion, itemId: item.itemId, itemRevision: 1 },
      familyId: item.familyId, role: 'guided', order,
    }));
    const localManifest = { schemaVersion: 1, localMissionId, offlineTraining: true,
      objectiveRef: training.manifest.objectiveRef, topicId: 3,
      policyVersion: training.manifest.policyVersion, catalogVersion: training.manifest.catalogVersion,
      mode: 'offlineTraining', checkpointKind: null, issuedAt: 1_000_000,
      roleAssignments, manifestDigest: 'c'.repeat(64) };
    const answers = roleAssignments.map((assignment, order) => ({
      answerId: `20000000-0000-4000-8000-${String(order + 1).padStart(12, '0')}`,
      itemRef: assignment.itemRef,
      questionInstanceId: grammarMissionQuestionInstanceId(localMissionId, 'guided', order),
      role: 'guided', ordinal: order, rawAnswer: 'I finished.', supportEvents: [],
      action: 'answered', localSequence: order + 1,
    }));
    const resolveItem = (ref) => items.find((item) => item.itemId === ref.itemId) || null;
    const practice = await repository.completeGrammarMission(owner, {
      schemaVersion: 1, missionId: localMissionId, completionId: training.envelope.completionId,
      manifestDigest: localManifest.manifestDigest, terminalReason: 'completed', answers,
      supportEvents: [], offlineTraining: true, localManifest,
    }, { resolveItem });
    assert.equal(practice.evidenceStage, 'learning');
    const late = await repository.completeGrammarMission(owner, initial.envelope,
      { resolveItem: initial.resolveItem });
    assert.equal(late.resultKind, 'partial');
    assert.equal(late.evidenceStage, 'learning');
    assert.equal((await repository.getGrammarMissionDetail(owner,
      initial.manifest.missionId)).resultCode, 'STALE_EVIDENCE');
    const staleFact = (await repository.getGrammarMissionFacts(owner)).participation
      .find((fact) => fact.missionId === initial.manifest.missionId);
    assert.equal(staleFact.resultKind, 'partial');
    assert.equal(staleFact.rewardEligible, false);
    assert.equal((await repository.getGrammarMissionObjective(owner,
      initial.manifest.objectiveRef.objectiveId)).revision, 1);
    await repository.close();
  });
});

test('abandon closes unknown local history without token or participation reward', async () => {
  await withFile(async ({ create }) => {
    const repository = create();
    const owner = await repository.createTelegramUser(43108, 'Abandon');
    const fixture = grammarMissionFixture(8);
    await repository.issueGrammarMission(owner, fixture);
    await assert.rejects(repository.abandonGrammarMission(owner, fixture.manifest.missionId,
      { expectedMissionRevision: 1 }), { code: 'STALE_MISSION_REVISION' });
    const receipt = await repository.abandonGrammarMission(owner, fixture.manifest.missionId,
      { expectedMissionRevision: 0 });
    assert.equal(receipt.resultKind, 'partial');
    assert.equal(receipt.participationFactId, null);
    assert.equal(receipt.rewardFacts.length, 0);
    assert.equal((await repository.getGrammarMissionFacts(owner)).participation.length, 0);
    assert.deepEqual(await repository.abandonGrammarMission(owner, fixture.manifest.missionId,
      { expectedMissionRevision: 0 }), receipt);
    assert.equal((await repository.getGrammarMissionDetail(owner,
      fixture.manifest.missionId)).resultCode, 'UNKNOWN_LOCAL_HISTORY');
    await assert.rejects(repository.completeGrammarMission(owner, fixture.envelope,
      { resolveItem: fixture.resolveItem }), { code: 'ALREADY_COMPLETED' });
    await repository.close();
  });
});

test('full assisted checkpoint is eligible participation while partial is not', async () => {
  await withFile(async ({ create }) => {
    const repository = create();
    const owner = await repository.createTelegramUser(43109, 'Assisted');
    const fixture = grammarMissionFixture(9);
    await repository.issueGrammarMission(owner, fixture);
    const event = { eventId: '30000000-0000-4000-8000-000000000001', kind: 'rule',
      questionInstanceId: fixture.envelope.answers[0].questionInstanceId };
    const envelope = { ...fixture.envelope, terminalReason: 'assisted_checkpoint',
      supportEvents: [event], answers: fixture.envelope.answers.map((answer, index) => index
        ? answer : { ...answer, supportEvents: [event] }) };
    const receipt = await repository.completeGrammarMission(owner, envelope,
      { resolveItem: fixture.resolveItem });
    assert.equal(receipt.evidenceStage, 'learning');
    assert.equal((await repository.getGrammarMissionFacts(owner)).participation[0].rewardEligible, true);
    await repository.close();
  });
});

test('issue factory sees serialized current clock and exact replay never regenerates manifest', async () => {
  let now = 1_000_000;
  await withFile(async ({ create }) => {
    const repository = create();
    const owner = await repository.createTelegramUser(43110, 'Clock');
    const fixture = grammarMissionFixture(10);
    let calls = 0;
    const issue = { ...fixture, createManifest: (context) => {
      calls += 1;
      assert.equal(context.now, now);
      now += 1;
      return { ...fixture.manifest, issuedAt: context.now,
        expiresAt: context.now + 7 * 86_400_000 };
    } };
    const [left, right] = await Promise.all([
      repository.issueGrammarMission(owner, issue), repository.issueGrammarMission(owner, issue),
    ]);
    assert.deepEqual(left, right);
    assert.equal(calls, 1);
    assert.equal(left.issuedAt, 1_000_000);
    await repository.close();
  }, fs, () => now);
});

test('history cursor identifies last returned receipt across three pages', async () => {
  let now = 1_000_000;
  await withFile(async ({ create }) => {
    const repository = create();
    const owner = await repository.createTelegramUser(43111, 'Pages');
    for (const serial of [11, 12, 13]) {
      const fixture = grammarMissionFixture(serial, now);
      const objective = await repository.getGrammarMissionObjective(owner,
        fixture.manifest.objectiveRef.objectiveId);
      fixture.manifest.stageAtIssue = objective?.evidenceStage || 'unseen';
      fixture.manifest.expectedObjectiveRevision = objective?.revision || 0;
      fixture.requestIntent.expectedObjectiveRevision = objective?.revision || 0;
      await repository.issueGrammarMission(owner, fixture);
      await repository.completeGrammarMission(owner, { ...fixture.envelope,
        terminalReason: 'partial', answers: fixture.envelope.answers.slice(0, 1),
      }, { resolveItem: fixture.resolveItem });
      now += 86_400_001;
    }
    const ids = [];
    let cursor = null;
    for (let pageNumber = 0; pageNumber < 3; pageNumber += 1) {
      const page = await repository.getGrammarMissionHistory(owner, { cursor, limit: 1 });
      assert.equal(page.items.length, 1);
      ids.push(page.items[0].missionId);
      cursor = page.nextCursor;
    }
    assert.equal(new Set(ids).size, 3);
    assert.equal(cursor, null);
    await repository.close();
  }, fs, () => now);
});

test('canonical readers wait for atomic replace and never expose a rolled-back candidate', async () => {
  let pause = false;
  let entered;
  let release;
  const enteredPromise = new Promise((resolve) => { entered = resolve; });
  const releasePromise = new Promise((resolve) => { release = resolve; });
  const fileSystem = { ...fs, async rename(...args) {
    if (pause) {
      entered();
      await releasePromise;
      throw Object.assign(new Error('replace failed'), { code: 'EIO' });
    }
    return fs.rename(...args);
  } };
  await withFile(async ({ create }) => {
    const repository = create();
    const owner = await repository.createTelegramUser(43112, 'Read barrier');
    const fixture = grammarMissionFixture(14);
    await repository.issueGrammarMission(owner, fixture);
    pause = true;
    const write = repository.completeGrammarMission(owner, fixture.envelope,
      { resolveItem: fixture.resolveItem });
    await enteredPromise;
    let settled = false;
    const read = Promise.all([
      repository.getGrammarMissionReceipt(owner, fixture.manifest.missionId),
      repository.getGrammarMissionHistory(owner),
      repository.getGrammarMissionFacts(owner),
      repository.getGrammarMissionObjective(owner, fixture.manifest.objectiveRef.objectiveId),
    ]).then((value) => { settled = true; return value; });
    const earlyReads = [];
    const projections = Promise.all([
      repository.getGrammarMissionPlanStatus(owner, fixture.manifest.missionId),
      repository.getGrammarMissionPlanForBlock(owner, 'unused-session', 'unused-block'),
      repository.listPendingGrammarMissionPlanIntents(),
    ].map((promise, index) => promise.then((value) => {
      earlyReads.push(index);
      return value;
    })));
    await new Promise((resolve) => setImmediate(resolve));
    const readsBeforeReplace = earlyReads.slice();
    release();
    await assert.rejects(write, { code: 'EIO' });
    const [receipt, history, facts, objective] = await read;
    assert.equal(settled, true);
    assert.deepEqual(readsBeforeReplace, [], 'plan reads must wait for atomic replace');
    assert.deepEqual(await projections, [null, null, []]);
    assert.equal(receipt, null);
    assert.equal(history.items.length, 0);
    assert.equal(facts.participation.length, 0);
    assert.equal(facts.unlocks.length, 0);
    assert.equal(objective.evidenceStage, 'unseen');
    await repository.close();
  }, fileSystem);
});

test('a prior guided family cannot be reused as novel independent evidence', async () => {
  let now = 1_000_000;
  await withFile(async ({ create }) => {
    const repository = create();
    const owner = await repository.createTelegramUser(43113, 'Exposure');
    const guided = grammarMissionFixture(15, now);
    const guidedItems = Array.from({ length: 6 }, (_, index) => {
      const source = guided.resolveItem(guided.manifest.roleAssignments[index % 4].itemRef);
      const { options, correctOptionId, ...rest } = source;
      return { ...rest, itemId: `taught-${index}`, familyId: `taught-family-${index}`,
        taskKind: 'input', responseKind: 'sentence', acceptedVariants: ['I finished.'],
        roleEligibility: ['guided'] };
    });
    guided.manifest.mode = 'guided';
    guided.manifest.checkpointKind = null;
    guided.manifest.checkpointUnavailableReason = 'content_unavailable';
    guided.manifest.roleAssignments = guidedItems.map((item, order) => ({
      itemRef: { catalogVersion: guided.manifest.catalogVersion, itemId: item.itemId, itemRevision: 1 },
      familyId: item.familyId, role: 'guided', order,
    }));
    guided.requestIntent.mode = 'guided';
    guided.resolveItem = (ref) => guidedItems.find((item) => item.itemId === ref.itemId) || null;
    await repository.issueGrammarMission(owner, guided);
    await repository.completeGrammarMission(owner, { ...guided.envelope,
      terminalReason: 'partial', answers: [],
    }, { resolveItem: guided.resolveItem });
    now += 86_400_001;
    const initial = grammarMissionFixture(16, now);
    const current = await repository.getGrammarMissionObjective(owner,
      initial.manifest.objectiveRef.objectiveId);
    initial.manifest.expectedObjectiveRevision = current.revision;
    initial.manifest.stageAtIssue = current.evidenceStage;
    initial.requestIntent.expectedObjectiveRevision = current.revision;
    initial.manifest.roleAssignments[0].familyId = guidedItems[0].familyId;
    const normalResolver = initial.resolveItem;
    initial.resolveItem = (ref) => {
      const item = normalResolver(ref);
      return item?.itemId === initial.manifest.roleAssignments[0].itemRef.itemId
        ? { ...item, familyId: guidedItems[0].familyId } : item;
    };
    await assert.rejects(repository.issueGrammarMission(owner, initial),
      { code: 'CONTENT_EXHAUSTED' });
    await repository.close();
  }, fs, () => now);
});
