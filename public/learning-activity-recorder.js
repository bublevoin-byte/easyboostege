import { GRAMMAR_PRACTICE_MODES, isGrammarErrorCode, parseGrammarConfusionPair } from './grammar-domain-contract.js';
import { loadAdaptiveSessionRuntime } from './adaptive-session-loader.js';
import { readingSavedWorkMetadata } from './reading-catalog-contract.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const ACTIVITY_ID = /^[a-z0-9_]{1,80}$/u;
const CLIENT_REPORTED_MODULES = new Set(['grammar', 'reading', 'listening']);
const ACTIVITY_MODES = new Set([
  ...GRAMMAR_PRACTICE_MODES, 'spaced_review', 'exam_19_24',
  'reading_headings', 'reading_detail', 'reading_gaps', 'reading_exam',
  'listening_matching', 'listening_true_false', 'listening_interview', 'listening_exam',
]);
const ACTIVITY_SOURCES = new Set(['builtin', 'generated', 'mixed', 'catalog']);
const evidenceWrites = new WeakMap();

function durableOrdinaryAttempt(saved) {
  if (saved === true || saved?.status === 'delivered') return { recorded: true, confirmed: true };
  if (saved?.status === 'queued_retry' && saved.code !== 'GRAMMAR_MASTERY_QUEUE_LOCK_UNAVAILABLE') {
    return { recorded: true, confirmed: false };
  }
  return { recorded: false, confirmed: false };
}

function canonicalReadingMetadata(source) {
  const separate = ['task10', 'task11', 'task12_18'].includes(source.readingKind)
    && /^reading-pilot-v1\.(?:task10|task11|task12_18)\.[a-z0-9-]{1,100}$/u.test(String(source.readingSetId || ''))
    && /^builtin:reading:(?:task10|task11|task12_18):(?:b1|b2|b2-plus-c1):v1$/u.test(String(source.readingContentRef || ''))
    && ['B1', 'B2', 'B2+/C1'].includes(source.readingCefr);
  const combinedDetail = source.readingKind === 'full_detail' && source.readingCefr === 'mixed'
    && source.readingContentRef === 'builtin:reading:full:detail:v1'
    && /^reading-pilot-v1\.task11\.[a-z0-9-]+@[1-9][0-9]{0,3}\|reading-pilot-v1\.task12_18\.[a-z0-9-]+@[1-9][0-9]{0,3}$/u.test(String(source.readingSetRefs || ''));
  if (source.readingProvenance !== 'canonical' || (!separate && !combinedDetail)
    || !Number.isInteger(source.readingSetRevision) || source.readingSetRevision < 1 || source.readingSetRevision > 10_000
    || !/^[A-Za-z0-9:._-]{8,180}$/u.test(String(source.readingAttemptId || ''))
    || !['gist', 'detail'].includes(source.readingSlice)) return null;
  return {
    readingProvenance: 'canonical', ...(separate ? { readingSetId: source.readingSetId } : {}),
    ...(combinedDetail ? { readingSetRefs: source.readingSetRefs } : {}),
    readingSetRevision: source.readingSetRevision, readingKind: source.readingKind,
    readingCefr: source.readingCefr, readingContentRef: source.readingContentRef,
    readingAttemptId: source.readingAttemptId, readingSlice: source.readingSlice,
    ...readingSavedWorkMetadata(source),
    ...(typeof source.readingIndependent === 'boolean'
      ? { readingIndependent: source.readingIndependent } : {}),
  };
}

function boundedMetadata(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const metadata = {};
  if(source.rewardKind==='full_section'&&/^[a-z0-9:._-]{8,180}$/iu.test(String(source.rewardSessionId||''))){
    metadata.rewardKind='full_section';metadata.rewardSessionId=source.rewardSessionId;
  }
  if (ACTIVITY_MODES.has(source.mode)) metadata.mode = source.mode;
  if (ACTIVITY_SOURCES.has(source.source)) metadata.source = source.source;
  if (typeof source.helpUsed === 'boolean') metadata.helpUsed = source.helpUsed;
  if (Number.isInteger(source.hintsUsed) && source.hintsUsed >= 0 && source.hintsUsed <= 100) {
    metadata.hintsUsed = source.hintsUsed;
  }
  if (isGrammarErrorCode(source.grammarErrorCode)) metadata.grammarErrorCode = source.grammarErrorCode;
  const grammarConfusionPair = parseGrammarConfusionPair(source.grammarConfusionPair);
  if (grammarConfusionPair) metadata.grammarConfusionPair = grammarConfusionPair;
  if (Number.isInteger(source.grammarTopicId) && source.grammarTopicId >= 1 && source.grammarTopicId <= 20) {
    metadata.grammarTopicId = source.grammarTopicId;
  }
  const reading = canonicalReadingMetadata(source);
  if (reading) Object.assign(metadata, reading);
  return metadata;
}

