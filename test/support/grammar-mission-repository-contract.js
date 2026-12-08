import assert from 'node:assert/strict';
import { grammarMissionQuestionInstanceId } from '../../public/grammar-mission-domain.js';

const objectiveId = 'g3.finished_past_vs_present';
const uuid = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export function grammarMissionFixture(serial, now = 1_000_000) {
  const missionId = uuid(serial);
  const kinds = ['choice', 'input', 'correction', 'transform'];
  const items = kinds.map((taskKind, order) => {
    const item = { itemId: `item-${serial}-${order}`, itemRevision: 1,
      familyId: `family-${serial}-${order}`, objectiveId, topicId: 3,
      roleEligibility: ['initial'], responseKind: taskKind === 'choice' ? 'choice' : 'sentence',
      taskKind, promptRu: 'Выберите форму', instructionRu: 'Введите ответ',
      contextEn: 'I finished.', acceptedVariants: taskKind === 'choice' ? ['right'] : ['I finished.'],
      expectedIntention: order % 2 ? 'up_to_present' : 'finished_past',
      evidenceFacets: ['time_choice'], inherentSupport: 'none',
      feedbackRu: { principle: 'Правило', contextClue: 'Контекст', change: 'Изменение',
        workedSentence: 'I finished.' }, knownWrongPatterns: [],
      normalizationPolicy: { terminalPunctuation: 'optional' },
      review: { machine: 'passed', independentLanguage: 'passed', status: 'approved', reviewedRevision: 1 } };
    if (taskKind === 'choice') {
      item.options = [{ optionId: 'right', textEn: 'I finished.' },
        { optionId: 'wrong', textEn: 'I finish.' }];
      item.correctOptionId = 'right';
    }
    return item;
  });
  const roleAssignments = items.map((item, order) => ({
    itemRef: { catalogVersion: 'grammar-pilot-v1', itemId: item.itemId, itemRevision: 1 },
    familyId: item.familyId, role: 'initial', order,
    ...(order === 0 ? { optionIdsInOrder: ['right', 'wrong'] } : {}),
  }));
  const manifest = { schemaVersion: 1, missionId,
    objectiveRef: { objectiveId, objectiveRevision: 1 }, topicId: 3,
    policyVersion: 'grammar-missions-v1', catalogVersion: 'grammar-pilot-v1',
    mode: 'initial', checkpointKind: 'initial', stageAtIssue: 'unseen',
    expectedObjectiveRevision: 0, issuedAt: now, expiresAt: now + 7 * 86_400_000,
    eligibleAt: null, roleAssignments, manifestDigest: 'a'.repeat(64), serverToken: 'B'.repeat(43) };
  const answers = roleAssignments.map((assignment, order) => ({
    answerId: uuid(serial * 10 + order + 100), itemRef: assignment.itemRef,
    questionInstanceId: grammarMissionQuestionInstanceId(missionId, 'initial', order),
    role: 'initial', ordinal: order, rawAnswer: order ? 'I finished.' : 'right',
    ...(order === 0 ? { selectedOptionId: 'right' } : {}),
    supportEvents: [], action: 'answered', localSequence: order + 1,
  }));
  const envelope = { schemaVersion: 1, missionId, completionId: uuid(serial + 500),
    manifestDigest: manifest.manifestDigest, serverToken: manifest.serverToken,
    terminalReason: 'completed', answers, supportEvents: [] };
  const resolveItem = (ref) => items.find((item) => item.itemId === ref.itemId) || null;
  return { manifest, createManifest: ({ now }) => ({ ...manifest, issuedAt: now,
    expiresAt: now + 7 * 86_400_000 }), envelope, resolveItem, requestId: uuid(serial + 900),
    requestIntent: { mode: 'initial', objectiveId, expectedObjectiveRevision: 0 } };
}

export async function assertGrammarMissionRepositoryContract(repository, owner, stranger) {
  const fixture = grammarMissionFixture(1);
  const options = { resolveItem: fixture.resolveItem };
  assert.deepEqual(await repository.issueGrammarMission(owner, fixture), fixture.manifest);
  const active = await repository.getActiveGrammarMission(owner);
  assert.equal(active.missionId, fixture.manifest.missionId);
  assert.equal(active.manifest.serverToken, undefined);
  assert.equal(await repository.getActiveGrammarMission(stranger), null);
  const replay = { ...fixture, createManifest: () => {
    throw new Error('factory must not run on exact issue replay');
  } };
  assert.deepEqual(await repository.issueGrammarMission(owner, replay), fixture.manifest);
  await assert.rejects(repository.issueGrammarMission(owner, {
    ...fixture, requestIntent: { mode: 'guided', objectiveId },
  }), { code: 'PAYLOAD_CONFLICT' });
  await assert.rejects(repository.issueGrammarMission(owner, grammarMissionFixture(2)),
    { code: 'ACTIVE_MISSION_EXISTS' });
  assert.equal(await repository.getGrammarMissionReceipt(stranger, fixture.manifest.missionId), null);
  const receipt = await repository.completeGrammarMission(owner, fixture.envelope, options);
  assert.equal(await repository.getActiveGrammarMission(owner), null);
  assert.equal(receipt.evidenceStage, 'independent');
  assert.equal(receipt.resultKind, 'independent_pass');
  assert.equal(receipt.planSync, 'pending');
  assert.deepEqual(await repository.completeGrammarMission(owner, structuredClone(fixture.envelope), options), receipt);
  await assert.rejects(repository.completeGrammarMission(owner, {
    ...fixture.envelope, answers: fixture.envelope.answers.map((answer, index) => index
      ? answer : { ...answer, rawAnswer: 'wrong', selectedOptionId: 'wrong' }),
  }, options), { code: 'PAYLOAD_CONFLICT' });
  await assert.rejects(repository.completeGrammarMission(owner, {
    ...fixture.envelope, completionId: uuid(999),
  }, options), { code: 'ALREADY_COMPLETED' });
  await assert.rejects(repository.completeGrammarMission(owner, {
    ...fixture.envelope, missionId: uuid(998),
  }, options), { code: 'PAYLOAD_CONFLICT' });
  const facts = await repository.getGrammarMissionFacts(owner);
  assert.equal(facts.participation.length, 1);
  assert.equal(facts.participation[0].rewardEligible, true);
  assert.equal(facts.unlocks.length, 1);
  assert.deepEqual((await repository.getGrammarMissionHistory(owner)).items[0].receipt, receipt);
  assert.equal((await repository.getGrammarMissionDetail(owner, fixture.manifest.missionId)).detail.answers.length, 4);
  assert.equal((await repository.getGrammarMissionObjective(owner, objectiveId)).revision, 1);
  assert.equal((await repository.getGrammarMissionFacts(stranger)).participation.length, 0);
  return receipt;
}
