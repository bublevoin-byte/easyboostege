-- Conversations share the atomic voice quota ledger, but never carry graded evidence.
ALTER TABLE voice_tutor_sessions
  ADD COLUMN IF NOT EXISTS session_kind VARCHAR(20) NOT NULL DEFAULT 'error_tutor';
ALTER TABLE voice_tutor_sessions
  ADD CONSTRAINT voice_tutor_session_kind CHECK (session_kind IN ('error_tutor', 'conversation'));
ALTER TABLE voice_tutor_sessions
  ADD CONSTRAINT asya_conversation_has_no_learning_evidence CHECK (
    session_kind <> 'conversation' OR (
      capsule IS NULL AND capsule_id IS NULL AND nonce_hash IS NULL
      AND pedagogical_state IS NULL AND micro_check_passed IS NULL
      AND transfer_passed IS NULL AND outcome IS NULL
    )
  );
