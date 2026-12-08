import crypto from 'node:crypto';
import { createGrammarMissionRegistry, selectForm, validatePack } from '../public/grammar-mission-content.js';
import { grammarMissionReviewEligible } from '../public/grammar-mission-review-policy.js';
import { pilotGrammarMissionPack } from '../public/grammar-mission-packs/index.js';
import { GRAMMAR_MISSION_LIMITS, GRAMMAR_MISSION_POLICY_VERSION,
  grammarMissionInitialIssueEligibility, grammarMissionRecallEligibleAt,
  grammarMissionReviewProjection, grammarMissionSupportIsSubstantive } from '../public/grammar-mission-domain.js';
import { grammarMissionRepositoryError } from '../storage/grammar-mission-contract.js';
import { grammarMissionRecordedSupportKinds } from './grammar-mission-retention.js';
import { grammarMissionCompletionEnvelopeSchema } from '../validation/grammar-mission.js';
import { createOwnerTestGrammarMissionCatalog } from './grammar-mission-owner-test-catalog.js';

export const PILOT_GRAMMAR_OBJECTIVE = 'g3.finished_past_vs_present';
const PLAN_LOG_CODES = new Set([
  'ADAPTIVE_PROFILE_RETRY_REQUIRED', 'ADAPTIVE_PLAN_RECALCULATION_CONFLICT',
  'ADAPTIVE_SESSION_REVISION_CONFLICT', 'ADAPTIVE_SESSION_BLOCK_NOT_CURRENT',
  'ADAPTIVE_SESSION_ATTEMPT_NOT_BOUND', 'ADAPTIVE_SESSION_ATTEMPT_MISMATCH',
  'ADAPTIVE_SESSION_BLOCK_ALREADY_COMPLETED', 'ADAPTIVE_SESSION_NOT_FOUND',
  'ADAPTIVE_BASE_REQUIRED', 'ADAPTIVE_PREMIUM_REQUIRED',
]);
export function grammarMissionPlanLogCode(error) {
  const code = error?.code || error?.message;
  return typeof code === 'string' && PLAN_LOG_CODES.has(code) ? code : 'RECONCILE_FAILED';
}
export function grammarMissionObjectiveTitle(objectiveId) {
  return objectiveId === PILOT_GRAMMAR_OBJECTIVE
    ? 'Выбрать время по смыслу ситуации' : 'Грамматика · учебная цель';
}
const defaultCatalog = createGrammarMissionRegistry(pilotGrammarMissionPack());

function shuffledCheckpoint(assignments) {
  if (assignments.length < 2) return assignments;
  const shuffled = [...assignments];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swap = crypto.randomInt(index + 1);
    [shuffled[index], shuffled[swap]] = [shuffled[swap], shuffled[index]];
  }
  if (shuffled.every((entry, index) => entry.itemRef.itemId === assignments[index].itemRef.itemId)) {
    shuffled.push(shuffled.shift());
  }
  return shuffled;
}

