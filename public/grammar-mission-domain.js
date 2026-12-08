// Grammar Missions v1 contracts shared by browser and server. No storage, clock or network access.
import { grammarMissionEvidenceItemEligible } from './grammar-mission-review-policy.js';
export const GRAMMAR_MISSION_SCHEMA_VERSION = 1;
export const GRAMMAR_MISSION_POLICY_VERSION = 'grammar-missions-v1';
export const GRAMMAR_MISSION_MODES = Object.freeze(['guided', 'initial', 'delayed', 'maintenance']);
export const GRAMMAR_MISSION_ROLES = Object.freeze(['worked', 'guided', 'repair', 'initial', 'delayed', 'maintenance']);
export const GRAMMAR_MISSION_TASK_KINDS = Object.freeze(['choice', 'input', 'correction', 'transform']);
export const GRAMMAR_MISSION_RESPONSE_KINDS = Object.freeze(['choice', 'slots', 'sentence']);
export const GRAMMAR_MISSION_EVIDENCE_STAGES = Object.freeze([
  'unseen', 'learning', 'independent', 'recall_1', 'recall_2', 'recall_3', 'recall_4', 'recall_5',
]);
export const GRAMMAR_MISSION_REVIEW_STATUSES = Object.freeze([
  'not_due', 'due', 'retry_due', 'maintenance_due', 'content_unavailable',
]);
export const GRAMMAR_MISSION_RESULT_KINDS = Object.freeze([
  'independent_pass', 'independent_fail', 'guided', 'partial', 'expired_practice',
]);
export const GRAMMAR_MISSION_RESULT_CODES = Object.freeze([
  'ACCESS_REQUIRED', 'ACTIVE_MISSION_EXISTS', 'PAYLOAD_CONFLICT', 'STALE_EVIDENCE',
  'CONTENT_EXHAUSTED', 'CATALOG_UNAVAILABLE', 'UNSUPPORTED_VERSION',
  'LOCAL_QUEUE_FULL', 'STORAGE_UNAVAILABLE', 'UNKNOWN_LOCAL_HISTORY',
  'OWNER_MISMATCH', 'VALIDATION_ERROR',
]);
export const GRAMMAR_MISSION_SUPPORT_KINDS = Object.freeze([
  'context_hint', 'rule', 'context_translation', 'worked_analogue', 'answer_reveal',
  'asya_explanation', 'format_help', 'accessibility',
]);
export const GRAMMAR_MISSION_SUBSTANTIVE_SUPPORT = Object.freeze([
  'context_hint', 'rule', 'context_translation', 'worked_analogue', 'answer_reveal', 'asya_explanation',
]);
export const GRAMMAR_MISSION_LIMITS = Object.freeze({
  guided: 6, repair: 2, worked: 4, initial: 4, delayed: 3, maintenance: 3,
  answerRecords: 12, roleAssignments: 16, supportEvents: 64, slots: 4,
  sentenceCharacters: 500, slotCharacters: 100, envelopeBytes: 64 * 1024,
  manifestLifetimeMs: 7 * 86_400_000, initialMinCorrect: 3,
  recallIntervalsDays: Object.freeze([1, 3, 7, 16, 35]),
});

const assignmentId = (assignment) => {
  const ref = assignment?.itemRef;
  return ref && typeof ref.catalogVersion === 'string' && ref.catalogVersion
    && typeof ref.itemId === 'string' && ref.itemId
    && Number.isSafeInteger(ref.itemRevision) && ref.itemRevision > 0
    ? `${ref.catalogVersion}:${ref.itemId}:${ref.itemRevision}` : null;
};
const failed = (code) => ({ ok: false, code });

export function grammarMissionQuestionInstanceId(missionId, role, order) {
  if (typeof missionId !== 'string' || !missionId || !GRAMMAR_MISSION_ROLES.includes(role)
    || !Number.isSafeInteger(order) || order < 0 || order >= GRAMMAR_MISSION_LIMITS.roleAssignments) return null;
  return `${missionId}:${role}:${order}`;
}

