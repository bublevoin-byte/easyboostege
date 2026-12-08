import { z } from 'zod';

import {
  GRAMMAR_MISSION_EVIDENCE_STAGES, GRAMMAR_MISSION_LIMITS, GRAMMAR_MISSION_MODES,
  GRAMMAR_MISSION_POLICY_VERSION, GRAMMAR_MISSION_RESPONSE_KINDS,
  GRAMMAR_MISSION_RESULT_KINDS, GRAMMAR_MISSION_REVIEW_STATUSES, GRAMMAR_MISSION_ROLES,
  GRAMMAR_MISSION_SCHEMA_VERSION, GRAMMAR_MISSION_SUPPORT_KINDS,
  GRAMMAR_MISSION_TASK_KINDS, canonicalGrammarMissionSupportEvents,
  grammarMissionCompletionPlan, grammarMissionEnvelopeBytes, grammarMissionRolePlan,
} from '../public/grammar-mission-domain.js';

const uuid = z.string().uuid();
const stableId = z.string().regex(/^[a-z][a-z0-9._:-]{0,127}$/u);
const slotId = z.string().regex(/^[a-z][a-z0-9_]{0,31}$/u);
const version = z.string().regex(/^[a-z][a-z0-9._:-]{1,79}$/u);
const digest = z.string().regex(/^[0-9a-f]{64}$/u);
const timestamp = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const positiveRevision = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const supportKind = z.enum(GRAMMAR_MISSION_SUPPORT_KINDS);
const role = z.enum(GRAMMAR_MISSION_ROLES);
const evidenceStage = z.enum(GRAMMAR_MISSION_EVIDENCE_STAGES);

function issue(ctx, path, message) { ctx.addIssue({ code: 'custom', path, message }); }
function unique(values) { return new Set(values).size === values.length; }
function exactKeys(value, keys) {
  const actual = Object.keys(value).sort();
  return actual.length === keys.length && actual.every((key, index) => key === [...keys].sort()[index]);
}

export const grammarMissionItemRefSchema = z.object({
  catalogVersion: version, itemId: stableId, itemRevision: positiveRevision,
}).strict();

export const grammarMissionObjectiveRefSchema = z.object({
  objectiveId: stableId, objectiveRevision: positiveRevision,
}).strict();

export const grammarMissionIssueRequestSchema = z.object({
  requestId: uuid,
  objectiveId: stableId,
  mode: z.enum(GRAMMAR_MISSION_MODES),
  expectedObjectiveRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  resume: z.boolean(),
}).strict();

export const grammarMissionAbandonRequestSchema = z.object({
  expectedMissionRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
}).strict();

export const grammarMissionPlanBindSchema = z.object({
  sessionId: uuid,
  blockId: z.string().regex(/^asb_[0-9a-f]{16}_[0-9]{2}$/u),
  expectedRevision: z.number().int().min(0).max(10_000),
  executionClaim: z.string().regex(/^[A-Za-z0-9_-]{32,200}$/u),
}).strict();

export const grammarMissionRoleAssignmentSchema = z.object({
  itemRef: grammarMissionItemRefSchema,
  familyId: stableId,
  role,
  order: z.number().int().min(0).max(GRAMMAR_MISSION_LIMITS.roleAssignments - 1),
  optionIdsInOrder: z.array(stableId).min(2).max(6).optional(),
}).strict().superRefine((value, ctx) => {
  if (value.optionIdsInOrder && !unique(value.optionIdsInOrder)) issue(ctx, ['optionIdsInOrder'], 'duplicate optionId');
});

const assignments = z.array(grammarMissionRoleAssignmentSchema)
  .min(1).max(GRAMMAR_MISSION_LIMITS.roleAssignments);
