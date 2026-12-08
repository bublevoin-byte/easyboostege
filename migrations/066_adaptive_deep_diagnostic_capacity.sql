-- Deep diagnostics support 24 answers. The short-diagnostic schema originally
-- capped both current counters and immutable replay snapshots at 12.
-- Preserve the short limit and every existing row; widen only supported deep
-- catalog versions. Apply all three changes in the migration runner transaction.
ALTER TABLE adaptive_diagnostic_sessions
  DROP CONSTRAINT adaptive_diagnostic_sessions_answered_items_check,
  ADD CONSTRAINT adaptive_diagnostic_sessions_answered_items_check
    CHECK (answered_items BETWEEN 0 AND CASE
      WHEN catalog_version IN ('ege-deep-diagnostic-v1', 'ege-deep-diagnostic-v2') THEN 24
      ELSE 12 END);

ALTER TABLE adaptive_diagnostic_start_claims
  DROP CONSTRAINT adaptive_diagnostic_start_claims_answered_items_check,
  ADD CONSTRAINT adaptive_diagnostic_start_claims_answered_items_check
    CHECK (answered_items BETWEEN 0 AND CASE
      WHEN catalog_version IN ('ege-deep-diagnostic-v1', 'ege-deep-diagnostic-v2') THEN 24
      ELSE 12 END);

ALTER TABLE adaptive_diagnostic_responses
  DROP CONSTRAINT adaptive_diagnostic_responses_replay_answered_items_check,
  ADD CONSTRAINT adaptive_diagnostic_responses_replay_answered_items_check
    CHECK (replay_answered_items BETWEEN 0 AND CASE
      WHEN replay_catalog_version IN ('ege-deep-diagnostic-v1', 'ege-deep-diagnostic-v2') THEN 24
      ELSE 12 END);