export function grammarMissionSupportIsSubstantive(kind) {
  return GRAMMAR_MISSION_SUBSTANTIVE_SUPPORT.includes(kind);
}

export function canonicalGrammarMissionSupportEvents(events) {
  if (!Array.isArray(events) || events.length > GRAMMAR_MISSION_LIMITS.supportEvents
    * (GRAMMAR_MISSION_LIMITS.answerRecords + 1)) return null;
  const seen = new Map();
  for (const event of events) {
    if (!event || typeof event.eventId !== 'string' || !GRAMMAR_MISSION_SUPPORT_KINDS.includes(event.kind)
      || typeof event.questionInstanceId !== 'string') return null;
    const earlier = seen.get(event.eventId);
    if (earlier && (earlier.kind !== event.kind || earlier.questionInstanceId !== event.questionInstanceId)) return null;
    if (!earlier) seen.set(event.eventId, event);
    if (seen.size > GRAMMAR_MISSION_LIMITS.supportEvents) return null;
  }
  return [...seen.values()];
}

export function grammarMissionRolePlan({ mode, checkpointKind = null, roleAssignments, offlineTraining = false } = {}) {
  if (!Array.isArray(roleAssignments) || roleAssignments.length < 1
    || roleAssignments.length > GRAMMAR_MISSION_LIMITS.roleAssignments) return failed('ROLE_COUNT');
  const counts = Object.fromEntries(GRAMMAR_MISSION_ROLES.map((role) => [role, 0]));
  const items = new Set();
  const taughtFamilies = new Set();
  const checkpointFamilies = new Set();
  const ordered = [...roleAssignments].sort((left, right) => left.order - right.order);
  for (const [index, assignment] of ordered.entries()) {
    if (!assignment || !GRAMMAR_MISSION_ROLES.includes(assignment.role)
      || assignment.order !== index || typeof assignment.familyId !== 'string' || !assignment.familyId
      || !assignmentId(assignment) || items.has(assignmentId(assignment))) return failed('ROLE_ASSIGNMENT');
    items.add(assignmentId(assignment));
    counts[assignment.role] += 1;
    if (['worked', 'guided', 'repair'].includes(assignment.role)) taughtFamilies.add(assignment.familyId);
    else if (checkpointFamilies.has(assignment.familyId)) return failed('CHECKPOINT_FAMILY_REUSED');
    else checkpointFamilies.add(assignment.familyId);
  }
  if ([...checkpointFamilies].some((family) => taughtFamilies.has(family))) return failed('CHECKPOINT_FAMILY_TAUGHT');
  if (counts.worked > GRAMMAR_MISSION_LIMITS.worked || counts.repair > GRAMMAR_MISSION_LIMITS.repair
    || roleAssignments.length - counts.worked > GRAMMAR_MISSION_LIMITS.answerRecords) return failed('ROLE_COUNT');

  if (offlineTraining) {
    if (mode !== 'offlineTraining' || checkpointKind !== null || counts.guided !== GRAMMAR_MISSION_LIMITS.guided
      || counts.initial || counts.delayed || counts.maintenance) return failed('OFFLINE_TRAINING_ROLES');
  } else if (mode === 'guided') {
    if (counts.guided !== GRAMMAR_MISSION_LIMITS.guided || ![null, 'initial'].includes(checkpointKind)
      || counts.initial !== (checkpointKind === 'initial' ? GRAMMAR_MISSION_LIMITS.initial : 0)
      || counts.delayed || counts.maintenance) return failed('GUIDED_ROLES');
  } else if (mode === 'initial') {
    if (checkpointKind !== 'initial' || counts.initial !== GRAMMAR_MISSION_LIMITS.initial
      || counts.worked || counts.guided || counts.repair || counts.delayed || counts.maintenance) return failed('INITIAL_ROLES');
  } else if (mode === 'delayed' || mode === 'maintenance') {
    if (checkpointKind !== mode || counts[mode] !== GRAMMAR_MISSION_LIMITS[mode]
      || GRAMMAR_MISSION_ROLES.some((role) => role !== mode && counts[role])) return failed('RECALL_ROLES');
  } else return failed('MODE');
  return { ok: true, counts, answerCount: roleAssignments.length - counts.worked };
}

