import crypto from 'node:crypto';
import {
  grammarMissionInitialIssueEligibility, grammarMissionRecallEligibleAt,
} from '../public/grammar-mission-domain.js';
import { grammarMissionManifestSchema } from '../validation/grammar-mission.js';
import { grammarMissionReviewEligible } from '../public/grammar-mission-review-policy.js';

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  }
  return value;
}

export function grammarMissionPayloadDigest(value, key) {
  if (typeof key !== 'string' || key.length < 32) throw new Error('GRAMMAR_MISSION_DIGEST_KEY_REQUIRED');
  return crypto.createHmac('sha256', key).update(JSON.stringify(canonical(value))).digest('hex');
}

export function grammarMissionRepositoryError(code, status = 409) {
  return Object.assign(new Error(code), { code, status });
}

export function grammarMissionPlanSummary(receipt) {
  const outcomes = receipt.canonicalOutcomes;
  const checkpoint = outcomes.filter((item) => ['initial', 'delayed', 'maintenance'].includes(item.role));
  return Object.freeze({ version: 'grammar-mission-summary-v1', grading: 'server_recomputed',
    receiptId: receipt.receiptId, missionId: receipt.missionId,
    objectiveId: receipt.objectiveRef.objectiveId, resultKind: receipt.resultKind,
    answered: outcomes.length, correct: outcomes.filter((item) => item.correct).length,
    checkpointAnswered: checkpoint.length,
    checkpointCorrect: checkpoint.filter((item) => item.correct).length,
    checkpointAssisted: checkpoint.filter((item) => item.assisted).length,
    acceptedAt: receipt.acceptedAt });
}

export function grammarMissionRewardEligible(manifest, envelope, resultKind) {
  if (!['independent_pass', 'independent_fail', 'guided', 'expired_practice'].includes(resultKind)) return false;
  if (!['completed', 'assisted_checkpoint'].includes(envelope.terminalReason)) return false;
  const role = manifest.mode === 'guided' || manifest.mode === 'offlineTraining'
    ? 'guided' : manifest.checkpointKind;
  const required = manifest.roleAssignments.filter((assignment) => assignment.role === role);
  return required.length > 0 && required.every((assignment) => envelope.answers.some((answer) => (
    answer.role === role && answer.ordinal === assignment.order
  )));
}

export function assertGrammarMissionItem(manifest, assignment, resolveItem) {
  const item = resolveItem(assignment.itemRef);
  if (!item || item.itemId !== assignment.itemRef.itemId
    || item.itemRevision !== assignment.itemRef.itemRevision
    || item.objectiveId !== manifest.objectiveRef.objectiveId
    || item.topicId !== manifest.topicId || item.familyId !== assignment.familyId
    || !item.roleEligibility?.includes(assignment.role)
    || !grammarMissionReviewEligible(item, item.itemRevision,
      assignment.itemRef.catalogVersion)) {
    throw grammarMissionRepositoryError('CATALOG_UNAVAILABLE', 409);
  }
  return item;
}

export function assertGrammarMissionIssue(manifest, requestIntent, current, now, exposure, resolveItem) {
  if (!grammarMissionManifestSchema.safeParse(manifest).success
    || requestIntent.mode !== manifest.mode
    || requestIntent.objectiveId !== manifest.objectiveRef.objectiveId
    || requestIntent.expectedObjectiveRevision !== manifest.expectedObjectiveRevision
    || manifest.issuedAt !== now) throw grammarMissionRepositoryError('VALIDATION_ERROR', 400);
  if (manifest.expectedObjectiveRevision !== (current?.revision || 0)
    || manifest.stageAtIssue !== (current?.evidenceStage || 'unseen')) {
    throw grammarMissionRepositoryError('STALE_EVIDENCE');
  }
  if (manifest.checkpointKind === 'initial') {
    const eligibility = grammarMissionInitialIssueEligibility(current, now);
    if (!eligibility.ok || !eligibility.available) {
      throw grammarMissionRepositoryError(eligibility.reason || 'INITIAL_QUOTA');
    }
  }
  if (['delayed', 'maintenance'].includes(manifest.checkpointKind)) {
    const due = grammarMissionRecallEligibleAt(current);
    if (due == null || manifest.eligibleAt !== due || now < due) {
      throw grammarMissionRepositoryError('NOT_DUE');
    }
  }
  const seen = new Set(exposure.map((assignment) => assignment.familyId));
  const families = new Set();
  for (const assignment of manifest.roleAssignments) {
    assertGrammarMissionItem(manifest, assignment, resolveItem);
    if (families.has(assignment.familyId)
      || (['initial', 'delayed', 'maintenance'].includes(assignment.role)
        && seen.has(assignment.familyId))) throw grammarMissionRepositoryError('CONTENT_EXHAUSTED');
    families.add(assignment.familyId);
  }
}
