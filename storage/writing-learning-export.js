/** Export learners' own work; authored item banks and replay/internal state stay private. */
export function writingLearningSessionExport(row, { evidence } = {}) {
  const state = row.state;
  const control = ['control', 'delayed_control'].includes(state.phase);
  const hasTeachingEpoch = Boolean(evidence && Object.hasOwn(evidence, 'teachingEpoch'));
  const latestTeachingEpoch = Number.isSafeInteger(evidence?.teachingEpoch) && evidence.teachingEpoch >= 0
    ? evidence.teachingEpoch : 0;
  const interveningTeaching = control && hasTeachingEpoch
    && (state.block?.teachingEpoch ?? 0) !== latestTeachingEpoch;
  return {
    id: row.id, sourceAttemptId: row.source_attempt_id, goalId: row.goal_id,
    contentVersion: state.contentVersion, contentStatus: state.contentStatus,
    phase: state.phase, revision: state.revision, result: structuredClone(state.result ?? null),
    dueAt: state.dueAt ?? null,
    helpUsed: control ? state.block?.helpUsed === true || interveningTeaching
      : state.phase === 'result' && state.result?.assisted === true,
    createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

export function writingLearningEventExport(row) {
  return {
    eventId: row.event_id, sessionId: row.session_id, type: row.event_type,
    answer: row.answer ?? null, createdAt: row.created_at,
  };
}
