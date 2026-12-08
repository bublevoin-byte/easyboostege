-- Append-only reward evidence outlives the rolling 12-check learning window.
CREATE TABLE IF NOT EXISTS learning_reward_checks (
  username VARCHAR(128) NOT NULL REFERENCES users(username) ON DELETE CASCADE,
  word VARCHAR(120) NOT NULL,
  dimension VARCHAR(12) NOT NULL CHECK (dimension IN ('spelling','context')),
  session_id VARCHAR(120) NOT NULL,
  practiced_at BIGINT NOT NULL CHECK (practiced_at >= 0),
  context_id VARCHAR(120),
  PRIMARY KEY (username, word, dimension, session_id)
);
