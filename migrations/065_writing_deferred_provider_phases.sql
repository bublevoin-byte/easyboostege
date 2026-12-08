-- Additive candidate after the pinned deployed064. Never applied to the application database here.
CREATE TABLE IF NOT EXISTS writing_deferred_provider_phases (
  id BIGSERIAL PRIMARY KEY,
  attempt_id BIGINT NOT NULL,
  username VARCHAR(64) NOT NULL,
  phase VARCHAR(10) NOT NULL CHECK (phase IN ('primary', 'repair')),
  state VARCHAR(30) NOT NULL DEFAULT 'queued' CHECK (state IN (
    'queued','dispatching','accepted','retrieving','raw_saved','parse_invalid','completed',
    'dispatch_ambiguous','retrieval_ambiguous','expired','failed','reconciliation'
  )),
  request_fingerprint CHAR(64) NOT NULL CHECK (request_fingerprint ~ '^[a-f0-9]{64}$'),
  prompt_version VARCHAR(40) NOT NULL,
  input_snapshot JSONB NOT NULL CHECK (jsonb_typeof(input_snapshot) = 'object'),
  request_body TEXT NOT NULL CHECK (jsonb_typeof(request_body::jsonb) = 'object'),
  request_body_sha256 CHAR(64) NOT NULL CHECK (request_body_sha256 ~ '^[a-f0-9]{64}$'),
  provider VARCHAR(40) NOT NULL CHECK (provider = 'grok'),
  model VARCHAR(100) NOT NULL,
  provider_idempotency_key VARCHAR(200) NOT NULL UNIQUE,
  budget_claim_id UUID NOT NULL UNIQUE,
  ai_request_id BIGINT REFERENCES ai_requests(id) ON DELETE SET NULL,
  consent_policy_version VARCHAR(40) NOT NULL,
  lease_token UUID,
  lease_expires_at TIMESTAMPTZ,
  dispatch_token UUID,
  retrieval_token UUID,
  provider_request_id UUID UNIQUE,
  dispatch_started_at TIMESTAMPTZ,
  accepted_at TIMESTAMPTZ,
  provider_expires_at TIMESTAMPTZ,
  next_poll_at TIMESTAMPTZ,
  retrieval_started_at TIMESTAMPTZ,
  raw_result TEXT,
  raw_result_sha256 CHAR(64),
  raw_saved_at TIMESTAMPTZ,
  native_cost_usd_ticks BIGINT CHECK (native_cost_usd_ticks >= 0),
  billing_status VARCHAR(10) NOT NULL DEFAULT 'unknown' CHECK (billing_status IN ('unknown','known')),
  parser_decision VARCHAR(10) CHECK (parser_decision IN ('valid','invalid')),
  parser_error_code VARCHAR(80),
  error_code VARCHAR(80),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT writing_deferred_attempt_owner_fk FOREIGN KEY (attempt_id, username)
    REFERENCES writing_attempts(id, username) ON DELETE CASCADE,
  CONSTRAINT writing_deferred_one_phase UNIQUE (attempt_id, phase),
  CONSTRAINT writing_deferred_raw_pair CHECK (
    (raw_result IS NULL AND raw_result_sha256 IS NULL AND raw_saved_at IS NULL)
    OR (raw_result IS NOT NULL AND raw_result_sha256 ~ '^[a-f0-9]{64}$' AND raw_saved_at IS NOT NULL)
  ),
  CONSTRAINT writing_deferred_billing_pair CHECK (
    (billing_status = 'unknown' AND native_cost_usd_ticks IS NULL)
    OR (billing_status = 'known' AND native_cost_usd_ticks IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS writing_deferred_ready_idx ON writing_deferred_provider_phases(state,next_poll_at,id);
CREATE INDEX IF NOT EXISTS writing_deferred_owner_idx ON writing_deferred_provider_phases(username,attempt_id);