function ordinaryAttempt(completion) {
  if (!completion || typeof completion !== 'object'
    || !UUID.test(String(completion.id || ''))
    || !CLIENT_REPORTED_MODULES.has(completion.module)
    || !ACTIVITY_ID.test(String(completion.activityId || ''))) {
    throw new TypeError('LEARNING_ACTIVITY_INVALID');
  }
  const maximum = Math.min(1000, Math.max(1, Math.round(Number(completion.maxScore) || 1)));
  const score = Math.min(maximum, Math.max(0, Math.round(Number(completion.score) || 0)));
  const duration = Number(completion.durationMs);
  return {
    id: String(completion.id),
    module: completion.module,
    activity: String(completion.activityId),
    score,
    maxScore: maximum,
    durationMs: Number.isFinite(duration) ? Math.min(14_400_000, Math.max(0, Math.round(duration))) : 0,
    metadata: boundedMetadata(completion.metadata),
  };
}

function recorderOwnerBinding() {
  const binding = window.EasyBoostSync?.currentOwnerBinding?.();
  return binding && typeof binding.username === 'string' && binding.username
    && Number.isSafeInteger(binding.generation) && binding.generation >= 0
    ? { username: binding.username, generation: binding.generation }
    : null;
}

function sameOwnerBinding(left, right) {
  return Boolean(left && right && left.username === right.username && left.generation === right.generation);
}

function ownerGuard(binding) {
  return { owner: binding.username, ownerGeneration: binding.generation };
}

export async function stageReadingSection(completions, { ownerBinding = recorderOwnerBinding() } = {}) {
  if (!sameOwnerBinding(ownerBinding, recorderOwnerBinding())) return { queued: false, code: 'OWNER_CHANGED' };
  const invalid = { queued: false, code: 'MODULE_ATTEMPT_INVALID' };
  if (!Array.isArray(completions) || completions.length !== 2) return invalid;
  let attempts;
  try { attempts = Array.from(completions, ordinaryAttempt); }
  catch { return invalid; }
  const gist = attempts.find(({ activity }) => activity === 'reading_headings');
  const detail = attempts.find(({ activity }) => activity === 'reading_detail');
  const gistMetadata = gist?.metadata;
  const detailMetadata = detail?.metadata;
  if (!gist || !detail || gist.id === detail.id || !attempts.every(({ module }) => module === 'reading')
    || gistMetadata.readingSlice !== 'gist' || gistMetadata.readingKind !== 'task10'
    || detailMetadata.readingSlice !== 'detail' || detailMetadata.readingKind !== 'full_detail'
    || typeof gistMetadata.readingAttemptId !== 'string' || !gistMetadata.readingAttemptId.startsWith('reading-full-')
    || gistMetadata.readingAttemptId !== detailMetadata.readingAttemptId
    || !gistMetadata.readingAnswers || !detailMetadata.readingAnswers
    || gistMetadata.readingCatalogRevision !== detailMetadata.readingCatalogRevision) return invalid;
  const incomplete = gistMetadata.readingAnswers.includes('-') || detailMetadata.readingAnswers.includes('-');
  if (incomplete) {
    if (completions.some(({ metadata }) => metadata?.readingIncomplete !== true)
      || attempts.some(({ metadata }) => metadata.readingIndependent !== false || metadata.rewardKind)) return invalid;
    for (const { metadata } of attempts) metadata.readingIncomplete = true;
  } else if (completions.some(({ metadata }) => metadata?.readingIncomplete === true)) return invalid;
  const sync = window.EasyBoostSync;
  if (typeof sync?.queueReadingFullSubmission !== 'function') return { queued: false, code: 'LEARNING_ACTIVITY_SYNC_UNAVAILABLE' };
  try { return await sync.queueReadingFullSubmission([gist, detail], ownerGuard(ownerBinding)); }
  catch { return { queued: false, code: 'MODULE_ATTEMPT_QUEUE_WRITE_FAILED' }; }
}