export function grammarMissionAnswerFitsItem(answer, item) {
  if (!answer || !item || !GRAMMAR_MISSION_RESPONSE_KINDS.includes(item.responseKind)) return false;
  if (answer.action === 'dont_know') return answer.rawAnswer == null && answer.selectedOptionId == null;
  if (answer.action !== 'answered') return false;
  if (item.responseKind === 'choice') {
    const ids = Array.isArray(item.options) ? item.options.map((option) => option.optionId) : [];
    return typeof answer.selectedOptionId === 'string' && ids.includes(answer.selectedOptionId)
      && answer.rawAnswer === answer.selectedOptionId;
  }
  if (answer.selectedOptionId != null) return false;
  if (item.responseKind === 'sentence') {
    return typeof answer.rawAnswer === 'string' && answer.rawAnswer.length <= GRAMMAR_MISSION_LIMITS.sentenceCharacters;
  }
  const slots = Array.isArray(item.slots) ? item.slots : [];
  const raw = answer.rawAnswer;
  return raw && typeof raw === 'object' && !Array.isArray(raw) && slots.length >= 1
    && slots.length <= GRAMMAR_MISSION_LIMITS.slots && Object.keys(raw).length === slots.length
    && slots.every((slot) => Object.hasOwn(raw, slot.id) && typeof raw[slot.id] === 'string'
      && raw[slot.id].length <= Math.min(slot.maxLength, GRAMMAR_MISSION_LIMITS.slotCharacters));
}

export function grammarMissionCheckpointAssisted(envelope, manifest = null) {
  const missionId = manifest?.missionId || manifest?.localMissionId;
  const checkpointQuestions = new Set(manifest
    ? manifest.roleAssignments.filter((entry) => ['initial', 'delayed', 'maintenance'].includes(entry.role))
      .map((entry) => grammarMissionQuestionInstanceId(missionId, entry.role, entry.order))
    : (envelope?.answers || []).filter((answer) => ['initial', 'delayed', 'maintenance'].includes(answer.role))
      .map((answer) => answer.questionInstanceId));
  return (envelope?.supportEvents || []).some((event) => checkpointQuestions.has(event.questionInstanceId)
    && grammarMissionSupportIsSubstantive(event.kind));
}

function sameManifestValue(left, right) {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object'
    || Array.isArray(left) !== Array.isArray(right)) return false;
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  return leftKeys.length === rightKeys.length
    && leftKeys.every((key, index) => key === rightKeys[index]
      && sameManifestValue(left[key], right[key]));
}

