CREATE INDEX IF NOT EXISTS module_attempts_reading_submission_idx
  ON module_attempts (username, (metadata->>'readingAttemptId'))
  WHERE module = 'reading';
