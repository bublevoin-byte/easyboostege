-- A mission binds to one already claimed plan block before the pupil answers.
-- The receipt remains immutable; reconciliation is stored separately.
ALTER TABLE grammar_missions ADD COLUMN plan_binding JSONB;
ALTER TABLE grammar_mission_receipts ADD COLUMN plan_intent JSONB;
ALTER TABLE grammar_mission_participation ADD COLUMN summary JSONB;

ALTER TABLE adaptive_learning_execution_claims
  DROP CONSTRAINT adaptive_learning_execution_claims_attempt_type_check;
ALTER TABLE adaptive_learning_execution_claims
  ADD CONSTRAINT adaptive_learning_execution_claims_attempt_type_check
  CHECK (attempt_type IN ('module', 'writing', 'speaking', 'voice_tutor_repeat', 'grammar_mission'));
ALTER TABLE adaptive_learning_session_events
  DROP CONSTRAINT adaptive_learning_session_events_source_type_check;
ALTER TABLE adaptive_learning_session_events
  ADD CONSTRAINT adaptive_learning_session_events_source_type_check
  CHECK (source_type IN ('module', 'writing', 'speaking', 'voice_tutor_repeat', 'grammar_mission'));

CREATE INDEX grammar_missions_plan_block_idx
  ON grammar_missions (username, (plan_binding->>'sessionId'), (plan_binding->>'blockId'))
  WHERE plan_binding IS NOT NULL;
CREATE INDEX grammar_mission_receipts_pending_plan_idx
  ON grammar_mission_receipts (accepted_at, username, mission_id)
  WHERE plan_sync = 'pending' AND plan_intent IS NOT NULL;

-- Receipts written before this migration had no binding and cannot be attached later.
UPDATE grammar_mission_receipts SET plan_sync = 'not_applicable'
  WHERE plan_sync = 'pending' AND plan_intent IS NULL;
