-- This pilot has no provider calls. Private teaching/control state is never a user export.
CREATE TABLE IF NOT EXISTS writing_learning_sessions (
  id UUID PRIMARY KEY,
  username VARCHAR(64) NOT NULL REFERENCES users(username) ON DELETE CASCADE,
  source_attempt_id BIGINT NOT NULL,
  goal_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision >= 0),
  state JSONB NOT NULL CHECK (jsonb_typeof(state) = 'object'),
  response_snapshot JSONB NOT NULL CHECK (jsonb_typeof(response_snapshot) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, username),
  UNIQUE (username, source_attempt_id, goal_id),
  CONSTRAINT writing_learning_source_owner_fk
    FOREIGN KEY (source_attempt_id, username)
    REFERENCES writing_attempts (id, username) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS writing_learning_creation_requests (
  username VARCHAR(64) NOT NULL,
  request_id UUID NOT NULL,
  request_hash CHAR(64) NOT NULL CHECK (request_hash ~ '^[a-f0-9]{64}$'),
  session_id UUID NOT NULL,
  response_snapshot JSONB NOT NULL CHECK (jsonb_typeof(response_snapshot) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (username, request_id),
  CONSTRAINT writing_learning_creation_owner_fk
    FOREIGN KEY (session_id, username)
    REFERENCES writing_learning_sessions (id, username) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS writing_learning_events (
  username VARCHAR(64) NOT NULL,
  session_id UUID NOT NULL,
  event_id UUID NOT NULL,
  request_hash CHAR(64) NOT NULL CHECK (request_hash ~ '^[a-f0-9]{64}$'),
  event_type TEXT NOT NULL CHECK (event_type IN ('continue', 'answer', 'help', 'start_delayed')),
  answer TEXT CHECK (answer IS NULL OR char_length(answer) <= 300),
  response_snapshot JSONB NOT NULL CHECK (jsonb_typeof(response_snapshot) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (username, session_id, event_id),
  CONSTRAINT writing_learning_event_owner_fk
    FOREIGN KEY (session_id, username)
    REFERENCES writing_learning_sessions (id, username) ON DELETE CASCADE
);

-- Evidence belongs to the owner and goal, independently of any one source letter.
CREATE TABLE IF NOT EXISTS writing_learning_evidence (
  username VARCHAR(64) NOT NULL REFERENCES users(username) ON DELETE CASCADE,
  goal_id TEXT NOT NULL,
  evidence JSONB NOT NULL CHECK (jsonb_typeof(evidence) = 'object'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (username, goal_id)
);

CREATE INDEX IF NOT EXISTS writing_learning_sessions_owner_updated_idx
  ON writing_learning_sessions (username, updated_at DESC);

CREATE INDEX IF NOT EXISTS writing_learning_creation_session_idx
  ON writing_learning_creation_requests (session_id);

CREATE INDEX IF NOT EXISTS writing_learning_events_session_created_idx
  ON writing_learning_events (session_id, created_at);
