CREATE TABLE aisy_password_credentials (
  login VARCHAR(32) PRIMARY KEY,
  username VARCHAR(64) NOT NULL UNIQUE REFERENCES users(username) ON DELETE CASCADE,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT aisy_password_login_shape CHECK (login ~ '^[a-z0-9][a-z0-9_]{2,31}$')
);

-- Legacy JWT upgrade can issue a new session without re-authenticating the learner.
ALTER TABLE sessions ADD COLUMN login_verified BOOLEAN NOT NULL DEFAULT FALSE;