const onlineManifestShape = {
  schemaVersion: z.literal(GRAMMAR_MISSION_SCHEMA_VERSION),
  missionId: uuid,
  objectiveRef: grammarMissionObjectiveRefSchema,
  topicId: z.number().int().min(1).max(20),
  policyVersion: z.literal(GRAMMAR_MISSION_POLICY_VERSION),
  catalogVersion: version,
  mode: z.enum(GRAMMAR_MISSION_MODES),
  checkpointKind: z.enum(['initial', 'delayed', 'maintenance']).nullable(),
  checkpointUnavailableReason: z.enum(['quota', 'content_unavailable', 'already_independent']).optional(),
  stageAtIssue: evidenceStage,
  expectedObjectiveRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  issuedAt: timestamp,
  expiresAt: timestamp,
  eligibleAt: timestamp.nullable(),
  roleAssignments: assignments,
  manifestDigest: digest,
  serverToken: z.string().regex(/^[A-Za-z0-9_-]{43,512}$/u),
};

export const grammarMissionManifestSchema = z.object(onlineManifestShape).strict().superRefine((value, ctx) => {
  const plan = grammarMissionRolePlan(value);
  if (!plan.ok) issue(ctx, ['roleAssignments'], plan.code);
  if (value.expiresAt <= value.issuedAt
    || value.expiresAt - value.issuedAt > GRAMMAR_MISSION_LIMITS.manifestLifetimeMs) {
    issue(ctx, ['expiresAt'], 'manifest lifetime exceeds seven days');
  }
  if (value.mode === 'guided' && value.checkpointKind === null && !value.checkpointUnavailableReason) {
    issue(ctx, ['checkpointUnavailableReason'], 'guided mission without checkpoint needs a reason');
  }
  if (value.checkpointKind !== null && value.checkpointUnavailableReason) {
    issue(ctx, ['checkpointUnavailableReason'], 'checkpoint is available');
  }
  if (['delayed', 'maintenance'].includes(value.mode)
    ? value.eligibleAt == null || value.eligibleAt > value.issuedAt
    : value.eligibleAt !== null) issue(ctx, ['eligibleAt'], 'invalid eligibility for mode');
  if (value.roleAssignments.some((entry) => entry.itemRef.catalogVersion !== value.catalogVersion)) {
    issue(ctx, ['roleAssignments'], 'item catalog version differs from manifest');
  }
});

// Offline training is a distinct local plan: it cannot carry a server token or independent roles.
export const grammarOfflineTrainingManifestSchema = z.object({
  schemaVersion: z.literal(GRAMMAR_MISSION_SCHEMA_VERSION),
  localMissionId: uuid,
  offlineTraining: z.literal(true),
  objectiveRef: grammarMissionObjectiveRefSchema,
  topicId: z.number().int().min(1).max(20),
  policyVersion: z.literal(GRAMMAR_MISSION_POLICY_VERSION),
  catalogVersion: version,
  mode: z.literal('offlineTraining'),
  checkpointKind: z.null(),
  issuedAt: timestamp,
  roleAssignments: assignments,
  manifestDigest: digest,
}).strict().superRefine((value, ctx) => {
  const plan = grammarMissionRolePlan(value);
  if (!plan.ok) issue(ctx, ['roleAssignments'], plan.code);
  if (value.roleAssignments.some((entry) => entry.itemRef.catalogVersion !== value.catalogVersion)) {
    issue(ctx, ['roleAssignments'], 'item catalog version differs from manifest');
  }
});

export const grammarMissionSupportEventSchema = z.object({
  eventId: uuid, kind: supportKind,
  questionInstanceId: z.string().min(1).max(160),
}).strict();

const slotAnswer = z.record(slotId, z.string().max(GRAMMAR_MISSION_LIMITS.slotCharacters))
  .refine((value) => Object.keys(value).length >= 1
    && Object.keys(value).length <= GRAMMAR_MISSION_LIMITS.slots, { message: 'invalid slot count' });
const rawAnswer = z.union([z.string().max(GRAMMAR_MISSION_LIMITS.sentenceCharacters), slotAnswer]);

