import assert from 'node:assert/strict';
import test from 'node:test';

import {
  GRAMMAR_MISSION_LIMITS, GRAMMAR_MISSION_POLICY_VERSION,
  canonicalGrammarMissionSupportEvents, grammarMissionAnswerFitsItem,
  grammarMissionCheckpointAssisted, grammarMissionCompletionPlan, grammarMissionEnvelopeBytes,
  grammarMissionQuestionInstanceId, grammarMissionRolePlan,
  grammarMissionSupportIsSubstantive,
} from '../public/grammar-mission-domain.js';
import {
  grammarMissionAnswerRecordSchema, grammarMissionCanonicalReceiptSchema,
  grammarMissionCompletionEnvelopeSchema, grammarMissionItemSchema,
  grammarMissionManifestSchema, grammarOfflineTrainingManifestSchema,
  validateGrammarMissionCompletion,
} from '../validation/grammar-mission.js';

const id = (number) => `10000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const catalogVersion = 'grammar-mission-pilot-v1';
const objectiveRef = { objectiveId: 'g3.finished_past_vs_present', objectiveRevision: 1 };
const itemRef = (number) => ({ catalogVersion, itemId: `pilot.g.3.item.${number}`, itemRevision: 1 });
const assignment = (role, order) => ({ itemRef: itemRef(order), familyId: `pilot.g.3.family.${order}`,
  role, order });
const assignments = (roles) => roles.map(assignment);
const guidedRoles = [...Array(4).fill('worked'), ...Array(6).fill('guided'),
  ...Array(2).fill('repair'), ...Array(4).fill('initial')];
const digest = 'a'.repeat(64);
const token = 'B'.repeat(43);
const manifest = (mode, roles, checkpointKind = mode, other = {}) => ({
  schemaVersion: 1, missionId: id(1), objectiveRef, topicId: 3,
  policyVersion: GRAMMAR_MISSION_POLICY_VERSION, catalogVersion,
  mode, checkpointKind, stageAtIssue: 'learning', expectedObjectiveRevision: 0,
  issuedAt: 1_000, expiresAt: 1_000 + GRAMMAR_MISSION_LIMITS.manifestLifetimeMs,
  eligibleAt: ['delayed', 'maintenance'].includes(mode) ? 999 : null,
  roleAssignments: assignments(roles), manifestDigest: digest, serverToken: token, ...other,
});
const review = { machine: 'passed', independentLanguage: 'passed', status: 'approved', reviewedRevision: 1 };
const choiceItem = () => ({
  itemId: 'pilot.g.3.choice.1', itemRevision: 1, familyId: 'pilot.g.3.family.choice.1',
  objectiveId: objectiveRef.objectiveId, topicId: 3,
  roleEligibility: ['initial'], responseKind: 'choice', taskKind: 'choice',
  promptRu: 'Выбери форму', instructionRu: 'Выбери один вариант', contextEn: 'We _____ it yesterday.',
  options: [{ optionId: 'option.past', textEn: 'finished' }, { optionId: 'option.present', textEn: 'have finished' }],
  acceptedVariants: ['option.past'], correctOptionId: 'option.past',
  expectedIntention: 'finished_past', evidenceFacets: ['time_choice', 'verb_group_form'],
  inherentSupport: 'none',
  feedbackRu: { principle: 'Время завершено', contextClue: 'yesterday',
    change: 'Выбираем прошедшее', workedSentence: 'We finished it yesterday.' },
  knownWrongPatterns: [], normalizationPolicy: { terminalPunctuation: 'strict' }, review,
});
const slotItem = () => ({ ...choiceItem(), itemId: 'pilot.g.3.slots.1',
  responseKind: 'slots', taskKind: 'input', roleEligibility: ['guided'],
  segments: ['_____ you ever _____ snowboarding?'],
  slots: [{ id: 'aux', labelRu: 'Вспомогательный', baseWord: 'HAVE', maxLength: 20 },
    { id: 'verb', labelRu: 'Смысловой', baseWord: 'TRY', maxLength: 20 }],
  acceptedVariants: [{ aux: 'Have', verb: 'tried' }, { aux: "Haven't", verb: 'tried' }],
  options: undefined, correctOptionId: undefined,
});
const sentenceItem = () => ({ ...choiceItem(), itemId: 'pilot.g.3.sentence.1',
  responseKind: 'sentence', taskKind: 'correction', roleEligibility: ['repair'],
  acceptedVariants: ['We finished it yesterday.', 'We did finish it yesterday.'],
  options: undefined, correctOptionId: undefined,
});
const answer = (number = 1, changes = {}) => ({
  answerId: id(100 + number), itemRef: itemRef(number),
  questionInstanceId: grammarMissionQuestionInstanceId(id(1), 'initial', number),
  role: 'initial', ordinal: number - 1,
  rawAnswer: 'option.past', selectedOptionId: 'option.past',
  supportEvents: [], action: 'answered', localSequence: number, ...changes,
});
const envelope = (answers = [answer()]) => ({
  schemaVersion: 1, missionId: id(1), completionId: id(2), manifestDigest: digest,
  serverToken: token, terminalReason: 'completed', answers, supportEvents: [],
  localStartedAt: 1_000, localFinishedAt: 2_000,
});
const assignedAnswer = (plan, entry, number = entry.order + 1) => answer(number, {
  itemRef: entry.itemRef, role: entry.role, ordinal: entry.order,
  questionInstanceId: grammarMissionQuestionInstanceId(plan.missionId || plan.localMissionId,
    entry.role, entry.order),
  selectedOptionId: entry.optionIdsInOrder ? 'option.past' : undefined,
  rawAnswer: entry.optionIdsInOrder ? 'option.past' : 'We finished it yesterday.',
});

test('shared policy identifies exact roles, bounds and support kinds without a browser or server adapter', () => {
  assert.equal(GRAMMAR_MISSION_POLICY_VERSION, 'grammar-missions-v1');
  assert.deepEqual(GRAMMAR_MISSION_LIMITS.recallIntervalsDays, [1, 3, 7, 16, 35]);
  assert.equal(grammarMissionQuestionInstanceId(id(1), 'initial', 2), `${id(1)}:initial:2`);
  assert.equal(grammarMissionQuestionInstanceId(id(1), 'unknown', 2), null);
  assert.equal(grammarMissionSupportIsSubstantive('context_translation'), true);
  assert.equal(grammarMissionSupportIsSubstantive('format_help'), false);
  assert.equal(grammarMissionSupportIsSubstantive('accessibility'), false);
});

test('guided optional initial, fast-track, delayed, maintenance and offline training have distinct plans', () => {
  const guided = manifest('guided', guidedRoles, 'initial');
  assert.equal(grammarMissionManifestSchema.safeParse(guided).success, true);
  assert.equal(grammarMissionRolePlan(guided).answerCount, 12);
  const trainingOnly = manifest('guided', guidedRoles.slice(0, 12), null,
    { checkpointUnavailableReason: 'quota' });
  assert.equal(grammarMissionManifestSchema.safeParse(trainingOnly).success, true);
  assert.equal(grammarMissionManifestSchema.safeParse({ ...trainingOnly,
    checkpointUnavailableReason: undefined }).success, false);
  assert.equal(grammarMissionManifestSchema.safeParse(manifest('initial', Array(4).fill('initial'))).success, true);
  assert.equal(grammarMissionManifestSchema.safeParse(manifest('delayed', Array(3).fill('delayed'))).success, true);
  assert.equal(grammarMissionManifestSchema.safeParse(manifest('maintenance', Array(3).fill('maintenance'))).success, true);
  const offline = { schemaVersion: 1, localMissionId: id(3), offlineTraining: true,
    objectiveRef, topicId: 3, policyVersion: GRAMMAR_MISSION_POLICY_VERSION,
    catalogVersion, mode: 'offlineTraining', checkpointKind: null, issuedAt: 1_000,
    roleAssignments: assignments([...Array(6).fill('guided'), ...Array(2).fill('repair')]),
    manifestDigest: digest };
  assert.equal(grammarOfflineTrainingManifestSchema.safeParse(offline).success, true);
  assert.equal(grammarOfflineTrainingManifestSchema.safeParse({ ...offline, serverToken: token }).success, false);
  assert.equal(grammarOfflineTrainingManifestSchema.safeParse({ ...offline,
    roleAssignments: assignments([...Array(6).fill('guided'), 'initial']) }).success, false);
});

test('manifest validation rejects replay-shaped role, family, version and time mismatches', () => {
  const base = manifest('guided', guidedRoles, 'initial');
  const repeatedFamily = structuredClone(base);
  repeatedFamily.roleAssignments[12].familyId = repeatedFamily.roleAssignments[4].familyId;
  assert.equal(grammarMissionManifestSchema.safeParse(repeatedFamily).success, false);
  const duplicateOrder = structuredClone(base);
  duplicateOrder.roleAssignments[1].order = 0;
  assert.equal(grammarMissionManifestSchema.safeParse(duplicateOrder).success, false);
  assert.equal(grammarMissionManifestSchema.safeParse({ ...base, policyVersion: 'grammar-missions-v2' }).success, false);
  assert.equal(grammarMissionManifestSchema.safeParse({ ...base, schemaVersion: 2 }).success, false);
  assert.equal(grammarMissionManifestSchema.safeParse({ ...base, expiresAt: base.expiresAt + 1 }).success, false);
  assert.equal(grammarMissionManifestSchema.safeParse({ ...base, unknownField: true }).success, false);
  const futureDue = manifest('delayed', Array(3).fill('delayed'), 'delayed', { eligibleAt: 1_001 });
  assert.equal(grammarMissionManifestSchema.safeParse(futureDue).success, false);
  const wrongCatalog = structuredClone(base);
  wrongCatalog.roleAssignments[0].itemRef.catalogVersion = 'other-catalog-v1';
  assert.equal(grammarMissionManifestSchema.safeParse(wrongCatalog).success, false);
});

test('item revisions bind approval and accept only whole slot combinations or stable option IDs', () => {
  assert.equal(grammarMissionItemSchema.safeParse(choiceItem()).success, true);
  const slots = slotItem();
  slots.segments = ['Have you ', ' snowboarding with ', '?'];
  assert.equal(grammarMissionItemSchema.safeParse(slots).success, true);
  assert.equal(grammarMissionItemSchema.safeParse(sentenceItem()).success, true);
  assert.equal(grammarMissionItemSchema.safeParse({ ...choiceItem(), correctOptionId: '1' }).success, false);
  assert.equal(grammarMissionItemSchema.safeParse({ ...choiceItem(), options: [
    { optionId: 'same', textEn: 'finished' }, { optionId: 'same', textEn: 'have finished' },
  ], correctOptionId: 'same', acceptedVariants: ['same'] }).success, false);
  assert.equal(grammarMissionItemSchema.safeParse({ ...slots,
    acceptedVariants: [{ aux: 'Have' }] }).success, false);
  assert.equal(grammarMissionItemSchema.safeParse({ ...slots,
    segments: ['Only one segment'] }).success, false);
  assert.equal(grammarMissionItemSchema.safeParse({ ...choiceItem(),
    inherentSupport: 'construction_named' }).success, false);
  assert.equal(grammarMissionItemSchema.safeParse({ ...choiceItem(),
    review: { ...review, reviewedRevision: 2 } }).success, false);
});

test('answer matching rejects partial slots, oversized text, numeric choice indexes and fake dont-know text', () => {
  const choice = choiceItem();
  assert.equal(grammarMissionAnswerFitsItem(answer(), choice), true);
  assert.equal(grammarMissionAnswerFitsItem(answer(1, { rawAnswer: '0', selectedOptionId: '0' }), choice), false);
  const slots = slotItem();
  assert.equal(grammarMissionAnswerFitsItem(answer(1, {
    rawAnswer: { aux: 'Have', verb: 'tried' }, selectedOptionId: undefined,
  }), slots), true);
  assert.equal(grammarMissionAnswerFitsItem(answer(1, {
    rawAnswer: { aux: 'Have' }, selectedOptionId: undefined,
  }), slots), false);
  assert.equal(grammarMissionAnswerFitsItem(answer(1, { rawAnswer: 'x'.repeat(501),
    selectedOptionId: undefined }), sentenceItem()), false);
  assert.equal(grammarMissionAnswerFitsItem(answer(1, {
    action: 'dont_know', rawAnswer: undefined, selectedOptionId: undefined,
  }), choice), true);
  assert.equal(grammarMissionAnswerFitsItem(answer(1, {
    action: 'dont_know', rawAnswer: 'guess', selectedOptionId: undefined,
  }), choice), false);
  assert.equal(grammarMissionAnswerRecordSchema.safeParse(answer(1,
    { action: 'dont_know', rawAnswer: undefined, selectedOptionId: undefined })).success, true);
});

test('assistance duplicates collapse by ID, conflicting IDs fail and independent help is explicit', () => {
  const support = { eventId: id(201), kind: 'context_hint', questionInstanceId: answer().questionInstanceId };
  assert.deepEqual(canonicalGrammarMissionSupportEvents([support, { ...support }]), [support]);
  assert.equal(canonicalGrammarMissionSupportEvents([support, { ...support, kind: 'format_help' }]), null);
  assert.equal(grammarMissionCompletionEnvelopeSchema.safeParse(envelope([answer(1, {
    supportEvents: [support],
  })])).success, false, 'answer help cannot disappear from the top-level journal');
  const completed = envelope([answer(1, { supportEvents: [support] })]);
  completed.supportEvents = [support];
  assert.equal(grammarMissionCompletionEnvelopeSchema.safeParse(completed).success, true);
  assert.equal(grammarMissionCompletionEnvelopeSchema.safeParse({ ...completed,
    supportEvents: [{ ...support, questionInstanceId: 'other' }] }).success, false);
});

test('completion identity binds answer role, order, item revision, optionId and original token to one manifest', () => {
  const issued = manifest('initial', Array(4).fill('initial'));
  issued.roleAssignments.forEach((entry) => { entry.optionIdsInOrder = ['option.past', 'option.present']; });
  const exact = envelope(issued.roleAssignments.map((entry) => assignedAnswer(issued, entry)));
  assert.equal(validateGrammarMissionCompletion(exact, issued).ok, true);
  assert.equal(validateGrammarMissionCompletion({ ...exact, serverToken: undefined }, issued).code, 'SERVER_TOKEN');
  assert.equal(validateGrammarMissionCompletion({ ...exact, manifestDigest: 'b'.repeat(64) }, issued).code,
    'MANIFEST_IDENTITY');
  assert.equal(validateGrammarMissionCompletion({ ...exact, answers: [
    { ...exact.answers[0], role: 'guided' }, ...exact.answers.slice(1),
  ] }, issued).code, 'ANSWER_ASSIGNMENT');
  assert.equal(validateGrammarMissionCompletion({ ...exact, answers: [
    { ...exact.answers[0], itemRef: { ...exact.answers[0].itemRef, itemRevision: 2 } },
    ...exact.answers.slice(1),
  ] }, issued).code, 'ANSWER_ASSIGNMENT');
  assert.equal(validateGrammarMissionCompletion({ ...exact, answers: [
    { ...exact.answers[0], rawAnswer: 'option.other', selectedOptionId: 'option.other' },
    ...exact.answers.slice(1),
  ] }, issued).code, 'OPTION_ID');
  assert.equal(grammarMissionCompletionPlan(exact, issued, (ref) => ({ ...choiceItem(),
    itemId: ref.itemId, itemRevision: ref.itemRevision,
    roleEligibility: ['initial'],
  })).ok, true);
  assert.equal(grammarMissionCompletionPlan(exact, issued, () => choiceItem()).code, 'ANSWER_ITEM');
});

test('a partly attempted optional checkpoint cannot be a completed guided mission', () => {
  const issued = manifest('guided', [...Array(6).fill('guided'), ...Array(4).fill('initial')], 'initial');
  const attempted = issued.roleAssignments.slice(0, 7).map((entry) => assignedAnswer(issued, entry));
  const partialCheckpoint = envelope(attempted);
  assert.equal(validateGrammarMissionCompletion(partialCheckpoint, issued).code, 'PARTIAL_CHECKPOINT');
  assert.equal(validateGrammarMissionCompletion({ ...partialCheckpoint, terminalReason: 'partial' }, issued).ok, true);
  const initialQuestion = attempted.at(-1).questionInstanceId;
  const help = { eventId: id(400), kind: 'rule', questionInstanceId: initialQuestion };
  const assisted = { ...partialCheckpoint, answers: attempted.map((entry, index) => index === 6
    ? { ...entry, supportEvents: [help] } : entry), supportEvents: [help] };
  assert.equal(grammarMissionCheckpointAssisted(assisted, issued), true);
  const completeAttempt = { ...assisted, answers: issued.roleAssignments.map((entry) => assignedAnswer(issued, entry))
    .map((entry, index) => index === 6 ? { ...entry, supportEvents: [help] } : entry) };
  assert.equal(validateGrammarMissionCompletion(completeAttempt, issued).code, 'ASSISTED_CHECKPOINT');
  assert.equal(validateGrammarMissionCompletion({ ...completeAttempt,
    terminalReason: 'assisted_checkpoint' }, issued).ok, true);
});

test('completion envelopes reject duplicate answers, unsupported versions, reversed time and 64 KiB overflow', () => {
  assert.equal(grammarMissionCompletionEnvelopeSchema.safeParse(envelope()).success, true);
  assert.equal(grammarMissionCompletionEnvelopeSchema.safeParse({ ...envelope(), schemaVersion: 2 }).success, false);
  assert.equal(grammarMissionCompletionEnvelopeSchema.safeParse({ ...envelope(),
    localFinishedAt: 999 }).success, false);
  assert.equal(grammarMissionCompletionEnvelopeSchema.safeParse(envelope([answer(), answer()])).success, false);
  assert.equal(grammarMissionCompletionEnvelopeSchema.safeParse(envelope([answer(1), answer(2, {
    localSequence: 1,
  })])).success, false);
  assert.equal(grammarMissionCompletionEnvelopeSchema.safeParse(envelope(Array.from({ length: 13 }, (_, index) =>
    answer(index + 1)))).success, false);
  const hugeInstance = '界'.repeat(160);
  const supportEvents = Array.from({ length: 64 }, (_, index) => ({
    eventId: id(300 + index), kind: 'context_hint', questionInstanceId: hugeInstance,
  }));
  const largeAnswers = Array.from({ length: 12 }, (_, index) => answer(index + 1, {
    questionInstanceId: index === 0 ? hugeInstance : `other-instance-${index}`,
    rawAnswer: '界'.repeat(500), selectedOptionId: undefined,
    supportEvents: index === 0 ? supportEvents : [],
  }));
  const oversized = envelope(largeAnswers);
  oversized.supportEvents = supportEvents;
  assert.ok(grammarMissionEnvelopeBytes(oversized) > GRAMMAR_MISSION_LIMITS.envelopeBytes);
  assert.equal(grammarMissionCompletionEnvelopeSchema.safeParse(oversized).success, false);
});

test('canonical receipt keeps confirmation, evidence and plan reconciliation separate', () => {
  const receipt = { receiptId: id(500), missionId: id(1), completionId: id(2),
    payloadDigest: digest, acceptedAt: 3_000, objectiveRef, catalogVersion,
    policyVersion: GRAMMAR_MISSION_POLICY_VERSION, resultKind: 'guided', canonicalOutcomes: [],
    participationFactId: id(501), objectiveRevision: 1, evidenceStage: 'learning',
    reviewStatus: 'not_due', eligibleAt: null, rewardFacts: [], unlockedCriteria: [], planSync: 'pending' };
  assert.equal(grammarMissionCanonicalReceiptSchema.safeParse(receipt).success, true);
  assert.equal(grammarMissionCanonicalReceiptSchema.safeParse({ ...receipt, planSync: 'confirmed' }).success, false);
});