export async function flushStagedReadingSection(attemptId, { ownerBinding = recorderOwnerBinding() } = {}) {
  if (!sameOwnerBinding(ownerBinding, recorderOwnerBinding())) return { status: 'owner_conflict', code: 'OWNER_CHANGED' };
  return window.EasyBoostSync?.flushReadingFullSubmission?.(attemptId, ownerGuard(ownerBinding))
    ?? { status: 'queued_retry', code: 'LEARNING_ACTIVITY_SYNC_UNAVAILABLE' };
}

export async function ackStagedReadingSection(attemptId, { ownerBinding = recorderOwnerBinding() } = {}) {
  if (!sameOwnerBinding(ownerBinding, recorderOwnerBinding())) return false;
  return window.EasyBoostSync?.ackReadingFullSubmission?.(attemptId, ownerGuard(ownerBinding)) ?? false;
}

export function createLearningActivityEvidence({ id = crypto.randomUUID(), module, activityId, mode, source, startedAt = Date.now(), metadata = {} } = {}) {
  return {
    id,
    module,
    activityId,
    mode,
    source,
    startedAt,
    reported: false,
    helpUsed: false,
    hintsUsed: 0,
    metadata,
    ownerBinding: recorderOwnerBinding(),
  };
}

export function prepareLearningActivityRecording() {
  return loadAdaptiveSessionRuntime();
}

// A durable Listening result must keep the same delivery path on reopen.
export async function captureListeningDelivery(activityId) {
  const owner = recorderOwnerBinding();
  const runtime = await loadAdaptiveSessionRuntime();
  if (!sameOwnerBinding(owner, recorderOwnerBinding())) throw new Error('OWNER_CHANGED');
  const active = runtime.adaptiveRuntimeSnapshot().active;
  if (!active) return { path: 'ordinary' };
  if (active.module !== 'listening' || active.activityId !== activityId) {
    return { path: 'blocked', reason: 'adaptive_activity_mismatch' };
  }
  const { sessionId, blockId, expectedRevision } = active;
  return { path: 'adaptive', activityId, sessionId, blockId, expectedRevision };
}

function blockedListeningDelivery(reason) {
  return { path: 'blocked', reason, recorded: false, terminal: true };
}