export function grammarMissionCompletionPlan(envelope, manifest, resolveItem = null) {
  if (!envelope || !manifest || !Array.isArray(envelope.answers) || !Array.isArray(manifest.roleAssignments)) {
    return failed('COMPLETION_SHAPE');
  }
  const missionId = manifest.missionId || manifest.localMissionId;
  if (envelope.missionId !== missionId || envelope.manifestDigest !== manifest.manifestDigest) {
    return failed('MANIFEST_IDENTITY');
  }
  if (manifest.offlineTraining === true
    ? envelope.offlineTraining !== true || !sameManifestValue(envelope.localManifest, manifest)
    : envelope.offlineTraining === true || envelope.localManifest != null) {
    return failed('OFFLINE_MANIFEST');
  }
  if (manifest.offlineTraining === true ? envelope.serverToken != null
    : envelope.serverToken !== manifest.serverToken) return failed('SERVER_TOKEN');
  const assignments = new Map(manifest.roleAssignments.map((entry) => [entry.order, entry]));
  const answeredOrders = new Set();
  for (const answer of envelope.answers) {
    const assigned = assignments.get(answer.ordinal);
    if (!assigned || assigned.role === 'worked' || assigned.role !== answer.role
      || answer.questionInstanceId !== grammarMissionQuestionInstanceId(missionId, assigned.role, assigned.order)
      || answer.itemRef?.catalogVersion !== assigned.itemRef.catalogVersion
      || answer.itemRef?.itemId !== assigned.itemRef.itemId
      || answer.itemRef?.itemRevision !== assigned.itemRef.itemRevision
      || answeredOrders.has(answer.ordinal)) return failed('ANSWER_ASSIGNMENT');
    answeredOrders.add(answer.ordinal);
    if (answer.selectedOptionId != null && (!assigned.optionIdsInOrder
      || !assigned.optionIdsInOrder.includes(answer.selectedOptionId))) return failed('OPTION_ID');
    if (typeof resolveItem === 'function') {
      const item = resolveItem(assigned.itemRef);
      if (!item || item.itemId !== assigned.itemRef.itemId
        || item.itemRevision !== assigned.itemRef.itemRevision
        || item.objectiveId !== manifest.objectiveRef.objectiveId || item.topicId !== manifest.topicId
        || !item.roleEligibility?.includes(assigned.role)) return failed('ANSWER_ITEM');
      if (assigned.optionIdsInOrder && (item.responseKind !== 'choice'
        || assigned.optionIdsInOrder.length !== item.options?.length
        || assigned.optionIdsInOrder.some((id) => !item.options.some((option) => option.optionId === id)))) {
        return failed('OPTION_ORDER');
      }
      if (!grammarMissionAnswerFitsItem(answer, item)) return failed('ANSWER_FORMAT');
    }
  }
  const validQuestions = new Set(manifest.roleAssignments.map((entry) =>
    grammarMissionQuestionInstanceId(missionId, entry.role, entry.order)));
  if ((envelope.supportEvents || []).some((event) => !validQuestions.has(event.questionInstanceId))) {
    return failed('SUPPORT_QUESTION');
  }
  if (envelope.terminalReason === 'completed') {
    const required = manifest.roleAssignments.filter((entry) => {
      if (manifest.mode === 'guided' || manifest.mode === 'offlineTraining') return entry.role === 'guided';
      return ['initial', 'delayed', 'maintenance'].includes(entry.role);
    });
    if (required.some((entry) => !answeredOrders.has(entry.order))) return failed('INCOMPLETE_REQUIRED_ROLES');
    const checkpoint = manifest.roleAssignments.filter((entry) => entry.role === 'initial');
    const attempted = checkpoint.filter((entry) => answeredOrders.has(entry.order)).length;
    if (attempted !== 0 && attempted !== checkpoint.length) return failed('PARTIAL_CHECKPOINT');
    if (grammarMissionCheckpointAssisted(envelope, manifest)) return failed('ASSISTED_CHECKPOINT');
  }
  return { ok: true, answeredCount: answeredOrders.size };
}

export function grammarMissionEnvelopeBytes(envelope) {
  try { return new TextEncoder().encode(JSON.stringify(envelope)).byteLength; }
  catch { return Number.POSITIVE_INFINITY; }
}

// The repository owns receipt replay and uniqueness. This reducer only decides what one
// already validated, server-graded completion may change for one objective.
const MISSION_DAY_MS = 86_400_000;
const MISSION_PILOT_OBJECTIVE = 'g3.finished_past_vs_present';
const MISSION_INTENTIONS = ['finished_past', 'up_to_present'];
const MISSION_PRODUCTIVE_KINDS = ['input', 'correction', 'transform'];
const MISSION_STAGE_INDEX = Object.fromEntries(GRAMMAR_MISSION_EVIDENCE_STAGES
  .map((stage, index) => [stage, index]));

export const GRAMMAR_MISSION_STABLE_CRITERIA = Object.freeze({
  guided: 'grammar.objective.guided',
  independent: 'grammar.objective.independent',
  recall: Object.freeze([1, 2, 3, 4, 5].map((step) => `grammar.objective.recall_${step}`)),
});