export function createGrammarMissionService({ db, enabled = false, allowlist = [],
  approvedCatalogVersion = '', contentMode = 'reviewed', ownerTestPackSha256 = '',
  catalog = defaultCatalog,
  missionId = () => crypto.randomUUID(), serverToken = () => crypto.randomBytes(32).toString('base64url'),
  now = () => Date.now(),
} = {}) {
  if (!['reviewed', 'owner_test'].includes(contentMode)) throw new Error('GRAMMAR_MISSION_CONTENT_MODE');
  const reviewedCatalog = catalog;
  const ownerTest = createOwnerTestGrammarMissionCatalog({
    enabled, expectedSourceSha256: ownerTestPackSha256, allowlist,
  });
  if (contentMode === 'owner_test') catalog = ownerTest.catalog;
  if (!db || !catalog) throw new Error('GRAMMAR_MISSION_SERVICE_CONFIG');
  const catalogForVersion = (version) => version === ownerTest.catalog.version
    ? ownerTest.catalog : version === reviewedCatalog.version ? reviewedCatalog : null;
  const resolveHistoricalItem = (ref) => catalogForVersion(ref?.catalogVersion)?.resolveItem(ref) || null;
  const eligibleRevision = (row, revision) => grammarMissionReviewEligible(row,
    revision, catalog.version);
  const objective = catalog.objectives.find((entry) => entry.objectiveId === PILOT_GRAMMAR_OBJECTIVE);
  const objectiveRef = objective && { objectiveId: objective.objectiveId,
    objectiveRevision: objective.objectiveRevision };
  const rolloutAllowsPilot = enabled && approvedCatalogVersion !== ''
    && approvedCatalogVersion === catalog.version
    && Array.isArray(allowlist) && allowlist.some((entry) => entry?.topicId === objective?.topicId
      && entry.objectiveId === PILOT_GRAMMAR_OBJECTIVE);
  const contentApproved = validatePack(catalog).issuable;
  const issuanceAvailable = rolloutAllowsPilot && contentApproved
    && (contentMode !== 'owner_test' || ownerTest.issuanceAllowed);

  function historySummary(row) {
    const receipt = row.receipt;
    const roles = new Set(receipt.canonicalOutcomes.map((outcome) => outcome.role));
    const workType = roles.has('maintenance') || roles.has('delayed')
      || (roles.size === 0 && ['delayed', 'maintenance'].includes(row.mode)) ? 'delayed'
      : roles.has('initial') || (roles.size === 0 && row.mode === 'initial') ? 'initial' : 'training';
    const assistanceState = receipt.canonicalOutcomes.some((outcome) => outcome.assisted)
      || row.recordedSupportKinds?.some(grammarMissionSupportIsSubstantive) ? 'used'
      : row.recordedSupportKinds ? 'none_recorded' : 'unknown';
    return { missionId: row.missionId, receiptId: receipt.receiptId,
      acceptedAt: receipt.acceptedAt, objectiveRef: receipt.objectiveRef,
      objectiveTitle: catalogForVersion(receipt.catalogVersion)?.resolveObjective(receipt.objectiveRef)?.titleRu
        || grammarMissionObjectiveTitle(receipt.objectiveRef.objectiveId),
      catalogVersion: receipt.catalogVersion, policyVersion: receipt.policyVersion,
      workType, assistanceState,
      resultKind: receipt.resultKind, evidenceStage: receipt.evidenceStage,
      reviewStatus: receipt.reviewStatus, planSync: row.planStatus || 'not_applicable',
      planTarget: row.planTarget || null,
      syncState: 'confirmed', answerCount: receipt.canonicalOutcomes.length,
      resultCode: row.resultCode || null };
  }

  function historicalAnswer(answer, receipt) {
    const item = resolveHistoricalItem(answer.itemRef);
    const outcome = receipt.canonicalOutcomes.find((row) => row.answerId === answer.answerId);
    const raw = answer.action === 'dont_know' ? null : answer.rawAnswer;
    const selected = answer.selectedOptionId && item?.options?.find((option) =>
      option.optionId === answer.selectedOptionId);
    return { answerId: answer.answerId, role: answer.role, ordinal: answer.ordinal,
      noveltyAtIssue: ['initial', 'delayed', 'maintenance'].includes(answer.role)
        ? 'new_checkpoint_family' : 'not_claimed',
      itemRef: answer.itemRef, action: answer.action, rawAnswer: raw,
      selectedOptionText: selected?.textEn || null,
      supportKinds: answer.supportEvents.map((event) => event.kind),
      shownHelp: answer.supportEvents.map((event) => ({ kind: event.kind,
        text: !item ? null : event.kind === 'context_hint' ? item.feedbackRu.contextClue
          : event.kind === 'rule' ? item.feedbackRu.principle
            : event.kind === 'answer_reveal'
              ? `${item.feedbackRu.change} ${item.feedbackRu.workedSentence}` : null })),
      assisted: Boolean(outcome?.assisted), correct: outcome?.correct ?? null,
      contentAvailable: Boolean(item),
      ...(item ? { promptRu: item.promptRu, contextEn: item.contextEn,
        acceptedVariants: item.responseKind === 'choice'
          ? item.acceptedVariants.map((variant) => item.options.find((option) =>
            option.optionId === variant)?.textEn || variant)
          : item.acceptedVariants, feedbackRu: item.feedbackRu } : {}) };
  }

  async function recentKnownCheckpointWeakness(owner) {
    let cursor = null;
    const visited = new Set();
    let pagesRead = 0;
    do {
      const page = await db.getGrammarMissionHistory(owner, { cursor, limit: 20 });
      pagesRead += 1;
      for (const row of page.items) {
        const receipt = row.receipt;
        if (receipt.objectiveRef?.objectiveId !== PILOT_GRAMMAR_OBJECTIVE) continue;
        const checkpoint = receipt.canonicalOutcomes.filter((outcome) =>
          ['initial', 'delayed', 'maintenance'].includes(outcome.role));
        if (receipt.resultKind === 'independent_pass' && checkpoint.length) {
          return { practiceRecommended: false, historyComplete: true };
        }
        if (receipt.catalogVersion !== catalog.version || receipt.resultKind !== 'independent_fail') continue;
        if (checkpoint.some((outcome) => !outcome.assisted && !outcome.correct
          && outcome.diagnosis === 'known_error')) {
          return { practiceRecommended: true, historyComplete: true };
        }
      }
      cursor = page.nextCursor;
      if (cursor && visited.has(cursor)) break;
      if (cursor) visited.add(cursor);
    } while (cursor && pagesRead < 100);
    return { practiceRecommended: false, historyComplete: !cursor };
  }

  function freshForm(mode, exposure, at, state) {
    return selectForm({ registry: catalog, objectiveRef, mode,
      checkpointKind: mode === 'guided' ? undefined : mode,
      exposure: { seenFamilyIds: mode === 'guided' ? [] : exposure.map((entry) => entry.familyId),
        lastInitialIssuedAt: state?.lastInitialIssuedAt,
        retryNotBefore: state?.retryNotBefore }, now: at }).ok;
  }

  function approvedOfflinePlan(manifest) {
    const planCatalog = catalogForVersion(manifest.catalogVersion);
    if (!planCatalog || manifest.catalogVersion !== planCatalog.version
      || manifest.topicId !== objective?.topicId
      || manifest.objectiveRef.objectiveId !== objectiveRef?.objectiveId
      || manifest.objectiveRef.objectiveRevision !== objectiveRef?.objectiveRevision) return false;
    return planCatalog.forms.some((form) => form.mode === 'guided' && form.checkpointKind === null
      && grammarMissionReviewEligible(form, form.formRevision, planCatalog.version)
      && form.objectiveRef.objectiveId === manifest.objectiveRef.objectiveId
      && form.objectiveRef.objectiveRevision === manifest.objectiveRef.objectiveRevision
      && form.roleAssignments.length === manifest.roleAssignments.length
      && form.roleAssignments.every((assignment, index) => {
        const supplied = manifest.roleAssignments[index];
        const item = planCatalog.resolveItem(assignment.itemRef);
        return grammarMissionReviewEligible(item, item?.itemRevision, planCatalog.version)
          && assignment.order === supplied.order && assignment.role === supplied.role
          && assignment.familyId === supplied.familyId
          && assignment.itemRef.catalogVersion === supplied.itemRef.catalogVersion
          && assignment.itemRef.itemId === supplied.itemRef.itemId
          && assignment.itemRef.itemRevision === supplied.itemRef.itemRevision
          && (assignment.optionIdsInOrder?.length || 0) === (supplied.optionIdsInOrder?.length || 0)
          && (!assignment.optionIdsInOrder || assignment.optionIdsInOrder.every((id) =>
            supplied.optionIdsInOrder.includes(id)));
      }));
  }

  function createManifest(requestIntent) {
    return ({ now, objective: state, exposure }) => {
      if (!rolloutAllowsPilot || !objectiveRef || requestIntent.objectiveId !== PILOT_GRAMMAR_OBJECTIVE) {
        throw grammarMissionRepositoryError('ROLLOUT_DISABLED', 403);
      }
      if (!contentApproved) throw grammarMissionRepositoryError('CATALOG_UNAVAILABLE');
      if (contentMode === 'owner_test' && !ownerTest.issuanceAllowed) {
        throw grammarMissionRepositoryError('CATALOG_UNAVAILABLE');
      }
      if (requestIntent.resume) throw grammarMissionRepositoryError('MISSION_NOT_FOUND', 404);
      if (requestIntent.expectedObjectiveRevision !== (state?.revision || 0)) {
        throw grammarMissionRepositoryError('STALE_EVIDENCE');
      }
      const mode = requestIntent.mode;
      let eligibleAt = null;
      if (mode === 'initial') {
        const eligibility = grammarMissionInitialIssueEligibility(state, now);
        if (!eligibility.ok || !eligibility.available) {
          throw grammarMissionRepositoryError(eligibility.reason || 'INITIAL_QUOTA');
        }
      }
      if (mode === 'delayed' || mode === 'maintenance') {
        eligibleAt = grammarMissionRecallEligibleAt(state);
        if (eligibleAt == null || now < eligibleAt
          || (mode === 'maintenance') !== (state?.evidenceStage === 'recall_5')) {
          throw grammarMissionRepositoryError('NOT_DUE');
        }
      }
      const selected = selectForm({ registry: catalog, objectiveRef, mode,
        checkpointKind: mode === 'guided' ? undefined : mode,
        exposure: { seenFamilyIds: mode === 'guided' ? [] : exposure.map((entry) => entry.familyId),
          lastInitialIssuedAt: state?.lastInitialIssuedAt,
          retryNotBefore: state?.retryNotBefore }, now });
      if (!selected.ok) {
        throw grammarMissionRepositoryError(selected.code === 'content_not_approved'
          ? 'CATALOG_UNAVAILABLE' : selected.code);
      }
      const form = selected.form;
      let checkpointKind = form.checkpointKind;
      let checkpointUnavailableReason;
      let roleAssignments = mode === 'guided' ? form.roleAssignments : shuffledCheckpoint(form.roleAssignments);
      if (mode === 'guided') {
        const eligibility = grammarMissionInitialIssueEligibility(state, now);
        const initial = eligibility.available && selectForm({ registry: catalog, objectiveRef,
          mode: 'initial', checkpointKind: 'initial',
          exposure: { seenFamilyIds: [...exposure.map((entry) => entry.familyId),
            ...form.roleAssignments.map((entry) => entry.familyId)],
          lastInitialIssuedAt: state?.lastInitialIssuedAt }, now });
        if (initial?.ok) {
          checkpointKind = 'initial';
          roleAssignments = [...form.roleAssignments, ...shuffledCheckpoint(initial.form.roleAssignments).map((entry) => ({
            ...entry, order: entry.order + form.roleAssignments.length,
          }))];
        } else {
          checkpointUnavailableReason = eligibility.available ? 'content_unavailable'
            : eligibility.reason === 'ALREADY_INDEPENDENT' ? 'already_independent' : 'quota';
        }
      }
      roleAssignments = roleAssignments.map((entry, order) => ({ ...entry, order }));
      const token = serverToken();
      const draft = {
        schemaVersion: 1, missionId: missionId(), objectiveRef, topicId: objective.topicId,
        policyVersion: GRAMMAR_MISSION_POLICY_VERSION, catalogVersion: catalog.version,
        mode, checkpointKind,
        ...(checkpointUnavailableReason ? { checkpointUnavailableReason } : {}),
        stageAtIssue: state?.evidenceStage || 'unseen',
        expectedObjectiveRevision: state?.revision || 0,
        issuedAt: now, expiresAt: now + GRAMMAR_MISSION_LIMITS.manifestLifetimeMs,
        eligibleAt, roleAssignments, serverToken: token,
      };
      const manifestDigest = crypto.createHash('sha256').update(JSON.stringify(draft)).digest('hex');
      return { ...draft, manifestDigest };
    };
  }

  return Object.freeze({
    issuanceAvailable() { return issuanceAvailable; },
    catalog() {
      if (!contentApproved) {
        throw grammarMissionRepositoryError('CATALOG_UNAVAILABLE');
      }
      const forms = catalog.forms.filter((form) => eligibleRevision(form, form.formRevision)
        && form.roleAssignments.every((entry) => {
          const item = catalog.resolveItem(entry.itemRef);
          return eligibleRevision(item, item?.itemRevision);
        }));
      const refs = new Set(forms.flatMap((form) => form.roleAssignments.map((entry) =>
        `${entry.itemRef.itemId}@${entry.itemRef.itemRevision}`)));
      const items = catalog.items.filter((item) => refs.has(`${item.itemId}@${item.itemRevision}`));
      return { version: catalog.version, objectives: catalog.objectives, items, forms,
        contentReview: contentMode === 'owner_test' ? 'owner_test' : 'approved' };
    },
    async issue(owner, request) {
      return db.issueGrammarMission(owner, { requestId: request.requestId,
        requestIntent: { mode: request.mode, objectiveId: request.objectiveId,
          expectedObjectiveRevision: request.expectedObjectiveRevision, resume: request.resume },
        createManifest: createManifest(request), resolveItem: (ref) => catalog.resolveItem(ref) });
    },
    async complete(owner, envelope) {
      const parsed = grammarMissionCompletionEnvelopeSchema.safeParse(envelope);
      if (!parsed.success) throw grammarMissionRepositoryError('VALIDATION_ERROR', 400);
      if (parsed.data.offlineTraining === true && !approvedOfflinePlan(parsed.data.localManifest)
        && !await db.getGrammarMissionReceipt(owner, parsed.data.missionId)) {
        throw grammarMissionRepositoryError('CATALOG_UNAVAILABLE');
      }
      return db.completeGrammarMission(owner, parsed.data,
        { resolveItem: resolveHistoricalItem });
    },
    async bindPlan(owner, missionId, binding) {
      return db.bindGrammarMissionPlan(owner, missionId, binding);
    },
    async planStatus(owner, missionId) {
      return db.getGrammarMissionPlanStatus(owner, missionId);
    },
    async planForBlock(owner, sessionId, blockId) {
      const row = await db.getGrammarMissionPlanForBlock(owner, sessionId, blockId);
      return row ? historySummary(row) : null;
    },
    async abandon(owner, missionId, expectedMissionRevision) {
      return db.abandonGrammarMission(owner, missionId, { expectedMissionRevision });
    },
    async receipt(owner, missionId) {
      return db.getGrammarMissionReceipt(owner, missionId);
    },
    async history(owner, options) {
      const page = await db.getGrammarMissionHistory(owner, options);
      return { items: page.items.map(historySummary), nextCursor: page.nextCursor };
    },
    async historyDetail(owner, missionId) {
      const row = await db.getGrammarMissionDetail(owner, missionId);
      if (!row) return null;
      const summary = historySummary({ ...row, missionId, mode: row.manifest.mode,
        checkpointKind: row.manifest.checkpointKind,
        recordedSupportKinds: row.recordedSupportKinds
          ?? grammarMissionRecordedSupportKinds(row.detail) });
      const detail = row.detail;
      return { ...summary, detailAvailable: Boolean(detail),
        retentionState: detail ? 'available' : 'summary_only',
        ...(detail ? { answers: detail.answers.map((answer) => historicalAnswer(answer, row.receipt)),
          supportKinds: detail.supportEvents.map((event) => event.kind),
          terminalReason: detail.terminalReason } : {}) };
    },
    async get(owner, id) {
      const record = await db.getGrammarMission(owner, id);
      if (!record) return null;
      return { ...record, status: record.status === 'active'
        && record.manifest.expiresAt <= now() ? 'expired' : record.status,
      ...(record.status === 'active' ? { recovery: 'ORIGINAL_LOCAL_JOURNAL_REQUIRED' } : {}) };
    },
    async active(owner) {
      const row = await db.getActiveGrammarMission(owner);
      if (!row) return null;
      return { ...row, status: row.manifest.expiresAt <= now() ? 'expired' : 'active',
        recovery: 'ORIGINAL_LOCAL_JOURNAL_REQUIRED' };
    },
    async objectives(owner) {
      const state = await db.getGrammarMissionObjective(owner, PILOT_GRAMMAR_OBJECTIVE);
      const serverNow = now();
      const initial = grammarMissionInitialIssueEligibility(state, serverNow);
      const exposure = await db.getGrammarMissionExposure(owner, PILOT_GRAMMAR_OBJECTIVE);
      const recallMode = state?.evidenceStage === 'recall_5' ? 'maintenance' : 'delayed';
      const recallContentAvailable = freshForm(recallMode, exposure,
        Math.max(serverNow, grammarMissionRecallEligibleAt(state) ?? serverNow), state);
      const review = grammarMissionReviewProjection(state, serverNow,
        { contentAvailable: recallContentAvailable });
      const initialContentAvailable = freshForm('initial', exposure, serverNow, state);
      const guidedContentAvailable = freshForm('guided', exposure, serverNow, state);
      const weakness = await recentKnownCheckpointWeakness(owner);
      const practiceRecommended = weakness.practiceRecommended;
      const recallAvailable = review.eligibleAt != null && serverNow >= review.eligibleAt
        && recallContentAvailable;
      const recommendation = recallAvailable
        ? { action: 'recall', mode: recallMode,
          reason: state?.retryNotBefore != null ? 'retry_after_practice'
            : recallMode === 'maintenance' ? 'maintenance_due'
              : serverNow >= review.eligibleAt + 86_400_000 ? 'scheduled_late' : 'scheduled_due',
          eligibleAt: review.eligibleAt }
        : review.reviewStatus === 'content_unavailable'
            ? { action: guidedContentAvailable ? 'practice' : 'none', mode: 'guided',
              reason: 'recall_content_exhausted', eligibleAt: review.eligibleAt }
          : practiceRecommended && guidedContentAvailable
            ? { action: 'practice', mode: 'guided', reason: 'diagnosed_error', eligibleAt: review.eligibleAt }
            : review.eligibleAt != null && serverNow < review.eligibleAt
              ? { action: guidedContentAvailable ? 'practice' : 'none', mode: 'guided',
                reason: state?.retryNotBefore != null ? 'retry_wait' : 'scheduled_early',
                eligibleAt: review.eligibleAt }
            : { action: guidedContentAvailable ? 'learn' : 'none', mode: 'guided',
              reason: guidedContentAvailable ? 'next_learning_step' : 'content_unavailable',
              eligibleAt: review.eligibleAt };
      return [{ objectiveRef, topicId: objective?.topicId || 3,
        evidenceStage: state?.evidenceStage || 'unseen', revision: state?.revision || 0,
        scheduleDueAt: state?.scheduleDueAt ?? null, lastRecordedTeachingAt: state?.lastRecordedTeachingAt ?? null,
        retryNotBefore: state?.retryNotBefore ?? null, initialEligibleAt: initial.eligibleAt,
        initialAvailable: initial.available && initialContentAvailable,
        initialUnavailableReason: initial.reason || (!initial.available ? 'INITIAL_QUOTA'
          : !initialContentAvailable ? 'CONTENT_EXHAUSTED' : null),
        recallEligibleAt: review.eligibleAt, reviewStatus: review.reviewStatus,
        recallAvailable, recallContentAvailable, guidedContentAvailable,
        serverNow, recommendation,
        practiceRecommended, weaknessHistoryComplete: weakness.historyComplete,
        issueEnabled: issuanceAvailable,
        contentApproved: contentMode === 'reviewed' && contentApproved,
        contentEligible: contentApproved,
        contentReview: contentMode === 'owner_test' ? 'owner_test' : 'approved' }];
    },
  });
}
