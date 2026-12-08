CREATE TABLE android_vk_login_flows (
  flow_id VARCHAR(43) PRIMARY KEY,
  launch_hash CHAR(64) UNIQUE,
  state_hash CHAR(64) UNIQUE,
  challenge VARCHAR(43) NOT NULL,
  return_url TEXT NOT NULL,
  expires_at BIGINT NOT NULL,
  username VARCHAR(64) REFERENCES users(username) ON DELETE CASCADE,
  ticket_hash CHAR(64),
  ticket_expires_at BIGINT,
  consumed_at BIGINT,
  cancelled_at BIGINT
);

CREATE INDEX android_vk_login_flows_expiry_idx ON android_vk_login_flows (expires_at);

ALTER TABLE sessions ADD COLUMN android_credential_hash CHAR(64);
ALTER TABLE sessions ADD COLUMN android_audience TEXT;
ALTER TABLE sessions ADD CONSTRAINT android_session_shape CHECK (
  (android_credential_hash IS NULL AND android_audience IS NULL)
  OR (android_credential_hash IS NOT NULL AND android_audience IS NOT NULL)
);
CREATE UNIQUE INDEX android_session_credential_idx ON sessions (android_credential_hash)
  WHERE android_credential_hash IS NOT NULL;