const validMissionTime = (value) => Number.isSafeInteger(value) && value >= 0;
const laterMissionTime = (...values) => Math.max(...values.filter(validMissionTime));

// Issue API records lastInitialIssuedAt when reserving a new checkpoint. Resuming
// that same manifest bypasses this new-issue decision without moving its timestamp.
export function grammarMissionInitialIssueEligibility(state, serverNow) {
  if (!validMissionTime(serverNow) || (state?.lastInitialIssuedAt != null
    && !validMissionTime(state.lastInitialIssuedAt))) return failed('SERVER_TIME');
  const eligibleAt = state?.lastInitialIssuedAt == null
    ? null : state.lastInitialIssuedAt + MISSION_DAY_MS;
  if (state && MISSION_STAGE_INDEX[state.evidenceStage] >= MISSION_STAGE_INDEX.independent) {
    return { ok: true, eligibleAt, available: false, reason: 'ALREADY_INDEPENDENT' };
  }
  return { ok: true, eligibleAt, available: eligibleAt == null || serverNow >= eligibleAt };
}

export function grammarMissionRecallEligibleAt(state) {
  if (!state || MISSION_STAGE_INDEX[state.evidenceStage] < MISSION_STAGE_INDEX.independent
    || !validMissionTime(state.scheduleDueAt)) return null;
  return laterMissionTime(state.scheduleDueAt,
    validMissionTime(state.lastRecordedTeachingAt)
      ? state.lastRecordedTeachingAt + MISSION_DAY_MS : null,
    state.retryNotBefore);
}

export function grammarMissionReviewProjection(state, serverNow, { contentAvailable = true } = {}) {
  if (!validMissionTime(serverNow)) return failed('SERVER_TIME');
  const eligibleAt = grammarMissionRecallEligibleAt(state);
  if (eligibleAt == null) return { ok: true, eligibleAt: null,
    reviewStatus: state?.retryNotBefore != null ? 'retry_due' : 'not_due' };
  if (serverNow < eligibleAt) return { ok: true, eligibleAt,
    reviewStatus: state.retryNotBefore != null ? 'retry_due' : 'not_due' };
  if (!contentAvailable) return { ok: true, eligibleAt, reviewStatus: 'content_unavailable' };
  if (state.retryNotBefore != null) return { ok: true, eligibleAt, reviewStatus: 'retry_due' };
  return { ok: true, eligibleAt,
    reviewStatus: state.evidenceStage === 'recall_5' ? 'maintenance_due' : 'due' };
}

const sameMissionRef = (left, right) => left?.catalogVersion === right?.catalogVersion
  && left?.itemId === right?.itemId && left?.itemRevision === right?.itemRevision;

function missionCheckpointRows(manifest, receipt, resolveItem, requireComplete) {
  const role = manifest.checkpointKind;
  if (!role) return { ok: true, rows: [] };
  const assignments = manifest.roleAssignments.filter((entry) => entry.role === role);
  const outcomes = receipt.canonicalOutcomes.filter((entry) => entry.role === role);
  if (assignments.length !== GRAMMAR_MISSION_LIMITS[role]
    || outcomes.length > assignments.length
    || (requireComplete && outcomes.length !== assignments.length)
    || (outcomes.length && typeof resolveItem !== 'function')) {
    return failed('CHECKPOINT_OUTCOMES');
  }
  const rows = [];
  for (const assignment of assignments) {
    const questionId = grammarMissionQuestionInstanceId(manifest.missionId, role, assignment.order);
    const matches = outcomes.filter((outcome) => outcome.questionInstanceId === questionId);
    if (!matches.length && !requireComplete) continue;
    if (matches.length !== 1 || !sameMissionRef(matches[0].itemRef, assignment.itemRef)) {
      return failed('CHECKPOINT_OUTCOMES');
    }
    const item = resolveItem(assignment.itemRef);
    if (!item || item.itemId !== assignment.itemRef.itemId
      || item.itemRevision !== assignment.itemRef.itemRevision
      || item.objectiveId !== manifest.objectiveRef.objectiveId
      || item.topicId !== manifest.topicId || !item.roleEligibility?.includes(role)
      || !grammarMissionEvidenceItemEligible(item, item.itemRevision,
        assignment.itemRef.catalogVersion)) {
      return failed('CHECKPOINT_ITEM');
    }
    rows.push({ ...matches[0], taskKind: item.taskKind,
      expectedIntention: item.expectedIntention, familyId: item.familyId });
  }
  if (new Set(rows.map((row) => row.familyId)).size !== rows.length) {
    return failed('CHECKPOINT_FAMILY_REUSED');
  }
  return { ok: true, rows };
}

