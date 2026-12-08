// A submitted operation keeps its exact identity until the server reconciles it.
// Owner generations guard live callbacks; the owner key also survives a page reload.
const PREFIX = 'aisy:diagnostic-pending:v1:';

export function readDiagnosticPending(storage, owner) {
  if (!owner) return null;
  try {
    const value = JSON.parse(storage.getItem(PREFIX + encodeURIComponent(owner)) || 'null');
    if (!value || value.owner !== owner || value.version !== 1
      || !['start', 'answer', 'complete'].includes(value.kind)
      || typeof value.key !== 'string' || !value.key || !value.body
      || typeof value.path !== 'string') return null;
    const expected = value.kind === 'start' ? '/api/v1/adaptive-learning/diagnostics/start'
      : '/api/v1/adaptive-learning/diagnostics/' + encodeURIComponent(value.diagnosticId)
        + (value.kind === 'answer' ? '/answers' : '/complete');
    if (value.path !== expected) return null;
    if (value.kind === 'answer' && (typeof value.body.itemId !== 'string'
      || typeof value.body.choiceId !== 'string')) return null;
    return value;
  } catch (_) { return null; }
}

export function saveDiagnosticPending(storage, owner, operation) {
  const value = { ...operation, version: 1, owner };
  // Fail before sending when durable storage is unavailable: a reload must not lose the key.
  storage.setItem(PREFIX + encodeURIComponent(owner), JSON.stringify(value));
  return value;
}

export function clearDiagnosticPending(storage, owner, key) {
  const pending = readDiagnosticPending(storage, owner);
  if (!pending || (key && pending.key !== key)) return;
  storage.removeItem(PREFIX + encodeURIComponent(owner));
}

export function diagnosticPendingDisposition(pending, payload) {
  if (!pending) return 'none';
  const diagnostic = payload?.diagnostic;
  if (!diagnostic) return 'retry';
  if (pending.kind === 'start') {
    return diagnostic.id !== pending.diagnosticId ? 'settled' : 'retry';
  }
  if (diagnostic.id !== pending.diagnosticId
    || ['completed', 'expired'].includes(diagnostic.status)) return 'settled';
  if (pending.kind === 'answer' && (diagnostic.status === 'ready'
    || (payload.item && payload.item.id !== pending.body.itemId))) return 'settled';
  return 'retry';
}

export async function boundedDiagnosticRequest(request, { timeoutMs = 12000 } = {}) {
  const controller = new AbortController();
  let timer;
  try {
    return await Promise.race([
      request(controller.signal),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          reject(Object.assign(new Error('Diagnostic request timed out'), { code: 'REQUEST_TIMEOUT' }));
          controller.abort();
        }, timeoutMs);
      }),
    ]);
  } finally { clearTimeout(timer); }
}
