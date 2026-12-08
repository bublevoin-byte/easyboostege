// Pure Grammar Mission state transitions. The caller commits effects before displaying the new snapshot.
import { GRAMMAR_MISSION_LIMITS, GRAMMAR_MISSION_SUBSTANTIVE_SUPPORT,
  grammarMissionQuestionInstanceId, grammarMissionRolePlan } from './grammar-mission-domain.js';
import { grade } from './grammar-mission-grading.js';

const checkpointRoles = new Set(['initial', 'delayed', 'maintenance']);
const uuid = /^(?:00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff|[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/iu;
const copy = (value) => structuredClone(value);
const rejected = (snapshot, code) => ({ snapshot, effects: [], code });
const accepted = (snapshot, effects = []) => ({ snapshot, effects });
const ordered = (manifest, role) => manifest.roleAssignments.filter((row) => row.role === role)
  .sort((a, b) => a.order - b.order);
const questionId = (missionId, row) => grammarMissionQuestionInstanceId(missionId, row.role, row.order);
const current = (snapshot) => snapshot.manifest.roleAssignments.find((row) =>
  questionId(snapshot.missionId, row) === snapshot.currentQuestionInstanceId);
const persisted = (snapshot) => [ { type: 'saveDraft', draft: snapshot }, { type: 'render' } ];

function coherentJournal(snapshot) {
  const { missionId, manifest, answers } = snapshot;
  const worked = ordered(manifest, 'worked');
  const guided = ordered(manifest, 'guided');
  const repairs = ordered(manifest, 'repair');
  const checkpoint = manifest.roleAssignments.filter((row) => checkpointRoles.has(row.role))
    .sort((a, b) => a.order - b.order);
  const max = (value, count) => Number.isSafeInteger(value) && value >= 0 && value <= count;
  if (!max(snapshot.workedIndex, worked.length) || !max(snapshot.guidedIndex, guided.length)
    || !max(snapshot.repairUsed, repairs.length) || !max(snapshot.checkpointIndex, checkpoint.length)
    || answers.length > GRAMMAR_MISSION_LIMITS.answerRecords
    || new Set(answers.map((row) => row.answerId)).size !== answers.length
    || new Set(answers.map((row) => row.questionInstanceId)).size !== answers.length) return false;
  for (const [index, answer] of answers.entries()) {
    const row = manifest.roleAssignments.find((entry) => entry.order === answer.ordinal);
    if (!row || row.role === 'worked' || row.role !== answer.role
      || questionId(missionId, row) !== answer.questionInstanceId
      || answer.localSequence !== index + 1) return false;
  }
  const count = (role) => answers.filter((answer) => answer.role === role).length;
  const has = (row) => answers.some((answer) => answer.questionInstanceId === questionId(missionId, row));
  const prefix = (rows, countDone) => rows.every((row, index) => has(row) === (index < countDone));
  const guidedCount = count('guided');
  const repairCount = count('repair');
  const checkpointCount = answers.filter((answer) => checkpointRoles.has(answer.role)).length;
  if (!prefix(guided, guidedCount) || !prefix(repairs, repairCount)
    || !prefix(checkpoint, checkpointCount)) return false;
  const phase = snapshot.phase === 'paused' ? snapshot.pausedFrom : snapshot.phase;
  const expects = (row) => row && snapshot.currentQuestionInstanceId === questionId(missionId, row);
  if (snapshot.phase === 'paused' && (!phase || phase === 'paused' || phase === 'result')) return false;
  if (phase === 'intro') return snapshot.currentQuestionInstanceId === null
    && answers.length === 0 && snapshot.workedIndex === 0;
  if (phase === 'worked') return expects(worked[snapshot.workedIndex])
    && snapshot.workedIndex < Math.min(2, worked.length) && answers.length === 0;
  if (phase === 'guided_question') return expects(guided[snapshot.guidedIndex])
    && guidedCount === snapshot.guidedIndex && repairCount === snapshot.repairUsed
    && checkpointCount === 0;
  if (phase === 'repair_question') return snapshot.repairReturn === true
    && expects(repairs[snapshot.repairUsed - 1]) && guidedCount === snapshot.guidedIndex + 1
    && repairCount === snapshot.repairUsed - 1 && checkpointCount === 0;
  if (phase === 'guided_feedback') {
    const row = snapshot.repairReturn ? repairs[snapshot.repairUsed - 1]
      : guided[snapshot.guidedIndex];
    return expects(row) && answers.some((answer) => answer.questionInstanceId === snapshot.currentQuestionInstanceId)
      && guidedCount === snapshot.guidedIndex + 1
      && repairCount === snapshot.repairUsed
      && checkpointCount === 0;
  }
  if (phase === 'guided_complete') return snapshot.currentQuestionInstanceId === null
    && guidedCount === guided.length && repairCount === snapshot.repairUsed
    && checkpointCount === 0;
  if (phase === 'checkpoint_intro') return snapshot.currentQuestionInstanceId === null
    && checkpoint.length > 0 && checkpointCount === 0
    && (manifest.mode !== 'guided' || guidedCount === guided.length);
  if (phase === 'checkpoint_question') return expects(checkpoint[snapshot.checkpointIndex])
    && checkpointCount === snapshot.checkpointIndex
    && (manifest.mode !== 'guided' || guidedCount === guided.length);
  if (phase === 'checkpoint_recorded') return expects(checkpoint[snapshot.checkpointIndex])
    && checkpointCount === snapshot.checkpointIndex + 1
    && answers.some((answer) => answer.questionInstanceId === snapshot.currentQuestionInstanceId);
  if (phase === 'checkpoint_complete' || phase === 'checkpoint_review')
    return snapshot.currentQuestionInstanceId === null && checkpointCount === checkpoint.length;
  if (phase === 'result') return snapshot.currentQuestionInstanceId === null
    && ['completed', 'partial', 'assisted_checkpoint', 'expired'].includes(snapshot.terminalReason);
  return false;
}

export function createGrammarMissionSnapshot(manifest) {
  const missionId = manifest?.missionId || manifest?.localMissionId;
  if (!uuid.test(missionId || '') || !grammarMissionRolePlan({ mode: manifest.mode,
    checkpointKind: manifest.checkpointKind, roleAssignments: manifest.roleAssignments,
    offlineTraining: manifest.mode === 'offlineTraining' }).ok) return null;
  return { missionId, manifest: copy(manifest), phase: 'intro', currentQuestionInstanceId: null,
    nextOrdinal: 0, guidedIndex: 0, workedIndex: 0, repairUsed: 0, repairReturn: false,
    checkpointIndex: 0, answers: [], supportEvents: [], assisted: false,
    checkpointAssisted: false, currentDraft: null, feedback: null, terminalReason: null,
    pausedFrom: null, actionIds: [] };
}

// A server summary is insufficient for resuming an unassisted block. Only the local
// outbox journal with its original manifest can be restored.
export function restoreGrammarMissionSnapshot(inspection, missionId) {
  const active = inspection?.active;
  const draft = active?.draft;
  if (!inspection?.ok || inspection.missing || !draft || draft.missionId !== missionId
    || !Array.isArray(draft.answers) || !Array.isArray(draft.actionIds)
    || !Array.isArray(draft.supportEvents) || !Array.isArray(active.fences)
    || draft.answers.some((row) => !row || typeof row !== 'object')
    || [...draft.supportEvents, ...active.fences].some((row) => !row || typeof row !== 'object'
      || !uuid.test(row.eventId || '') || typeof row.questionInstanceId !== 'string')
    || typeof draft.phase !== 'string' || !Number.isSafeInteger(draft.guidedIndex)
    || !Number.isSafeInteger(draft.repairUsed) || !Number.isSafeInteger(draft.checkpointIndex)
    || !Array.isArray(draft.manifest?.roleAssignments)
    || (active.assisted && !active.fences.length && !draft.supportEvents.length)
    || !grammarMissionRolePlan({ mode: draft.manifest.mode,
      checkpointKind: draft.manifest.checkpointKind,
      roleAssignments: draft.manifest.roleAssignments,
      offlineTraining: draft.manifest.mode === 'offlineTraining' }).ok)
    return { ok: false, code: 'UNKNOWN_LOCAL_HISTORY' };
  const snapshot = copy(draft);
  const fences = active.fences || [];
  for (const event of fences) {
    if (!snapshot.supportEvents.some((old) => old.eventId === event.eventId))
      snapshot.supportEvents.push(copy(event));
    if (checkpointRoles.has(snapshot.manifest.roleAssignments.find((row) =>
      questionId(missionId, row) === event.questionInstanceId)?.role)) snapshot.checkpointAssisted = true;
  }
  snapshot.assisted = Boolean(snapshot.assisted || active.assisted || fences.length);
  if (!coherentJournal(snapshot)) return { ok: false, code: 'UNKNOWN_LOCAL_HISTORY' };
  return { ok: true, snapshot, revision: inspection.revision };
}

export function grammarMissionCompletionEnvelope(snapshot, completionId) {
  if (snapshot?.phase !== 'result' || !uuid.test(completionId || '')
    || !snapshot.manifest?.manifestDigest)
    return null;
  const envelope = { schemaVersion: 1, missionId: snapshot.missionId, completionId,
    manifestDigest: snapshot.manifest.manifestDigest,
    terminalReason: snapshot.terminalReason, answers: copy(snapshot.answers),
    supportEvents: copy(snapshot.supportEvents) };
  if (snapshot.manifest.offlineTraining === true) {
    envelope.offlineTraining = true;
    envelope.localManifest = copy(snapshot.manifest);
  } else if (snapshot.manifest.serverToken) envelope.serverToken = snapshot.manifest.serverToken;
  return envelope;
}

export function transition(snapshot, action, content) {
  if (!snapshot?.manifest || !action || typeof action.type !== 'string')
    return rejected(snapshot, 'VALIDATION_ERROR');
  if (action.type === 'help') {
    const row = current(snapshot);
    const event = action.event;
    if (!row || !['worked', 'guided_question', 'repair_question', 'checkpoint_question'].includes(snapshot.phase)
      || !event || !GRAMMAR_MISSION_SUBSTANTIVE_SUPPORT.includes(event.kind)
      || event.questionInstanceId !== snapshot.currentQuestionInstanceId || !uuid.test(event.eventId || ''))
      return rejected(snapshot, 'VALIDATION_ERROR');
    if (snapshot.supportEvents.some((old) => old.eventId === event.eventId))
      return accepted(snapshot);
    if (!Number.isSafeInteger(action.expectedRevision)) return rejected(snapshot, 'REVISION_REQUIRED');
    return accepted(snapshot, [{ type: 'fenceAssistance', missionId: snapshot.missionId,
      event: copy(event), expectedRevision: action.expectedRevision }]);
  }
  if (action.type === 'help_confirmed') {
    const event = action.event;
    const durable = action.fence?.record?.active;
    if (!action.fence?.ok || durable?.draft?.missionId !== snapshot.missionId
      || !durable.fences?.some((row) => row.eventId === event?.eventId
        && row.kind === event.kind && row.questionInstanceId === event.questionInstanceId)
      || !event || event.questionInstanceId !== snapshot.currentQuestionInstanceId
      || !GRAMMAR_MISSION_SUBSTANTIVE_SUPPORT.includes(event.kind))
      return rejected(snapshot, 'FENCE_NOT_DURABLE');
    if (snapshot.supportEvents.some((old) => old.eventId === event.eventId)) return accepted(snapshot);
    const next = copy(snapshot);
    next.supportEvents.push(copy(event));
    next.assisted = true;
    if (checkpointRoles.has(current(next)?.role)) next.checkpointAssisted = true;
    return accepted(next, [{ type: 'revealHelp', event: copy(event) }, { type: 'render' }]);
  }
  const semanticAction = !['draft', 'pause', 'resume', 'partial'].includes(action.type);
  if (semanticAction && (!action.actionId || typeof action.actionId !== 'string'))
    return rejected(snapshot, 'ACTION_ID_REQUIRED');
  if (semanticAction && snapshot.actionIds.includes(action.actionId)) return accepted(snapshot);
  if (semanticAction && snapshot.actionIds.length >= 128) return rejected(snapshot, 'ACTION_LIMIT');
  const next = copy(snapshot);
  const worked = ordered(next.manifest, 'worked');
  const guided = ordered(next.manifest, 'guided');
  const repairs = ordered(next.manifest, 'repair');
  const checkpoint = next.manifest.roleAssignments.filter((row) => checkpointRoles.has(row.role))
    .sort((a, b) => a.order - b.order);
  const setQuestion = (row, phase) => {
    next.phase = phase;
    next.currentQuestionInstanceId = questionId(next.missionId, row);
    next.currentDraft = null;
    next.feedback = null;
  };
  const finish = (reason) => {
    next.phase = 'result'; next.currentQuestionInstanceId = null;
    next.currentDraft = null; next.feedback = null; next.terminalReason = reason;
  };

  if (action.type === 'pause' && next.phase !== 'result' && next.phase !== 'paused') {
    next.pausedFrom = next.phase; next.phase = 'paused';
  } else if (action.type === 'resume' && next.phase === 'paused') {
    next.phase = next.pausedFrom; next.pausedFrom = null;
  } else if (action.type === 'partial' && next.phase !== 'result') {
    finish('partial');
  } else if (action.type === 'next') {
    switch (next.phase) {
      case 'intro':
        if (worked.length) setQuestion(worked[0], 'worked');
        else if (guided.length) setQuestion(guided[0], 'guided_question');
        else { next.phase = 'checkpoint_intro'; next.currentQuestionInstanceId = null; }
        break;
      case 'worked':
        next.workedIndex += 1;
        if (next.workedIndex < Math.min(2, worked.length)) setQuestion(worked[next.workedIndex], 'worked');
        else { next.phase = 'guided_question'; setQuestion(guided[0], 'guided_question'); }
        break;
      case 'guided_feedback':
        if (next.repairReturn) {
          next.repairReturn = false;
          next.guidedIndex += 1;
        } else if (next.feedback?.needsRepair && next.repairUsed < repairs.length) {
          setQuestion(repairs[next.repairUsed], 'repair_question');
          next.repairUsed += 1;
          next.repairReturn = true;
          break;
        } else next.guidedIndex += 1;
        if (next.guidedIndex < guided.length) setQuestion(guided[next.guidedIndex], 'guided_question');
        else { next.phase = 'guided_complete'; next.currentQuestionInstanceId = null; next.feedback = null; }
        break;
      case 'guided_complete':
        if (checkpoint.length) { next.phase = 'checkpoint_intro'; next.nextOrdinal = 0; }
        else finish('completed');
        break;
      case 'checkpoint_intro':
        if (checkpoint.length) setQuestion(checkpoint[0], 'checkpoint_question');
        else return rejected(snapshot, 'NO_CHECKPOINT');
        break;
      case 'checkpoint_recorded':
        next.checkpointIndex += 1;
        if (next.checkpointIndex < checkpoint.length)
          setQuestion(checkpoint[next.checkpointIndex], 'checkpoint_question');
        else { next.phase = 'checkpoint_complete'; next.currentQuestionInstanceId = null; }
        break;
      case 'checkpoint_review': finish(next.checkpointAssisted ? 'assisted_checkpoint' : 'completed'); break;
      default: return rejected(snapshot, 'INVALID_TRANSITION');
    }
  } else if (action.type === 'decline_checkpoint' && next.phase === 'checkpoint_intro'
    && next.manifest.mode === 'guided') finish('completed');
  else if (action.type === 'review' && next.phase === 'checkpoint_complete') {
    next.phase = 'checkpoint_review';
  } else if (action.type === 'draft' && ['guided_question', 'repair_question', 'checkpoint_question']
    .includes(next.phase)) next.currentDraft = copy(action.value);
  else if (['check', 'dont_know', 'skip'].includes(action.type)
    && ['guided_question', 'repair_question', 'checkpoint_question'].includes(next.phase)) {
    const row = current(next);
    const isCheckpoint = checkpointRoles.has(row?.role);
    if (!row || !uuid.test(action.answerId || '')
      || next.answers.some((answer) => answer.answerId === action.answerId))
      return rejected(snapshot, 'VALIDATION_ERROR');
    if (next.answers.length >= GRAMMAR_MISSION_LIMITS.answerRecords) return rejected(snapshot, 'ANSWER_LIMIT');
    const item = content?.resolveItem?.(row.itemRef);
    if (!item) return rejected(snapshot, 'CATALOG_UNAVAILABLE');
    const dontKnow = action.type !== 'check';
    const value = action.value === undefined ? next.currentDraft : action.value;
    const graded = dontKnow ? null : grade(row.itemRef, value, { catalog: content });
    if (!dontKnow && graded.status !== 'graded') return rejected(snapshot, 'INVALID_RESPONSE');
    const supportEvents = next.supportEvents.filter((event) =>
      event.questionInstanceId === next.currentQuestionInstanceId);
    const record = { answerId: action.answerId, itemRef: copy(row.itemRef),
      questionInstanceId: next.currentQuestionInstanceId, role: row.role, ordinal: row.order,
      supportEvents, action: dontKnow ? 'dont_know' : 'answered',
      localSequence: next.answers.length + 1 };
    if (!dontKnow) {
      record.rawAnswer = item.responseKind === 'choice' ? value.selectedOptionId : copy(value);
      if (item.responseKind === 'choice') record.selectedOptionId = value.selectedOptionId;
    }
    next.answers.push(record);
    next.nextOrdinal = isCheckpoint ? next.checkpointIndex + 1
      : next.answers.filter((answer) => answer.role === row.role).length;
    next.currentDraft = null;
    if (isCheckpoint) {
      next.phase = 'checkpoint_recorded';
      next.feedback = null;
    } else {
      next.phase = 'guided_feedback';
      next.feedback = { grade: graded, needsRepair: row.role === 'guided'
        && (!graded?.correct) && next.repairUsed < repairs.length };
    }
  } else return rejected(snapshot, 'INVALID_TRANSITION');
  if (semanticAction) next.actionIds.push(action.actionId);
  return accepted(next, persisted(next));
}
