-- New Grammar Missions are separate from legacy grammarMastery and module_attempts.
CREATE TABLE grammar_mission_objectives (
  username VARCHAR(64) NOT NULL REFERENCES users(username) ON DELETE CASCADE,
  objective_id TEXT NOT NULL,
  state JSONB NOT NULL,
  revision INTEGER NOT NULL CHECK (revision >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (username, objective_id)
);

CREATE TABLE grammar_missions (
  username VARCHAR(64) NOT NULL REFERENCES users(username) ON DELETE CASCADE,
  mission_id UUID NOT NULL,
  request_id UUID,
  request_digest TEXT,
  objective_id TEXT NOT NULL,
  manifest JSONB NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ,
  offline_training BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed')),
  mission_revision INTEGER NOT NULL DEFAULT 0 CHECK (mission_revision >= 0),
  result_code TEXT,
  PRIMARY KEY (username, mission_id),
  CONSTRAINT grammar_missions_request_pair CHECK ((request_id IS NULL) = (request_digest IS NULL)),
  CONSTRAINT grammar_missions_offline_request CHECK (NOT offline_training OR request_id IS NULL),
  CONSTRAINT grammar_missions_offline_terminal CHECK (NOT offline_training OR status = 'completed'),
  CONSTRAINT grammar_missions_expiry CHECK (
    (offline_training AND status = 'completed' AND expires_at IS NULL)
    OR (NOT offline_training AND expires_at IS NOT NULL AND expires_at > issued_at)
  )
);

CREATE UNIQUE INDEX grammar_missions_owner_request_uq
  ON grammar_missions (username, request_id) WHERE request_id IS NOT NULL;
CREATE UNIQUE INDEX grammar_missions_one_active_owner_uq
  ON grammar_missions (username) WHERE status = 'active' AND NOT offline_training;
CREATE INDEX grammar_missions_owner_expiry_idx
  ON grammar_missions (username, expires_at) WHERE status = 'active';
CREATE INDEX grammar_missions_owner_objective_idx
  ON grammar_missions (username, objective_id, issued_at DESC);

CREATE TABLE grammar_mission_receipts (
  username VARCHAR(64) NOT NULL,
  mission_id UUID NOT NULL,
  receipt_id UUID NOT NULL,
  completion_id UUID NOT NULL,
  payload_digest TEXT NOT NULL,
  accepted_at TIMESTAMPTZ NOT NULL,
  receipt JSONB NOT NULL,
  detail JSONB,
  plan_sync TEXT NOT NULL CHECK (plan_sync IN ('not_applicable', 'pending', 'applied', 'conflict')),
  PRIMARY KEY (username, mission_id),
  UNIQUE (username, receipt_id),
  UNIQUE (username, mission_id, receipt_id),
  UNIQUE (username, completion_id),
  FOREIGN KEY (username, mission_id) REFERENCES grammar_missions(username, mission_id) ON DELETE CASCADE
);
CREATE INDEX grammar_mission_receipts_owner_history_idx
  ON grammar_mission_receipts (username, accepted_at DESC, mission_id);

CREATE TABLE grammar_mission_exposures (
  username VARCHAR(64) NOT NULL,
  mission_id UUID NOT NULL,
  objective_id TEXT NOT NULL,
  family_id TEXT NOT NULL,
  role TEXT NOT NULL,
  assignment_order INTEGER NOT NULL CHECK (assignment_order >= 0),
  item_ref JSONB NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (username, mission_id, assignment_order),
  UNIQUE (username, mission_id, family_id),
  FOREIGN KEY (username, mission_id) REFERENCES grammar_missions(username, mission_id) ON DELETE CASCADE
);
CREATE INDEX grammar_mission_exposures_owner_family_idx
  ON grammar_mission_exposures (username, objective_id, family_id, issued_at DESC);

CREATE TABLE grammar_mission_participation (
  username VARCHAR(64) NOT NULL,
  fact_id UUID NOT NULL,
  mission_id UUID NOT NULL,
  receipt_id UUID NOT NULL,
  objective_id TEXT NOT NULL,
  topic_id INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind = 'grammar-mission-summary-v1'),
  reward_eligible BOOLEAN NOT NULL,
  completed_at TIMESTAMPTZ NOT NULL,
  result_kind TEXT NOT NULL,
  PRIMARY KEY (username, fact_id),
  UNIQUE (username, mission_id),
  FOREIGN KEY (username, mission_id, receipt_id)
    REFERENCES grammar_mission_receipts(username, mission_id, receipt_id) ON DELETE CASCADE
);
CREATE INDEX grammar_mission_participation_owner_history_idx
  ON grammar_mission_participation (username, completed_at DESC);

CREATE TABLE grammar_mission_unlocks (
  username VARCHAR(64) NOT NULL,
  unlock_id UUID NOT NULL,
  objective_id TEXT NOT NULL,
  stable_criterion_id TEXT NOT NULL,
  receipt_id UUID NOT NULL,
  policy_version TEXT NOT NULL,
  unlocked_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (username, unlock_id),
  UNIQUE (username, objective_id, stable_criterion_id),
  FOREIGN KEY (username, receipt_id) REFERENCES grammar_mission_receipts(username, receipt_id) ON DELETE CASCADE
);
CREATE INDEX grammar_mission_unlocks_owner_history_idx
  ON grammar_mission_unlocks (username, unlocked_at DESC);
