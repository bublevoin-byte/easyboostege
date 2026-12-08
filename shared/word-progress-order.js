const DIMENSIONS = ['meaning', 'spelling', 'context', 'listening'];

function evidenceVector(record) {
  const counts = [record.reviewCount, record.errorCount];
  const timestamps = [];
  for (const name of DIMENSIONS) {
    const dimension = record.dimensions?.[name];
    if (!dimension) return null;
    counts.push(dimension.attempts, dimension.independentSuccesses);
    if (dimension.lastPracticedAt !== null
      && (!Number.isSafeInteger(dimension.lastPracticedAt) || dimension.lastPracticedAt < 0)) return null;
    timestamps.push(dimension.lastPracticedAt === null ? -1 : dimension.lastPracticedAt);
  }
  if (!counts.every((value) => Number.isSafeInteger(value) && value >= 0)) return null;
  return { counts, timestamps };
}

/**
 * Compare normalized version-1 records for the same word. This is only a stale
 * replay guard, not a concurrent-device merge: every evidence counter and
 * practiced timestamp must be no newer, and at least one counter must be lower.
 * Clocks alone cannot order records. Scores, stages and due times may decrease
 * after legitimate practice and are deliberately excluded. Equal/incomparable
 * records retain the caller's existing absolute-upsert policy.
 */
export function isWordProgressDominated(candidate, existing) {
  if (candidate?.masteryVersion !== 1 || existing?.masteryVersion !== 1
    || !candidate.word || candidate.word !== existing.word) return false;
  const incoming = evidenceVector(candidate);
  const current = evidenceVector(existing);
  if (!incoming || !current) return false;
  return incoming.counts.every((value, index) => value <= current.counts[index])
    && incoming.counts.some((value, index) => value < current.counts[index])
    && incoming.timestamps.every((value, index) => value <= current.timestamps[index]);
}
