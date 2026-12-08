const HOUR_MS = 60 * 60 * 1000;
const DEFAULT_BATCH_SIZE = 500;
const DEFAULT_MAX_BATCHES = 10;
const DRAIN_RETRY_MS = 1_000;
export const GRAMMAR_MISSION_DETAIL_RETENTION_MS = 90 * 24 * 60 * 60 * 1_000;

export function grammarMissionDetailExpired(acceptedAt, now) {
  const acceptedMs = acceptedAt instanceof Date ? acceptedAt.getTime() : acceptedAt;
  const nowMs = now instanceof Date ? now.getTime() : now;
  return Number.isFinite(acceptedMs) && Number.isFinite(nowMs)
    && acceptedMs <= nowMs - GRAMMAR_MISSION_DETAIL_RETENTION_MS;
}

export function grammarMissionRecordedSupportKinds(detail) {
  return detail && detail.unknownLocalHistory !== true && Array.isArray(detail.supportEvents)
    ? detail.supportEvents.map((event) => event.kind) : null;
}

function safeErrorCode(error) {
  switch (error?.code) {
    case 'INVALID_RETENTION_CLOCK':
    case 'INVALID_RETENTION_RESULT':
    case 'PG_UNAVAILABLE':
      return error.code;
    default:
      return 'RETENTION_FAILED';
  }
}

export function createGrammarMissionRetentionService({
  purgeExpiredDetails,
  now = () => new Date(),
  logger = { info() {}, error() {} },
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
  intervalMs = HOUR_MS,
  batchSize = DEFAULT_BATCH_SIZE,
  maxBatches = DEFAULT_MAX_BATCHES,
}) {
  if (typeof purgeExpiredDetails !== 'function' || !Number.isSafeInteger(batchSize)
    || batchSize < 1 || !Number.isSafeInteger(maxBatches) || maxBatches < 1
    || !Number.isSafeInteger(intervalMs) || intervalMs < 1) {
    throw new Error('GRAMMAR_MISSION_RETENTION_CONFIG');
  }

  let timer = null;
  let drainTimer = null;
  let inFlight = null;

  function scheduleDrain() {
    if (timer === null || drainTimer !== null) return;
    drainTimer = setTimeoutFn(() => {
      drainTimer = null;
      void runOnce();
    }, DRAIN_RETRY_MS);
    drainTimer?.unref?.();
  }

  function runOnce() {
    if (inFlight) return inFlight;
    const work = (async () => {
      let timestamp = null;
      try {
        timestamp = now();
        if (!(timestamp instanceof Date) || !Number.isFinite(timestamp.getTime())) {
          throw Object.assign(new Error('invalid clock'), { code: 'INVALID_RETENTION_CLOCK' });
        }
        let deletedDetails = 0;
        let lastCount = 0;
        for (let batch = 0; batch < maxBatches; batch += 1) {
          const result = await purgeExpiredDetails({ now: timestamp, limit: batchSize });
          const count = result?.deletedDetails;
          if (!Number.isSafeInteger(count) || count < 0 || count > batchSize) {
            throw Object.assign(new Error('invalid purge count'), { code: 'INVALID_RETENTION_RESULT' });
          }
          deletedDetails += count;
          lastCount = count;
          if (count < batchSize) break;
        }
        if (lastCount === batchSize) scheduleDrain();
        if (deletedDetails > 0) logger.info({
          timestamp: timestamp.toISOString(), level: 'info',
          type: 'grammar_mission_retention', deletedDetails,
        });
        return { deletedDetails };
      } catch (error) {
        try {
          logger.error({
            timestamp: timestamp instanceof Date && Number.isFinite(timestamp.getTime())
              ? timestamp.toISOString() : null,
            level: 'error', type: 'grammar_mission_retention_failed',
            errorCode: safeErrorCode(error),
          });
        } catch (_) { /* Retention remains contained even if the logger fails. */ }
        return null;
      }
    })();
    inFlight = work;
    void work.then(() => { if (inFlight === work) inFlight = null; });
    return work;
  }

  function start() {
    if (timer !== null) return;
    timer = setIntervalFn(() => { void runOnce(); }, intervalMs);
    timer?.unref?.();
    void runOnce();
  }

  function stop() {
    if (timer !== null) {
      clearIntervalFn(timer);
      timer = null;
    }
    if (drainTimer !== null) {
      clearTimeoutFn(drainTimer);
      drainTimer = null;
    }
  }

  return Object.freeze({ runOnce, start, stop });
}
