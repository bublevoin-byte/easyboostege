// Both repositories enforce the same bound, including the one-row pagination lookahead.
export function writingHistoryWindow({ beforeId = null, limit = 20 } = {}) {
  if ((beforeId !== null && (!Number.isSafeInteger(beforeId) || beforeId < 1))
    || !Number.isInteger(limit) || limit < 1 || limit > 51) {
    throw new Error('WRITING_HISTORY_PAGE_INVALID');
  }
  return { beforeId, limit };
}