export const grammarMissionAnswerRecordSchema = z.object({
  answerId: uuid,
  itemRef: grammarMissionItemRefSchema,
  questionInstanceId: z.string().min(1).max(160),
  role: z.enum(['guided', 'repair', 'initial', 'delayed', 'maintenance']),
  ordinal: z.number().int().min(0).max(GRAMMAR_MISSION_LIMITS.roleAssignments - 1),
  rawAnswer: rawAnswer.optional(),
  selectedOptionId: stableId.optional(),
  supportEvents: z.array(grammarMissionSupportEventSchema).max(GRAMMAR_MISSION_LIMITS.supportEvents),
  action: z.enum(['answered', 'dont_know']),
  localSequence: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
}).strict().superRefine((value, ctx) => {
  if (value.action === 'dont_know' ? value.rawAnswer != null || value.selectedOptionId != null
    : value.rawAnswer == null) issue(ctx, ['rawAnswer'], 'answer/action mismatch');
  if (value.selectedOptionId != null && value.rawAnswer !== value.selectedOptionId) {
    issue(ctx, ['selectedOptionId'], 'choice answer must use its stable optionId');
  }
  if (!canonicalGrammarMissionSupportEvents(value.supportEvents)) issue(ctx, ['supportEvents'], 'conflicting support events');
  if (value.supportEvents.some((event) => event.questionInstanceId !== value.questionInstanceId)) {
    issue(ctx, ['supportEvents'], 'support event belongs to another question');
  }
});

const completionShape = {
  schemaVersion: z.literal(GRAMMAR_MISSION_SCHEMA_VERSION),
  missionId: uuid,
  completionId: uuid,
  manifestDigest: digest,
  terminalReason: z.enum(['completed', 'partial', 'assisted_checkpoint', 'expired']),
  answers: z.array(grammarMissionAnswerRecordSchema).max(GRAMMAR_MISSION_LIMITS.answerRecords),
  supportEvents: z.array(grammarMissionSupportEventSchema).max(GRAMMAR_MISSION_LIMITS.supportEvents),
  localStartedAt: timestamp.optional(),
  localFinishedAt: timestamp.optional(),
};

export const grammarMissionCompletionEnvelopeSchema = z.union([
  z.object({ ...completionShape,
    serverToken: z.string().regex(/^[A-Za-z0-9_-]{43,512}$/u).optional(),
  }).strict(),
  z.object({ ...completionShape,
    offlineTraining: z.literal(true), localManifest: grammarOfflineTrainingManifestSchema,
  }).strict(),
]).superRefine((value, ctx) => {
  if (grammarMissionEnvelopeBytes(value) > GRAMMAR_MISSION_LIMITS.envelopeBytes) {
    issue(ctx, [], 'completion envelope exceeds 64 KiB');
  }
  if (value.localStartedAt != null && value.localFinishedAt != null
    && value.localFinishedAt < value.localStartedAt) issue(ctx, ['localFinishedAt'], 'finish before start');
  if (value.terminalReason === 'completed' && !value.answers.length) issue(ctx, ['answers'], 'empty completion');
  if (!unique(value.answers.map((entry) => entry.answerId))
    || !unique(value.answers.map((entry) => entry.questionInstanceId))
    || !unique(value.answers.map((entry) => entry.ordinal))) issue(ctx, ['answers'], 'duplicate answer identity');
  const lastOrdinalByRole = new Map();
  let checkpointStarted = false;
  let lastCheckpointOrdinal = -1;
  if (value.answers.some((entry, index) => {
    const independent = ['initial', 'delayed', 'maintenance'].includes(entry.role);
    const outOfOrder = (index > 0 && entry.localSequence <= value.answers[index - 1].localSequence)
      || entry.ordinal <= (lastOrdinalByRole.get(entry.role) ?? -1)
      || (independent ? entry.ordinal <= lastCheckpointOrdinal : checkpointStarted);
    lastOrdinalByRole.set(entry.role, entry.ordinal);
    if (independent) {
      checkpointStarted = true;
      lastCheckpointOrdinal = entry.ordinal;
    }
    return outOfOrder;
  })) issue(ctx, ['answers'], 'answer order changed');
  const allSupport = [...value.supportEvents, ...value.answers.flatMap((entry) => entry.supportEvents)];
  if (!canonicalGrammarMissionSupportEvents(allSupport)) issue(ctx, ['supportEvents'], 'support journal invalid');
  const topLevel = new Set(value.supportEvents.map((event) => event.eventId));
  if (value.answers.some((answer) => answer.supportEvents.some((event) => !topLevel.has(event.eventId)))) {
    issue(ctx, ['supportEvents'], 'answer assistance missing from completion journal');
  }
});

