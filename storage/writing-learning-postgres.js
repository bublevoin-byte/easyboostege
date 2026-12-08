import { writingLearningEventExport, writingLearningSessionExport } from './writing-learning-export.js';

function storageError(code, status) {
  const error = new Error(code);
  error.code = code;
  error.status = status;
  return error;
}

function snapshot(value) {
  return value == null ? null : structuredClone(value);
}

function timestamp(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error('WRITING_LEARNING_CLOCK_INVALID');
  return date.toISOString();
}

async function transaction(pool, run, { readOnly = false } = {}) {
  const client = await pool.connect();
  try {
    await client.query(readOnly ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch {}
    throw error;
  } finally {
    client.release();
  }
}

async function lockOwner(client, username, missingCode) {
  const owner = await client.query(
    'SELECT username FROM users WHERE username = $1 FOR UPDATE', [username],
  );
  if (!owner.rowCount) throw storageError(missingCode, 404);
}

async function creationReplay(client, username, requestId, requestHash) {
  const found = await client.query(
    `SELECT request_hash, response_snapshot FROM writing_learning_creation_requests
     WHERE username = $1 AND request_id = $2`,
    [username, requestId],
  );
  if (!found.rowCount) return null;
  const row = found.rows[0];
  if (row.request_hash !== requestHash) {
    throw storageError('WRITING_LEARNING_REQUEST_CONFLICT', 409);
  }
  return snapshot(row.response_snapshot);
}

async function readEvidence(client, username, goalId) {
  const found = await client.query(
    'SELECT evidence FROM writing_learning_evidence WHERE username = $1 AND goal_id = $2',
    [username, goalId],
  );
  return snapshot(found.rows[0]?.evidence);
}

async function saveCreation(client, username, candidate, id, response, now) {
  await client.query(
    `INSERT INTO writing_learning_creation_requests
       (username, request_id, request_hash, session_id, response_snapshot, created_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
    [username, candidate.requestId, candidate.requestHash, id, JSON.stringify(response), now],
  );
}

function assertState(state, { id = state?.id, revision = state?.revision } = {}) {
  if (!state || typeof state !== 'object' || Array.isArray(state)
    || typeof state.id !== 'string' || state.id !== id
    || !Number.isSafeInteger(state.revision) || state.revision < 0
    || state.revision !== revision) {
    throw new Error('WRITING_LEARNING_STATE_INVALID');
  }
}

export function createPostgresWritingLearningStore(pool) {
  async function getWritingLearningSession(username, id) {
    const found = await pool.query(
      'SELECT state FROM writing_learning_sessions WHERE username = $1 AND id = $2',
      [username, id],
    );
    return snapshot(found.rows[0]?.state);
  }

  async function getWritingLearningSourceSession(username, sourceAttemptId, goalId) {
    const found = await pool.query(
      `SELECT state FROM writing_learning_sessions
       WHERE username = $1 AND source_attempt_id = $2 AND goal_id = $3`,
      [username, sourceAttemptId, goalId],
    );
    return snapshot(found.rows[0]?.state);
  }

  async function getWritingLearningCreationReplay(username, requestId, requestHash) {
    return creationReplay(pool, username, requestId, requestHash);
  }

  async function getWritingLearningEvidence(username, goalId) {
    return readEvidence(pool, username, goalId);
  }

  async function createWritingLearningSession(username, candidate, makeState) {
    return transaction(pool, async (client) => {
      await lockOwner(client, username, 'WRITING_LEARNING_SOURCE_NOT_FOUND');
      const replay = await creationReplay(client, username, candidate.requestId, candidate.requestHash);
      if (replay !== null) return replay;
      const now = timestamp(candidate.now);
      const existing = await client.query(
        `SELECT id, revision, state, response_snapshot FROM writing_learning_sessions
         WHERE username = $1 AND source_attempt_id = $2 AND goal_id = $3 FOR UPDATE`,
        [username, candidate.sourceAttemptId, candidate.goalId],
      );
      if (existing.rowCount) {
        const row = existing.rows[0];
        const evidence = await readEvidence(client, username, candidate.goalId);
        const { response } = await makeState(evidence, snapshot(row.state));
        await client.query(
          `UPDATE writing_learning_sessions SET response_snapshot = $3::jsonb
           WHERE username = $1 AND id = $2`,
          [username, row.id, JSON.stringify(response)],
        );
        await saveCreation(client, username, candidate, row.id, response, now);
        return snapshot(response);
      }
      const source = await client.query(
        `SELECT id FROM writing_attempts
         WHERE username = $1 AND id = $2 AND status = 'completed' AND task_type = 'writing_37'`,
        [username, candidate.sourceAttemptId],
      );
      if (!source.rowCount) throw storageError('WRITING_LEARNING_SOURCE_NOT_FOUND', 404);
      const evidence = await readEvidence(client, username, candidate.goalId);
      const { state, response, evidence: nextEvidence } = await makeState(evidence);
      assertState(state);
      await client.query(
        `INSERT INTO writing_learning_sessions
           (id, username, source_attempt_id, goal_id, revision, state, response_snapshot,
            created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $8)`,
        [state.id, username, candidate.sourceAttemptId, candidate.goalId, state.revision,
          JSON.stringify(state), JSON.stringify(response), now],
      );
      if (nextEvidence != null) {
        await client.query(
          `INSERT INTO writing_learning_evidence (username, goal_id, evidence, updated_at)
           VALUES ($1, $2, $3::jsonb, $4)
           ON CONFLICT (username, goal_id) DO UPDATE
             SET evidence = EXCLUDED.evidence, updated_at = EXCLUDED.updated_at`,
          [username, candidate.goalId, JSON.stringify(nextEvidence), now],
        );
      }
      await saveCreation(client, username, candidate, state.id, response, now);
      return snapshot(response);
    });
  }

  async function mutateWritingLearningSession(username, id, candidate, applyEvent) {
    return transaction(pool, async (client) => {
      await lockOwner(client, username, 'WRITING_LEARNING_SESSION_NOT_FOUND');
      const found = await client.query(
        'SELECT * FROM writing_learning_sessions WHERE username = $1 AND id = $2 FOR UPDATE',
        [username, id],
      );
      if (!found.rowCount) throw storageError('WRITING_LEARNING_SESSION_NOT_FOUND', 404);
      const row = found.rows[0];
      const prior = await client.query(
        `SELECT request_hash, response_snapshot FROM writing_learning_events
         WHERE username = $1 AND session_id = $2 AND event_id = $3`,
        [username, id, candidate.eventId],
      );
      if (prior.rowCount) {
        if (prior.rows[0].request_hash !== candidate.requestHash) {
          throw storageError('WRITING_LEARNING_REQUEST_CONFLICT', 409);
        }
        return snapshot(prior.rows[0].response_snapshot);
      }
      if (Number(row.revision) !== candidate.expectedRevision) {
        throw storageError('WRITING_LEARNING_REVISION_CONFLICT', 409);
      }
      const now = timestamp(candidate.now);
      const currentEvidence = await readEvidence(client, username, row.goal_id);
      const { state, evidence, response } = await applyEvent(snapshot(row.state), currentEvidence);
      assertState(state, { id, revision: Number(row.revision) + 1 });
      const updated = await client.query(
        `UPDATE writing_learning_sessions
         SET revision = $3, state = $4::jsonb, response_snapshot = $5::jsonb, updated_at = $6
         WHERE username = $1 AND id = $2 AND revision = $7 RETURNING id`,
        [username, id, state.revision, JSON.stringify(state), JSON.stringify(response),
          now, row.revision],
      );
      if (!updated.rowCount) throw storageError('WRITING_LEARNING_REVISION_CONFLICT', 409);
      if (evidence != null) {
        await client.query(
          `INSERT INTO writing_learning_evidence (username, goal_id, evidence, updated_at)
           VALUES ($1, $2, $3::jsonb, $4)
           ON CONFLICT (username, goal_id) DO UPDATE
             SET evidence = EXCLUDED.evidence, updated_at = EXCLUDED.updated_at`,
          [username, row.goal_id, JSON.stringify(evidence), now],
        );
      }
      await client.query(
        `INSERT INTO writing_learning_events
           (username, session_id, event_id, request_hash, event_type, answer,
            response_snapshot, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
        [username, id, candidate.eventId, candidate.requestHash, candidate.event.type,
          candidate.event.answer ?? null, JSON.stringify(response), now],
      );
      return snapshot(response);
    });
  }

  async function exportWritingLearningData(username) {
    return transaction(pool, async (client) => {
      const sessions = await client.query(
        'SELECT * FROM writing_learning_sessions WHERE username = $1 ORDER BY created_at, id',
        [username],
      );
      const events = await client.query(
        `SELECT session_id, event_id, event_type, answer, created_at FROM writing_learning_events
         WHERE username = $1 ORDER BY created_at, session_id, event_id`,
        [username],
      );
      const evidence = await client.query(
        'SELECT goal_id, evidence FROM writing_learning_evidence WHERE username = $1 ORDER BY goal_id',
        [username],
      );
      const evidenceByGoal = new Map(evidence.rows.map((row) => [row.goal_id, row.evidence]));
      return {
        writing_learning_sessions: sessions.rows.map((row) => writingLearningSessionExport({
          ...row, source_attempt_id: Number(row.source_attempt_id),
          created_at: timestamp(row.created_at), updated_at: timestamp(row.updated_at),
        }, { evidence: evidenceByGoal.get(row.goal_id) })),
        writing_learning_events: events.rows.map((row) => writingLearningEventExport({
          ...row, created_at: timestamp(row.created_at),
        })),
        writing_learning_evidence: evidence.rows.map((row) => snapshot(row.evidence)),
      };
    }, { readOnly: true });
  }

  return {
    getWritingLearningSession,
    getWritingLearningSourceSession,
    getWritingLearningCreationReplay,
    getWritingLearningEvidence,
    createWritingLearningSession,
    mutateWritingLearningSession,
    exportWritingLearningData,
  };
}
