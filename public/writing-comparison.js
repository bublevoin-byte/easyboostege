/* Project comparison is device-local and scoped by the existing owner-bound learner snapshot. */
export function writingComparisonRows(topic) {
  const rows = topic?.rows;
  if (typeof topic?.id !== 'string' || !topic.id || !Array.isArray(rows) || rows.length < 2
      || rows.some(row => !Array.isArray(row) || typeof row[0] !== 'string' || !row[0].trim()
        || !Number.isFinite(row[1]) || row[1] < 0 || row[1] > 100)) return [];
  const entries = rows.map(([label, value]) => ({ label, value, key: JSON.stringify([label, value]) }));
  return new Set(entries.map(row => row.key)).size === entries.length ? entries : [];
}

function comparisonRecords(state) {
  return Array.isArray(state?.writingComparisons) ? state.writingComparisons : [];
}

function validComparisonScope({ taskId, draftKey }) {
  return typeof taskId === 'string' && taskId.length > 0
    && typeof draftKey === 'string' && /^d38_\d+$/u.test(draftKey);
}

function sameDraft(record, { taskId, draftKey }) {
  return record?.taskId === taskId && record.draftKey === draftKey;
}

function legacyOrdinaryDraft(record, { taskId, draftKey, ordinaryDraftKey }) {
  return draftKey === ordinaryDraftKey && record?.taskId === taskId && !Object.hasOwn(record, 'draftKey');
}

export function readWritingComparison(state, scope, rows) {
  if (!validComparisonScope(scope)) return [];
  const records = comparisonRecords(state);
  // Old topic-only pairs belonged to the ordinary editor before alternate drafts were distinguished.
  const record = records.find(item => sameDraft(item, scope))
    ?? records.find(item => legacyOrdinaryDraft(item, scope));
  const keys = record?.keys;
  if (!Array.isArray(keys) || keys.length > 2 || new Set(keys).size !== keys.length) return [];
  const selected = keys.map(key => rows.find(row => row.key === key));
  return selected.every(Boolean) ? selected : [];
}

export function toggleWritingComparison(state, scope, rows, index) {
  const row = Number.isSafeInteger(index) ? rows[index] : null;
  if (!state || !row || !validComparisonScope(scope)) return null;
  const selected = readWritingComparison(state, scope, rows);
  const next = selected.some(item => item.key === row.key)
    ? selected.filter(item => item.key !== row.key) : [...selected.slice(-1), row];
  const other = comparisonRecords(state).filter(record => record?.taskId
    && !sameDraft(record, scope) && !legacyOrdinaryDraft(record, scope));
  const { taskId, draftKey } = scope;
  state.writingComparisons = next.length ? [...other, { taskId, draftKey, keys: next.map(item => item.key) }] : other;
  return next;
}