export async function recordCompletedLearningActivity(completion = {}, options = {}) {
  const attempt = ordinaryAttempt(completion);
  const authority = options.ownerBinding === undefined ? recorderOwnerBinding() : options.ownerBinding;
  if (!authority) return { path: 'blocked', reason: 'owner_unavailable', recorded: false };
  const delivery = attempt.module === 'listening' ? options.delivery : undefined;
  const runtime = delivery?.path === 'ordinary' ? null : await loadAdaptiveSessionRuntime();
  if (!sameOwnerBinding(authority, recorderOwnerBinding())) {
    return { path: 'blocked', reason: 'owner_changed', recorded: false };
  }
  if (delivery?.path === 'adaptive') {
    if (delivery.activityId !== attempt.activity) return blockedListeningDelivery('adaptive_activity_mismatch');
    const { sessionId, blockId, expectedRevision } = delivery;
    const result = await runtime.completeAdaptiveModuleActivity({
      module: attempt.module,
      activityId: attempt.activity,
      score: attempt.score,
      maxScore: attempt.maxScore,
      durationMs: attempt.durationMs,
      ...(attempt.metadata.helpUsed === true ? { metadata: attempt.metadata } : {}),
      attemptId: attempt.id,
      listeningBinding: { sessionId, blockId, expectedRevision },
    });
    if (result?.terminal) return blockedListeningDelivery(result.reason);
    return { path: 'adaptive', result, recorded: Boolean(result), confirmed: Boolean(result) && result.queued !== true };
  }
  if (delivery !== undefined && delivery?.path !== 'ordinary') {
    return blockedListeningDelivery(delivery?.reason ?? 'adaptive_context_changed');
  }
  const active = runtime?.adaptiveRuntimeSnapshot().active;
  if (active || options.planBlockKey) {
    if (!options.planBlockKey && active && (active.module !== attempt.module || active.activityId !== attempt.activity)) {
      return { path: 'blocked', reason: 'adaptive_activity_mismatch', recorded: false };
    }
    if (active && attempt.module === 'reading' && active.contentRef !== attempt.metadata.readingContentRef) {
      return { path: 'blocked', reason: 'adaptive_content_mismatch', recorded: false };
    }
    const result = await runtime.completeAdaptiveModuleActivity({
      module: attempt.module,
      activityId: attempt.activity,
      score: attempt.score,
      maxScore: attempt.maxScore,
      durationMs: attempt.durationMs,
      ...(attempt.metadata.helpUsed === true || attempt.module === 'reading'
        ? { metadata: attempt.metadata } : {}),
      ...(options.planBlockKey ? { planBlockKey: options.planBlockKey, attemptId: attempt.id } : {}),
    });
    if (result?.terminal) return { path: 'adaptive', recorded: false, terminal: true, reason: result.reason };
    const confirmed = Boolean(result) && result.queued !== true;
    return { path: 'adaptive', result, recorded: options.planBlockKey ? confirmed : Boolean(result), confirmed };
  }
  if (!window.EasyBoostSync || typeof window.EasyBoostSync.saveModuleAttempt !== 'function') {
    throw new Error('LEARNING_ACTIVITY_SYNC_UNAVAILABLE');
  }
  try {
    const saved = await window.EasyBoostSync.saveModuleAttempt(attempt, ownerGuard(authority));
    return { path: 'ordinary', saved, attempt, ...durableOrdinaryAttempt(saved) };
  } catch {
    return { path: 'ordinary', saved: false, attempt, recorded: false, confirmed: false, reason: 'storage_error' };
  }
}

export async function recordLearningActivityEvidence(evidence, { score, maxScore, durationMs } = {}, { delivery, planBlockKey } = {}) {
  if (!evidence || evidence.reported) return false;
  if (evidenceWrites.has(evidence)) return evidenceWrites.get(evidence);
  const write = recordCompletedLearningActivity({
      id: evidence.id,
      module: evidence.module,
      activityId: evidence.activityId,
      score,
      maxScore,
      durationMs: durationMs == null ? Math.max(0, Date.now() - evidence.startedAt) : durationMs,
      metadata: {
        mode: evidence.mode,
        source: evidence.source,
        helpUsed: evidence.helpUsed,
        hintsUsed: evidence.hintsUsed,
        ...(evidence.metadata || {}),
      },
    }, { ownerBinding: evidence.ownerBinding, delivery, planBlockKey }).then((result) => {
    evidence.reported = result?.recorded === true;
    return result;
  }).finally(() => { evidenceWrites.delete(evidence); });
  evidenceWrites.set(evidence, write);
  return write;
}

export async function handoffListeningEvidence(owner, store, deliver = recordLearningActivityEvidence) {
  const { sync } = store;
  const examined = new Set();
  const ownerIsCurrent = () => sameOwnerBinding(owner, sync.currentOwnerBinding());
  let staged = false;
  while (ownerIsCurrent()) {
    const record = store.readListeningWorkflow(owner);
    const pending = record?.pending.filter(({ id }) => !examined.has(id));
    if (!pending?.length) break;
    const fields = Object.keys(record.progress);
    if (fields.length && !await sync.queueProgress(record.progress, { forceModules: fields, ownerBinding: owner })) break;
    const settled = [];
    staged = true;
    for (const item of pending) {
      if (!ownerIsCurrent()) return false;
      examined.add(item.id);
      try {
        if (item.delivery?.path === 'confirmed') { settled.push(item.id); continue; }
        const result = await deliver(item.evidence, item.result, { delivery: item.delivery });
        if (result?.recorded || result?.terminal) settled.push(item.id);
      } catch (_) { /* Leave the durable result available for a later sync. */ }
    }
    if (settled.length) await store.ackListeningEvidence(owner, settled);
  }
  return staged;
}