const optionSchema = z.object({ optionId: stableId, textEn: z.string().min(1).max(200) }).strict();
const slotSchema = z.object({
  id: slotId, labelRu: z.string().min(1).max(100), baseWord: z.string().min(1).max(100),
  maxLength: z.number().int().min(1).max(GRAMMAR_MISSION_LIMITS.slotCharacters),
}).strict();
const wrongPatternSchema = z.object({
  id: stableId, answer: z.string().min(1).max(GRAMMAR_MISSION_LIMITS.sentenceCharacters),
  diagnosticId: stableId, feedbackRu: z.string().min(1).max(500),
}).strict();
const slotVariant = z.record(slotId, z.string().min(1).max(GRAMMAR_MISSION_LIMITS.slotCharacters));

export const grammarMissionItemSchema = z.object({
  itemId: stableId,
  itemRevision: positiveRevision,
  familyId: stableId,
  objectiveId: stableId,
  topicId: z.number().int().min(1).max(20),
  roleEligibility: z.array(role).min(1).max(GRAMMAR_MISSION_ROLES.length),
  responseKind: z.enum(GRAMMAR_MISSION_RESPONSE_KINDS),
  taskKind: z.enum(GRAMMAR_MISSION_TASK_KINDS),
  promptRu: z.string().min(1).max(500),
  instructionRu: z.string().min(1).max(300),
  contextEn: z.string().min(1).max(1_000),
  segments: z.array(z.string().max(1_000)).max(GRAMMAR_MISSION_LIMITS.slots + 1).optional(),
  slots: z.array(slotSchema).min(1).max(GRAMMAR_MISSION_LIMITS.slots).optional(),
  options: z.array(optionSchema).min(2).max(6).optional(),
  acceptedVariants: z.array(z.union([
    z.string().min(1).max(GRAMMAR_MISSION_LIMITS.sentenceCharacters), slotVariant,
  ])).min(1).max(16),
  correctOptionId: stableId.optional(),
  expectedIntention: stableId,
  evidenceFacets: z.array(stableId).min(1).max(8),
  inherentSupport: z.enum(['none', 'construction_named', 'worked_answer']),
  feedbackRu: z.object({
    principle: z.string().min(1).max(500), contextClue: z.string().min(1).max(500),
    change: z.string().min(1).max(500), workedSentence: z.string().min(1).max(500),
  }).strict(),
  knownWrongPatterns: z.array(wrongPatternSchema).max(16),
  normalizationPolicy: z.object({ terminalPunctuation: z.enum(['strict', 'optional']) }).strict(),
  review: z.object({
    machine: z.enum(['pending', 'passed', 'failed']),
    independentLanguage: z.enum(['pending', 'passed', 'failed']),
    status: z.enum(['draft', 'approved', 'owner_test', 'rejected']),
    reviewedRevision: positiveRevision.nullable(),
  }).strict(),
}).strict().superRefine((value, ctx) => {
  if (!unique(value.roleEligibility) || !unique(value.evidenceFacets)) issue(ctx, ['roleEligibility'], 'duplicate role or facet');
  if (!unique(value.knownWrongPatterns.map((pattern) => pattern.id))) {
    issue(ctx, ['knownWrongPatterns'], 'duplicate wrong-pattern ID');
  }
  if (value.review.status === 'approved' && (value.review.machine !== 'passed'
    || value.review.independentLanguage !== 'passed'
    || value.review.reviewedRevision !== value.itemRevision)) issue(ctx, ['review'], 'approval is not revision-bound');
  if (value.review.status === 'owner_test' && (value.review.machine !== 'passed'
    || value.review.independentLanguage !== 'pending'
    || value.review.reviewedRevision !== value.itemRevision)) issue(ctx, ['review'], 'owner test is not revision-bound');
  if (value.roleEligibility.some((entry) => ['initial', 'delayed', 'maintenance'].includes(entry))
    && value.evidenceFacets.includes('time_choice') && value.inherentSupport !== 'none') {
    issue(ctx, ['inherentSupport'], 'independent time choice cannot reveal the construction');
  }
  if (value.responseKind === 'choice') {
    const ids = value.options?.map((option) => option.optionId) || [];
    if (value.taskKind !== 'choice' || value.slots || value.segments || !value.correctOptionId
      || !ids.includes(value.correctOptionId) || !unique(ids)
      || value.acceptedVariants.length !== 1 || value.acceptedVariants[0] !== value.correctOptionId
      || value.acceptedVariants.some((variant) => typeof variant !== 'string' || !ids.includes(variant))) {
      issue(ctx, ['options'], 'invalid stable choice options/key');
    }
  } else if (value.responseKind === 'slots') {
    const ids = value.slots?.map((slot) => slot.id) || [];
    if (value.taskKind !== 'input' || value.options || value.correctOptionId || !value.slots || !unique(ids)
      || !value.segments || value.segments.length !== ids.length + 1
      || value.acceptedVariants.some((variant) => typeof variant !== 'object'
        || !exactKeys(variant, ids) || value.slots?.some((slot) => typeof variant[slot.id] !== 'string'
          || variant[slot.id].length > slot.maxLength))) issue(ctx, ['slots'], 'invalid named slots/whole-answer variants');
  } else if (value.taskKind === 'choice' || value.options || value.slots || value.correctOptionId || value.segments
    || value.acceptedVariants.some((variant) => typeof variant !== 'string')) {
    issue(ctx, ['acceptedVariants'], 'sentence requires complete text variants');
  }
});

