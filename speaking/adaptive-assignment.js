import crypto from 'node:crypto';
import { adaptiveSpeakingActivityMatchesTask, adaptiveSpeakingTask } from '../public/adaptive-speaking-tasks.js';

export function adaptiveSpeakingAssignmentId(username, sessionId, blockId, taskNumber) {
  const digest = crypto.createHash('sha256')
    .update(JSON.stringify(['aisy-speaking-block-v1', username, sessionId, blockId, taskNumber]))
    .digest('hex');
  // A distinct UUID version identifies assignments scoped to a specific study block.
  return [digest.slice(0, 8), digest.slice(8, 12), '8' + digest.slice(13, 16),
    '8' + digest.slice(17, 20), digest.slice(20, 32)].join('-');
}

export function checkedAdaptiveSpeakingAssignmentId(username, session, binding, taskNumber) {
  const block = session?.blocks?.find((item) => item.id === binding.blockId);
  const descriptor = adaptiveSpeakingTask(block?.contentRef);
  if (!session || session.status !== 'in_progress' || session.current_block_id !== binding.blockId
    || Number(session.execution_revision) !== binding.expectedRevision
    || block?.kind !== 'learning' || block.module !== 'speaking' || block.launch?.kind !== 'speaking_task'
    || block.launch.taskNumber !== taskNumber || descriptor?.taskNumber !== taskNumber
    || descriptor?.skillId !== block.skillId || !adaptiveSpeakingActivityMatchesTask(block.activityId, taskNumber)) {
    throw staleAdaptiveSpeakingAssignment();
  }
  return adaptiveSpeakingAssignmentId(username, session.id, block.id, taskNumber);
}

export function staleAdaptiveSpeakingAssignment() {
  return Object.assign(new Error('The active speaking assignment has changed'), { code: 'SPEAKING_ADAPTIVE_ASSIGNMENT_STALE' });
}

export function speakingAssignmentMatchesExecution(assignment, username, sessionId, blockId, taskNumber, claimIssuedAt) {
  return assignment.id[14] === '8'
    ? assignment.id === adaptiveSpeakingAssignmentId(username, sessionId, blockId, taskNumber)
    : new Date(assignment.assigned_at) >= new Date(claimIssuedAt);
}