function missionCheckpointPass(kind, rows) {
  if (rows.some((row) => row.assisted) || rows.length !== GRAMMAR_MISSION_LIMITS[kind]
    || !MISSION_INTENTIONS.every((intention) => rows.some((row) => row.expectedIntention === intention))) {
    return false;
  }
  if (kind === 'initial') {
    const productive = rows.filter((row) => MISSION_PRODUCTIVE_KINDS.includes(row.taskKind));
    const correct = rows.filter((row) => row.correct);
    return rows.filter((row) => row.taskKind === 'choice').length === 1
      && productive.length === 3 && new Set(productive.map((row) => row.taskKind)).size >= 2
      && correct.length >= GRAMMAR_MISSION_LIMITS.initialMinCorrect
      && MISSION_INTENTIONS.every((intention) => correct.some((row) => row.expectedIntention === intention))
      && correct.filter((row) => MISSION_PRODUCTIVE_KINDS.includes(row.taskKind)).length >= 2;
  }
  return rows.filter((row) => row.taskKind === 'input').length === 2
    && rows.filter((row) => ['correction', 'transform'].includes(row.taskKind)).length === 1
    && rows.every((row) => row.correct);
}

/**
 * `manifest` is the server-held issuance, `receipt.canonicalOutcomes` come from the
 * server grader, and `supportEvents` is the complete server-validated journal.
 * The caller must check owner, novelty, exact replay and payload identity under
 * its repository lock. No client score, stage, local clock or resultKind is used.
 */
