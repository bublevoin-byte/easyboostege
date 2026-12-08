import { grammarMissionPlanLogCode } from './grammar-missions.js';

const CONFLICT = /^(?:ADAPTIVE_SESSION_(?:NOT_FOUND|BLOCK_NOT_FOUND|REVISION_CONFLICT|BLOCK_NOT_CURRENT|ATTEMPT_NOT_BOUND|ATTEMPT_MISMATCH|BLOCK_ALREADY_COMPLETED|IDEMPOTENCY_CONFLICT)|ADAPTIVE_EXECUTION_CLAIM_(?:INVALID|EXPIRED|REVOKED)|ADAPTIVE_BASE_REQUIRED|ADAPTIVE_PREMIUM_REQUIRED|GRAMMAR_PLAN_INTENT_INVALID)$/u;

export function createGrammarMissionPlanSync({ listPending, settle, reconcile,
  logger = { error() {} }, setIntervalFn = setInterval, clearIntervalFn = clearInterval,
} = {}) {
  if (typeof listPending !== 'function' || typeof settle !== 'function'
    || typeof reconcile !== 'function') throw new Error('GRAMMAR_PLAN_SYNC_CONFIG');
  let busy = false;
  let timer = null;

  async function runOnce() {
    if (busy) return;
    busy = true;
    try {
      const pending = await listPending(25);
      for (const row of pending) {
        try {
          await reconcile(row.username, row.intent);
          await settle(row.username, row.missionId, row.intent.receiptId, 'applied');
        } catch (error) {
          if (CONFLICT.test(error?.message || '')) {
            await settle(row.username, row.missionId, row.intent.receiptId, 'conflict');
          } else {
            logger.error({ type: 'grammar_plan_reconcile_pending',
              receiptId: row.intent.receiptId, code: grammarMissionPlanLogCode(error) });
          }
        }
      }
    } catch (error) {
      logger.error({ type: 'grammar_plan_worker_pending', code: grammarMissionPlanLogCode(error) });
    } finally { busy = false; }
  }

  function start() {
    if (timer !== null) return;
    timer = setIntervalFn(() => { void runOnce(); }, 30_000);
    timer?.unref?.();
    void runOnce();
  }

  function stop() {
    if (timer !== null) clearIntervalFn(timer);
    timer = null;
  }

  return Object.freeze({ runOnce, start, stop });
}