export const grammarMissionCanonicalReceiptSchema = z.object({
  receiptId: uuid,
  missionId: uuid,
  completionId: uuid,
  payloadDigest: digest,
  acceptedAt: timestamp,
  objectiveRef: grammarMissionObjectiveRefSchema,
  catalogVersion: version,
  policyVersion: z.literal(GRAMMAR_MISSION_POLICY_VERSION),
  resultKind: z.enum(GRAMMAR_MISSION_RESULT_KINDS),
  canonicalOutcomes: z.array(z.object({
    answerId: uuid, questionInstanceId: z.string().min(1).max(160),
    itemRef: grammarMissionItemRefSchema, role: z.enum(['guided', 'repair', 'initial', 'delayed', 'maintenance']),
    correct: z.boolean(), assisted: z.boolean(),
    diagnosis: z.enum(['known_error', 'possible_typo', 'unclassified']).nullable(),
  }).strict()).max(GRAMMAR_MISSION_LIMITS.answerRecords),
  participationFactId: uuid.nullable(),
  objectiveRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  evidenceStage,
  reviewStatus: z.enum(GRAMMAR_MISSION_REVIEW_STATUSES),
  eligibleAt: timestamp.nullable(),
  rewardFacts: z.array(z.object({ id: uuid, kind: stableId, points: z.number().int().min(0) }).strict()).max(32),
  unlockedCriteria: z.array(stableId).max(32),
  planSync: z.enum(['not_applicable', 'pending', 'applied', 'conflict']),
}).strict();

export function validateGrammarMissionCompletion(envelope, manifest, resolveItem = null) {
  const completion = grammarMissionCompletionEnvelopeSchema.safeParse(envelope);
  if (!completion.success) return { ok: false, code: 'COMPLETION_SCHEMA', issues: completion.error.issues };
  const manifestToValidate = manifest ?? (completion.data.offlineTraining === true
    ? completion.data.localManifest : null);
  const selectedManifest = manifestToValidate?.offlineTraining === true
    ? grammarOfflineTrainingManifestSchema : grammarMissionManifestSchema;
  const issued = selectedManifest.safeParse(manifestToValidate);
  if (!issued.success) return { ok: false, code: 'MANIFEST_SCHEMA', issues: issued.error.issues };
  return grammarMissionCompletionPlan(completion.data, issued.data, resolveItem);
}