export function reduceGrammarMissionEvidence(current, {
  manifest, receipt, terminalReason, supportEvents = [], resolveItem,
  contentAvailable = true,
} = {}, serverNow) {
  if (!validMissionTime(serverNow) || !validMissionTime(receipt?.acceptedAt)
    || receipt.acceptedAt > serverNow) return failed('SERVER_TIME');
  if (!manifest || !Array.isArray(manifest.roleAssignments)
    || !Array.isArray(receipt.canonicalOutcomes)
    || !Array.isArray(supportEvents)
    || manifest.policyVersion !== GRAMMAR_MISSION_POLICY_VERSION
    || receipt.policyVersion !== manifest.policyVersion) return failed('UNSUPPORTED_VERSION');
  if (manifest.objectiveRef?.objectiveId !== MISSION_PILOT_OBJECTIVE
    || receipt.objectiveRef?.objectiveId !== manifest.objectiveRef.objectiveId) {
    return failed('UNSUPPORTED_OBJECTIVE_POLICY');
  }
  const missionId = manifest.missionId || manifest.localMissionId;
  const offlineTraining = manifest.offlineTraining === true;
  if (receipt.missionId !== missionId || !validMissionTime(manifest.issuedAt)
    || (!offlineTraining && receipt.acceptedAt < manifest.issuedAt)
    || (manifest.expiresAt != null && !validMissionTime(manifest.expiresAt))
    || receipt.objectiveRef?.objectiveRevision !== manifest.objectiveRef.objectiveRevision
    || (receipt.catalogVersion != null && receipt.catalogVersion !== manifest.catalogVersion)) {
    return failed('MANIFEST_IDENTITY');
  }
  if (!['completed', 'partial', 'assisted_checkpoint', 'expired'].includes(terminalReason)) {
    return failed('TERMINAL_REASON');
  }
  if (current && (current.objectiveId !== manifest.objectiveRef.objectiveId
    || !Number.isSafeInteger(current.revision) || current.revision < 0
    || !Object.hasOwn(MISSION_STAGE_INDEX, current.evidenceStage))) return failed('EVIDENCE_STATE');
  const previous = current || {
    objectiveId: manifest.objectiveRef.objectiveId, revision: 0, evidenceStage: 'unseen',
    scheduleDueAt: null, lastRecordedTeachingAt: null, retryNotBefore: null,
    lastSuccessfulCheckAt: null, unlockedCriteria: [],
  };
  const plan = grammarMissionRolePlan(manifest);
  if (!plan.ok) return failed(plan.code);
  const checkpointOutcomes = receipt.canonicalOutcomes.filter((entry) =>
    entry.role === manifest.checkpointKind);
  const optionalInitialDeclined = manifest.mode === 'guided'
    && manifest.checkpointKind === 'initial' && checkpointOutcomes.length === 0;
  const checkpoint = missionCheckpointRows(manifest, receipt, resolveItem,
    terminalReason === 'completed' && !optionalInitialDeclined);
  if (!checkpoint.ok) return checkpoint;
  const substantiveHelp = supportEvents.some((event) => grammarMissionSupportIsSubstantive(event.kind))
    || receipt.canonicalOutcomes.some((outcome) => outcome.assisted);
  const checkpointIds = new Set(manifest.roleAssignments
    .filter((assignment) => assignment.role === manifest.checkpointKind)
    .map((assignment) => grammarMissionQuestionInstanceId(
      missionId, assignment.role, assignment.order)));
  const checkpointHelp = supportEvents.some((event) => checkpointIds.has(event.questionInstanceId)
    && grammarMissionSupportIsSubstantive(event.kind));
  const checkpointContaminated = checkpointHelp || checkpoint.rows.some((row) => row.assisted);
  const guidedAssignments = manifest.roleAssignments.filter((row) => row.role === 'guided');
  const guidedOutcomes = receipt.canonicalOutcomes.filter((row) => row.role === 'guided');
  const guidedComplete = guidedAssignments.length === GRAMMAR_MISSION_LIMITS.guided
    && guidedOutcomes.length === guidedAssignments.length
    && guidedAssignments.every((assignment) => guidedOutcomes.filter((outcome) =>
      outcome.questionInstanceId === grammarMissionQuestionInstanceId(
        missionId, 'guided', assignment.order)
      && sameMissionRef(outcome.itemRef, assignment.itemRef)).length === 1);
  const hasTeaching = manifest.roleAssignments.some((row) => ['worked', 'guided', 'repair'].includes(row.role))
    || substantiveHelp || ['partial', 'assisted_checkpoint'].includes(terminalReason);
  const expired = manifest.expiresAt != null && receipt.acceptedAt > manifest.expiresAt;
  const stale = !offlineTraining && (manifest.expectedObjectiveRevision !== previous.revision
    || manifest.stageAtIssue !== previous.evidenceStage);
  const next = { ...previous, unlockedCriteria: [...(previous.unlockedCriteria || [])] };
  if (hasTeaching) next.lastRecordedTeachingAt = laterMissionTime(
    next.lastRecordedTeachingAt, receipt.acceptedAt);
  if (previous.evidenceStage === 'unseen' && (receipt.canonicalOutcomes.length || hasTeaching)) {
    next.evidenceStage = 'learning';
  }
  const completed = terminalReason === 'completed';
  const assistedCompletion = terminalReason === 'assisted_checkpoint'
    && checkpoint.rows.length === GRAMMAR_MISSION_LIMITS[manifest.checkpointKind];
  const checkpointDue = grammarMissionRecallEligibleAt(previous);
  const recallIssueValid = ['delayed', 'maintenance'].includes(manifest.checkpointKind)
    && checkpointDue != null && manifest.eligibleAt === checkpointDue
    && manifest.issuedAt >= checkpointDue
    && manifest.stageAtIssue === previous.evidenceStage
    && (manifest.checkpointKind === 'maintenance'
      ? previous.evidenceStage === 'recall_5'
      : previous.evidenceStage === 'independent'
        || ['recall_1', 'recall_2', 'recall_3', 'recall_4'].includes(previous.evidenceStage));
  const initialAllowed = previous.evidenceStage === 'unseen' || previous.evidenceStage === 'learning';
  const kind = manifest.checkpointKind;
  const mayAdvance = completed && !offlineTraining && !expired && !stale && !checkpointHelp
    && checkpoint.rows.length === GRAMMAR_MISSION_LIMITS[kind]
    && missionCheckpointPass(kind, checkpoint.rows)
    && (kind === 'initial' ? initialAllowed : recallIssueValid);
  let resultKind = completed && guidedComplete || assistedCompletion ? 'guided' : 'partial';
  let reason = stale ? 'STALE_EVIDENCE' : expired ? 'EXPIRED_PRACTICE' : null;
  if (expired) resultKind = 'expired_practice';
  if (completed && kind && checkpoint.rows.length && !expired && !stale) {
    resultKind = 'independent_fail';
  }
  if (mayAdvance) {
    resultKind = 'independent_pass';
    if (kind === 'initial') {
      next.evidenceStage = 'independent';
      next.scheduleDueAt = receipt.acceptedAt + MISSION_DAY_MS;
    } else if (previous.evidenceStage === 'recall_5') {
      next.scheduleDueAt = receipt.acceptedAt + 35 * MISSION_DAY_MS;
    } else {
      const step = previous.evidenceStage === 'independent'
        ? 1 : Number(previous.evidenceStage.slice('recall_'.length)) + 1;
      next.evidenceStage = `recall_${step}`;
      next.scheduleDueAt = receipt.acceptedAt
        + (GRAMMAR_MISSION_LIMITS.recallIntervalsDays[step] || 35) * MISSION_DAY_MS;
    }
    next.lastSuccessfulCheckAt = receipt.acceptedAt;
    next.retryNotBefore = null;
  } else if ((completed || checkpointContaminated) && ['delayed', 'maintenance'].includes(kind)
    && !expired && !stale && recallIssueValid) {
    next.retryNotBefore = laterMissionTime(next.retryNotBefore,
      receipt.acceptedAt + MISSION_DAY_MS);
  }
  const candidateCriteria = [];
  if ((completed || assistedCompletion) && !expired && guidedComplete) {
    candidateCriteria.push(GRAMMAR_MISSION_STABLE_CRITERIA.guided);
  }
  if (mayAdvance) {
    if (kind === 'initial') candidateCriteria.push(GRAMMAR_MISSION_STABLE_CRITERIA.independent);
    else if (next.evidenceStage !== 'recall_5' || previous.evidenceStage !== 'recall_5') {
      candidateCriteria.push(GRAMMAR_MISSION_STABLE_CRITERIA.recall[
        Number(next.evidenceStage.slice('recall_'.length)) - 1]);
    }
  }
  const unlockedCriteria = candidateCriteria.filter((id) => !next.unlockedCriteria.includes(id));
  next.unlockedCriteria.push(...unlockedCriteria);
  const changed = next.evidenceStage !== previous.evidenceStage
    || next.scheduleDueAt !== previous.scheduleDueAt
    || next.lastRecordedTeachingAt !== previous.lastRecordedTeachingAt
    || next.retryNotBefore !== previous.retryNotBefore
    || next.lastSuccessfulCheckAt !== previous.lastSuccessfulCheckAt
    || unlockedCriteria.length > 0;
  if (changed) next.revision += 1;
  const projection = grammarMissionReviewProjection(next, serverNow, { contentAvailable });
  return { ok: true, state: next, resultKind, reason, unlockedCriteria,
    evidenceStage: next.evidenceStage, reviewStatus: projection.reviewStatus,
    eligibleAt: projection.eligibleAt, advanced: mayAdvance };
}
