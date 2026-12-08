import { GRAMMAR_MISSION_EVIDENCE_STAGES, GRAMMAR_MISSION_LIMITS, GRAMMAR_MISSION_MODES, GRAMMAR_MISSION_POLICY_VERSION,
  GRAMMAR_MISSION_RESULT_KINDS, GRAMMAR_MISSION_REVIEW_STATUSES, GRAMMAR_MISSION_SUBSTANTIVE_SUPPORT,
  grammarMissionQuestionInstanceId } from './grammar-mission-domain.js';

const VERSION = 1;
const MAX_PENDING = 20;
const PREFIX = 'easyboost.grammar-mission-outbox.v1:';
const bytes = (value) => new TextEncoder().encode(JSON.stringify(value)).length;
const copy = (value) => structuredClone(value);
const failure = (code, extra = {}) => ({ ok: false, code, ...extra });
const validId = (value) => typeof value === 'string'
  && /^(?:00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff|[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/iu.test(value);
const validPlanBinding = (value) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === 4
  && ['sessionId', 'blockId', 'expectedRevision', 'executionClaim'].every((key) => Object.hasOwn(value, key))
  && validId(value.sessionId) && /^asb_[0-9a-f]{16}_[0-9]{2}$/u.test(value.blockId)
  && Number.isInteger(value.expectedRevision) && value.expectedRevision >= 0
  && value.expectedRevision <= 10_000
  && /^[A-Za-z0-9_-]{32,200}$/u.test(value.executionClaim);

export function createGrammarMissionTransport({ fetcher = globalThis.fetch, origin = globalThis.location?.origin,
  clock = () => Date.now(), timeoutMs = 15_000 } = {}) {
  async function request(path, owner, body) {
    if (!origin || !path.startsWith('/api/v1/grammar/missions/')) throw new TypeError('Invalid mission request');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      response = await fetcher(origin + path, {
        method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: { 'X-EasyBoost-Expected-Owner': owner,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: controller.signal,
      });
    } catch (_) { clearTimeout(timer); throw Object.assign(new Error('Network outcome unknown'), { code: 'NETWORK_ERROR' }); }
    try {
    const responseOwner = response.headers.get('x-easyboost-response-owner');
    // Auth and gateway errors can precede the route's owner-binding middleware.
    if ((response.ok || responseOwner) && responseOwner !== owner)
      throw Object.assign(new Error('Owner changed'), { code: 'OWNER_MISMATCH', status: 403 });
    let payload;
    try { payload = await response.json(); }
    catch (_) {
      if (response.ok) throw Object.assign(new Error('Network outcome unknown'), { code: 'NETWORK_ERROR' });
      payload = {};
    }
    if (!payload || typeof payload !== 'object') payload = {};
    if (response.ok) return payload;
    const retryAfter = response.headers.get('retry-after');
    const serverDate = Date.parse(response.headers.get('date') || '');
    const seconds = /^\d+(?:\.\d+)?$/u.test(retryAfter || '') ? Number(retryAfter) : NaN;
    const date = Date.parse(retryAfter || '');
    const retryAfterMs = Number.isFinite(seconds) ? seconds * 1000
      : Number.isFinite(date) ? Math.max(0, date - (Number.isFinite(serverDate) ? serverDate : clock())) : null;
    throw Object.assign(new Error(payload.error?.message || `HTTP ${response.status}`), {
      code: payload.error?.code || 'REQUEST_FAILED', status: response.status,
      retryAfterMs: Number.isFinite(retryAfterMs) ? Math.min(retryAfterMs, 86_400_000) : null,
    });
    } finally { clearTimeout(timer); }
  }
  return Object.freeze({ get: (path, guard) => request(path, guard.owner),
    post: (path, body, guard) => request(path, guard.owner, body) });
}

export function grammarMissionOutboxKey(owner, generation) {
  return `${PREFIX}${encodeURIComponent(owner)}:g${generation}`;
}

// The injected sync is the existing owner authority. All local read-modify-write operations
// run under its durable Web Lock; HTTP never holds that lock.
export function createGrammarMissionOutbox({ sync, storage, api,
  now = () => Date.now(), random = Math.random, editorId, locks,
  setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  try {
    if (storage === undefined) storage = globalThis.localStorage;
    if (editorId === undefined) editorId = globalThis.crypto?.randomUUID?.();
    if (locks === undefined) locks = globalThis.navigator?.locks;
    if (api === undefined) api = createGrammarMissionTransport();
  } catch (_) { /* A browser can deny localStorage or crypto before app startup finishes. */ }
  if (!sync || !storage || !editorId || !locks?.request || !api?.get || !api?.post) {
    const unavailable = async () => failure('STORAGE_UNAVAILABLE');
    return Object.freeze({ inspect: unavailable, resume: unavailable, start: unavailable,
      reserveIssue: unavailable, takeoverIssue: unavailable, commitIssue: unavailable, resolveClosedIssue: unavailable,
      rejectIssue: unavailable,
      confirmPlanBinding: unavailable, releasePlanBinding: unavailable,
      verifyClosedReceipt: () => false,
      saveDraft: unavailable, fenceAssistance: unavailable, takeover: unavailable,
      queueCompletion: unavailable, flush: unavailable, flushUntilIdle: unavailable,
      lookupReceipt: unavailable,
      ownerChanged() {}, editorId: null });
  }
  let sessionSerial = 0;
  let retryTimer = null;
  const ownerChanged = () => { sessionSerial += 1; if (retryTimer !== null) clearTimer(retryTimer); retryTimer = null; };
  sync.onOwnerDeleted?.(ownerChanged);

  function binding() {
    const current = sync.currentOwnerBinding?.();
    return current && typeof current.username === 'string' && Number.isSafeInteger(current.generation)
      ? { owner: current.username, ownerGeneration: current.generation } : null;
  }
  function stillBound(guard) {
    const current = binding();
    const authority = sync.ownerAuthSnapshot?.(guard.owner);
    return Boolean(current && current.owner === guard.owner && current.ownerGeneration === guard.ownerGeneration
      && authority && !authority.deleted && authority.ownerGeneration === guard.ownerGeneration);
  }
  function validIssueRequest(request) {
    return request && typeof request === 'object' && !Array.isArray(request)
      && Object.keys(request).length === 5
      && ['requestId', 'objectiveId', 'mode', 'expectedObjectiveRevision', 'resume']
        .every((key) => Object.hasOwn(request, key))
      && validId(request.requestId)
      && typeof request.objectiveId === 'string'
      && /^[a-z][a-z0-9._:-]{0,127}$/u.test(request.objectiveId)
      && GRAMMAR_MISSION_MODES.includes(request.mode)
      && Number.isSafeInteger(request.expectedObjectiveRevision)
      && request.expectedObjectiveRevision >= 0
      && typeof request.resume === 'boolean'
      && bytes(request) <= GRAMMAR_MISSION_LIMITS.envelopeBytes;
  }
  function validIssueCatalog(catalog) {
    return typeof catalog?.version === 'string' && catalog.version.length > 0 && catalog.version.length <= 128
      && Array.isArray(catalog.objectives) && catalog.objectives.length > 0
      && Array.isArray(catalog.items) && catalog.items.length > 0
      && bytes(catalog) <= 2 * GRAMMAR_MISSION_LIMITS.envelopeBytes;
  }
  function read(guard) {
    let raw;
    try { raw = storage.getItem(grammarMissionOutboxKey(guard.owner, guard.ownerGeneration)); }
    catch (_) { return failure('STORAGE_UNAVAILABLE'); }
    if (raw === null) return { ok: true, record: { version: VERSION, owner: guard.owner,
      ownerGeneration: guard.ownerGeneration, revision: 0, active: null, issueIntent: null,
      pending: [], quarantine: [] }, missing: true };
    try {
      const record = JSON.parse(raw);
      if (record.version !== VERSION || record.owner !== guard.owner
        || record.ownerGeneration !== guard.ownerGeneration || !Number.isSafeInteger(record.revision)
        || !Array.isArray(record.pending) || !Array.isArray(record.quarantine)
        || (record.active?.planBinding && (!['pending', 'bound', 'standalone'].includes(record.active.planBinding.status)
          || (record.active.planBinding.status === 'pending'
            ? !validPlanBinding(record.active.planBinding.request)
            : record.active.planBinding.request !== undefined)))
        || (record.issueIntent !== undefined && record.issueIntent !== null
          && (!validIssueRequest(record.issueIntent.request)
            || typeof record.issueIntent.editorId !== 'string' || !record.issueIntent.editorId
            || (record.issueIntent.planBinding != null && !validPlanBinding(record.issueIntent.planBinding))
            || (record.issueIntent.catalogSnapshot != null && !validIssueCatalog(record.issueIntent.catalogSnapshot))
            || record.active))) return failure('UNSUPPORTED_VERSION');
      return { ok: true, record };
    } catch (_) { return failure('VALIDATION_ERROR'); }
  }
  function write(guard, record) {
    const key = grammarMissionOutboxKey(guard.owner, guard.ownerGeneration);
    const next = { ...record, revision: record.revision + 1 };
    try {
      const encoded = JSON.stringify(next);
      // The bundle contains the active draft, pending work and quarantine together.
      // Keep it within the same bounded local record before replacing the old value.
      if (bytes(next) > (MAX_PENDING + 1) * GRAMMAR_MISSION_LIMITS.envelopeBytes)
        return failure('LOCAL_QUEUE_FULL');
      storage.setItem(key, encoded);
      if (storage.getItem(key) !== encoded) return failure('STORAGE_UNAVAILABLE');
      return { ok: true, record: copy(next) };
    } catch (_) { return failure('STORAGE_UNAVAILABLE'); }
  }
  async function mutate(action) {
    const guard = binding();
    if (!guard) return failure('OWNER_MISMATCH');
    let result;
    try {
      result = await sync.withDurableOwnerIncarnationLock(guard, () => {
        if (!stillBound(guard)) return failure('OWNER_MISMATCH');
        const loaded = read(guard);
        if (!loaded.ok) return loaded;
        const changed = action(loaded.record, loaded.missing);
        if (!changed.ok || !changed.changed) return changed;
        return write(guard, loaded.record);
      });
    } catch (_) { return failure('STORAGE_UNAVAILABLE'); }
    return result?.code === 'GRAMMAR_MASTERY_QUEUE_LOCK_UNAVAILABLE' ? failure('STORAGE_UNAVAILABLE')
      : result?.code === 'GRAMMAR_MASTERY_OWNER_CHANGED' ? failure('OWNER_MISMATCH')
        : result || failure('STORAGE_UNAVAILABLE');
  }
  function validateDraft(draft) {
    return draft && validId(draft.missionId) && draft.manifest
      && (draft.manifest.missionId || draft.manifest.localMissionId) === draft.missionId
      && Array.isArray(draft.manifest.roleAssignments)
      && bytes(draft) <= GRAMMAR_MISSION_LIMITS.envelopeBytes;
  }
  function validateEnvelope(envelope, missionId) {
    return envelope && envelope.missionId === missionId && validId(envelope.missionId)
      && validId(envelope.completionId) && bytes(envelope) <= GRAMMAR_MISSION_LIMITS.envelopeBytes;
  }
  function enqueue(record, envelope, sourceDraft) {
    if (record.pending.length + record.quarantine.length >= MAX_PENDING) return failure('LOCAL_QUEUE_FULL');
    if ([...record.pending, ...record.quarantine].some((entry) => entry.envelope.missionId === envelope.missionId
      || entry.envelope.completionId === envelope.completionId)) return failure('PAYLOAD_CONFLICT');
    const entry = { envelope: copy(envelope), sourceDraft: copy(sourceDraft),
      state: 'queued', attempts: 0, nextAt: 0 };
    if (bytes(entry) > GRAMMAR_MISSION_LIMITS.envelopeBytes) return failure('LOCAL_QUEUE_FULL');
    record.pending.push(entry);
    return { ok: true };
  }
  function currentRevision(record, expectedRevision) {
    return Number.isSafeInteger(expectedRevision) && expectedRevision === record.revision;
  }
  function validFence(record, event) {
    if (!event || !validId(event.eventId) || !GRAMMAR_MISSION_SUBSTANTIVE_SUPPORT.includes(event.kind)) return false;
    const manifest = record.active?.draft?.manifest;
    if (!Array.isArray(manifest?.roleAssignments)) return false;
    return manifest.roleAssignments.some((assignment) => event.questionInstanceId ===
      grammarMissionQuestionInstanceId(record.active.draft.missionId, assignment.role, assignment.order));
  }
  function withFences(record, envelope) {
    const candidate = copy(envelope);
    if (!Array.isArray(candidate.supportEvents)) return null;
    for (const fence of record.active.fences || []) {
      const existing = candidate.supportEvents.find((event) => event.eventId === fence.eventId);
      if (existing && (existing.kind !== fence.kind || existing.questionInstanceId !== fence.questionInstanceId)) return null;
      if (!existing) candidate.supportEvents.push(copy(fence));
    }
    return validateEnvelope(candidate, record.active.draft.missionId) ? candidate : null;
  }

  async function inspect() {
    return mutate((record, missing) => ({ ok: true, changed: false, missing,
      revision: record.revision, active: copy(record.active), pending: copy(record.pending),
      quarantine: copy(record.quarantine), issueIntent: copy(record.issueIntent || null) }));
  }
  async function reserveIssue(request, expectedRevision, planBinding = null, catalogSnapshot = null) {
    if (!validIssueRequest(request) || planBinding && !validPlanBinding(planBinding)
      || catalogSnapshot && !validIssueCatalog(catalogSnapshot)) return failure('VALIDATION_ERROR');
    return mutate((record) => {
      if (record.active) return failure('ACTIVE_MISSION_EXISTS');
      if (record.issueIntent) {
        if (record.issueIntent.editorId !== editorId) return failure('CONFLICT');
        return { ok: true, changed: false, intent: copy(record.issueIntent) };
      }
      if (!currentRevision(record, expectedRevision)) return failure('CONFLICT');
      record.issueIntent = { request: copy(request), editorId,
        ...(planBinding ? { planBinding: copy(planBinding) } : {}),
        ...(catalogSnapshot ? { catalogSnapshot: copy(catalogSnapshot) } : {}) };
      return { ok: true, changed: true };
    });
  }
  async function takeoverIssue(expectedRevision) {
    return mutate((record) => {
      if (!record.issueIntent || !currentRevision(record, expectedRevision)) return failure('CONFLICT');
      record.issueIntent.editorId = editorId;
      return { ok: true, changed: true };
    });
  }
  async function rejectIssue(requestId, expectedRevision) {
    return mutate((record) => {
      if (!record.issueIntent || record.issueIntent.request.requestId !== requestId
        || record.issueIntent.editorId !== editorId || record.active
        || !currentRevision(record, expectedRevision)) return failure('CONFLICT');
      record.issueIntent = null;
      return { ok: true, changed: true };
    });
  }
  function matchesIssuedManifest(intent, requestId, manifest) {
    return intent?.request.requestId === requestId
      && manifest?.objectiveRef?.objectiveId === intent.request.objectiveId
      && manifest.mode === intent.request.mode
      && manifest.expectedObjectiveRevision === intent.request.expectedObjectiveRevision;
  }
  async function commitIssue(requestId, draft, expectedRevision) {
    if (!validateDraft(draft) || draft.assisted === true) return failure('VALIDATION_ERROR');
    return mutate((record) => {
      if (!matchesIssuedManifest(record.issueIntent, requestId, draft.manifest)
        || record.issueIntent.editorId !== editorId || record.active
        || !currentRevision(record, expectedRevision)) return failure('CONFLICT');
      record.active = { draft: copy(draft), editorId, assisted: false, fences: [],
        ...(record.issueIntent.planBinding ? { planBinding: { status: 'pending',
          request: copy(record.issueIntent.planBinding) } } : {}) };
      record.issueIntent = null;
      return { ok: true, changed: true };
    });
  }
  async function confirmPlanBinding(missionId, expectedRevision) {
    return mutate((record) => {
      if (record.active?.draft.missionId !== missionId || record.active.editorId !== editorId
        || !currentRevision(record, expectedRevision)
        || record.active.planBinding?.status !== 'pending') return failure('CONFLICT');
      record.active.planBinding = { status: 'bound' };
      return { ok: true, changed: true };
    });
  }
  async function releasePlanBinding(missionId, expectedRevision) {
    return mutate((record) => {
      if (record.active?.draft.missionId !== missionId || record.active.editorId !== editorId
        || !currentRevision(record, expectedRevision)
        || record.active.planBinding?.status !== 'pending') return failure('CONFLICT');
      record.active.planBinding = { status: 'standalone' };
      return { ok: true, changed: true };
    });
  }
  async function resolveClosedIssue(requestId, manifest, receipt, expectedRevision) {
    if (!verifyClosedReceipt(manifest, receipt)) return failure('INVALID_RECEIPT');
    return mutate((record) => {
      if (!matchesIssuedManifest(record.issueIntent, requestId, manifest)
        || record.issueIntent.editorId !== editorId || !currentRevision(record, expectedRevision))
        return failure('CONFLICT');
      record.issueIntent = null;
      return { ok: true, changed: true };
    });
  }
  async function resume(missionId) {
    const result = await inspect();
    if (!result.ok) return result;
    return result.active?.draft.missionId === missionId ? result
      : failure('UNKNOWN_LOCAL_HISTORY');
  }
  async function start(draft, { partialEnvelope = null, expectedRevision } = {}) {
    if (!validateDraft(draft) || draft.assisted === true) return failure('VALIDATION_ERROR');
    return mutate((record) => {
      if (record.issueIntent) return failure('CONFLICT');
      if (record.active) {
        if (record.active.editorId !== editorId) return failure('CONFLICT');
        if (!currentRevision(record, expectedRevision)) return failure('CONFLICT');
        if (!partialEnvelope || !validateEnvelope(partialEnvelope, record.active.draft.missionId)
          || partialEnvelope.terminalReason !== 'partial') return failure('ACTIVE_MISSION_EXISTS');
        const complete = withFences(record, partialEnvelope);
        if (!complete) return failure('VALIDATION_ERROR');
        const queued = enqueue(record, complete, record.active.draft);
        if (!queued.ok) return queued;
      }
      if ([...record.pending, ...record.quarantine].some((entry) => entry.envelope.missionId === draft.missionId))
        return failure('PAYLOAD_CONFLICT');
      record.active = { draft: copy(draft), editorId, assisted: false, fences: [] };
      return { ok: true, changed: true };
    });
  }
  async function saveDraft(draft, expectedRevision) {
    if (!validateDraft(draft)) return failure('VALIDATION_ERROR');
    return mutate((record) => {
      if (!record.active || record.active.draft.missionId !== draft.missionId) return failure('CONFLICT');
      if (record.active.editorId !== editorId) return failure('CONFLICT');
      if (!currentRevision(record, expectedRevision)) return failure('CONFLICT');
      if (JSON.stringify(draft.manifest) !== JSON.stringify(record.active.draft.manifest))
        return failure('CONFLICT');
      if (record.active.assisted && draft.assisted !== true) return failure('CONFLICT');
      record.active.draft = copy(draft);
      return { ok: true, changed: true };
    });
  }
  async function fenceAssistance(missionId, event, expectedRevision) {
    return mutate((record) => {
      if (record.active?.draft.missionId !== missionId || record.active.editorId !== editorId)
        return failure('CONFLICT');
      if (!currentRevision(record, expectedRevision)) return failure('CONFLICT');
      if (!validFence(record, event)) return failure('VALIDATION_ERROR');
      if ((record.active.fences || []).length >= GRAMMAR_MISSION_LIMITS.supportEvents)
        return failure('LOCAL_QUEUE_FULL');
      record.active.fences ||= [];
      record.active.fences.push(copy(event));
      record.active.assisted = true;
      record.active.draft.assisted = true;
      return { ok: true, changed: true };
    });
  }
  async function takeover(missionId, expectedRevision) {
    return mutate((record) => {
      if (record.active?.draft.missionId !== missionId) return failure('UNKNOWN_LOCAL_HISTORY');
      if (!currentRevision(record, expectedRevision)) return failure('CONFLICT');
      record.active.editorId = editorId;
      return { ok: true, changed: true };
    });
  }
  async function queueCompletion(envelope, expectedRevision) {
    if (!envelope || !validId(envelope.missionId) || !validateEnvelope(envelope, envelope.missionId))
      return failure('VALIDATION_ERROR');
    return mutate((record) => {
      if (record.active?.draft.missionId !== envelope.missionId || record.active.editorId !== editorId)
        return failure('CONFLICT');
      if (!currentRevision(record, expectedRevision))
        return failure('CONFLICT');
      const complete = withFences(record, envelope);
      if (!complete) return failure('VALIDATION_ERROR');
      const queued = enqueue(record, complete, record.active.draft);
      if (!queued.ok) return queued;
      record.active = null;
      return { ok: true, changed: true };
    });
  }
  function delay(attempts, retryAfterMs) {
    if (Number.isFinite(retryAfterMs) && retryAfterMs >= 0) return retryAfterMs;
    return Math.min(1000 * 2 ** Math.min(attempts, 8), 300_000) * (0.75 + random() * 0.5);
  }
  const exactKeys = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
  const nonnegative = (value) => Number.isSafeInteger(value) && value >= 0;
  const positive = (value) => Number.isSafeInteger(value) && value >= 1;
  const stable = (value) => typeof value === 'string' && /^[a-z][a-z0-9._:-]{0,127}$/u.test(value);
  const version = (value) => typeof value === 'string' && /^[a-z][a-z0-9._:-]{1,79}$/u.test(value);
  const ref = (value) => exactKeys(value, ['catalogVersion', 'itemId', 'itemRevision'])
    && version(value.catalogVersion) && stable(value.itemId) && positive(value.itemRevision);
  function validReceipt(value, envelope, sourceDraft) {
    const manifest = sourceDraft?.manifest;
    const answers = new Map((envelope?.answers || []).map((answer) => [answer.answerId, answer]));
    return exactKeys(value, ['receiptId', 'missionId', 'completionId', 'payloadDigest', 'acceptedAt',
      'objectiveRef', 'catalogVersion', 'policyVersion', 'resultKind', 'canonicalOutcomes',
      'participationFactId', 'objectiveRevision', 'evidenceStage', 'reviewStatus', 'eligibleAt',
      'rewardFacts', 'unlockedCriteria', 'planSync'])
      && validId(value.receiptId) && value.missionId === (envelope?.missionId || manifest?.missionId)
      && (envelope ? value.completionId === envelope.completionId : validId(value.completionId))
      && /^[0-9a-f]{64}$/u.test(value.payloadDigest)
      && nonnegative(value.acceptedAt) && value.acceptedAt >= manifest?.issuedAt
      && exactKeys(value.objectiveRef, ['objectiveId', 'objectiveRevision'])
      && stable(value.objectiveRef.objectiveId)
      && value.objectiveRef.objectiveId === manifest?.objectiveRef?.objectiveId
      && value.objectiveRef.objectiveRevision === manifest?.objectiveRef?.objectiveRevision
      && positive(value.objectiveRef.objectiveRevision)
      && version(value.catalogVersion) && value.catalogVersion === manifest?.catalogVersion
      && value.policyVersion === GRAMMAR_MISSION_POLICY_VERSION
      && GRAMMAR_MISSION_RESULT_KINDS.includes(value.resultKind)
      && Array.isArray(value.canonicalOutcomes)
      && value.canonicalOutcomes.length <= GRAMMAR_MISSION_LIMITS.answerRecords
      && value.canonicalOutcomes.every((row) => {
        const answer = answers.get(row?.answerId);
        const assignment = manifest?.roleAssignments?.find((candidate) =>
          row?.questionInstanceId === grammarMissionQuestionInstanceId(manifest.missionId,
            candidate.role, candidate.order));
        return exactKeys(row, ['answerId', 'questionInstanceId', 'itemRef', 'role', 'correct',
          'assisted', 'diagnosis']) && validId(row.answerId)
          && typeof row.questionInstanceId === 'string' && row.questionInstanceId.length >= 1
          && row.questionInstanceId.length <= 160
          && (envelope ? answer && row.questionInstanceId === answer.questionInstanceId
            : assignment && row.role === assignment.role)
          && ref(row.itemRef)
          && row.itemRef.catalogVersion === (envelope ? answer.itemRef.catalogVersion : assignment.itemRef.catalogVersion)
          && row.itemRef.itemId === (envelope ? answer.itemRef.itemId : assignment.itemRef.itemId)
          && row.itemRef.itemRevision === (envelope ? answer.itemRef.itemRevision : assignment.itemRef.itemRevision)
          && ['guided', 'repair', 'initial', 'delayed', 'maintenance'].includes(row.role)
          && (!envelope || row.role === answer.role) && typeof row.correct === 'boolean'
          && typeof row.assisted === 'boolean'
          && (row.diagnosis === null || ['known_error', 'possible_typo', 'unclassified'].includes(row.diagnosis));
      })
      && (value.participationFactId === null || validId(value.participationFactId))
      && nonnegative(value.objectiveRevision)
      && GRAMMAR_MISSION_EVIDENCE_STAGES.includes(value.evidenceStage)
      && GRAMMAR_MISSION_REVIEW_STATUSES.includes(value.reviewStatus)
      && (value.eligibleAt === null || nonnegative(value.eligibleAt))
      && Array.isArray(value.rewardFacts) && value.rewardFacts.length <= 32
      && value.rewardFacts.every((fact) => exactKeys(fact, ['id', 'kind', 'points'])
        && validId(fact.id) && stable(fact.kind) && nonnegative(fact.points))
      && Array.isArray(value.unlockedCriteria) && value.unlockedCriteria.length <= 32
      && value.unlockedCriteria.every(stable)
      && ['not_applicable', 'pending', 'applied', 'conflict'].includes(value.planSync);
  }
  function verifyClosedReceipt(manifest, receipt) {
    return validReceipt(receipt, null, { manifest });
  }
  async function updateEntry(guard, missionId, completionId, action) {
    if (!stillBound(guard)) return failure('OWNER_MISMATCH');
    return mutate((record) => {
      const index = record.pending.findIndex((entry) => entry.envelope.missionId === missionId
        && entry.envelope.completionId === completionId);
      if (index < 0) return failure('CONFLICT');
      action(record, index);
      return { ok: true, changed: true };
    });
  }
  async function flushOnce() {
    const guard = binding();
    const session = sessionSerial;
    if (!guard) return failure('OWNER_MISMATCH');
    if (!api?.get || !api?.post) return failure('STORAGE_UNAVAILABLE');
    const state = await inspect();
    if (!state.ok) return state;
    const first = state.pending[0];
    if (!first) return { ok: true, status: 'empty' };
    if (first.state === 'blocked') return failure(first.code || 'PAYLOAD_CONFLICT');
    if (first.nextAt > now()) return { ok: true, status: 'backoff', nextAt: first.nextAt };
    const envelope = first.envelope;
    const path = `/api/v1/grammar/missions/${encodeURIComponent(envelope.missionId)}`;
    let receipt = null;
    let error = null;
    // A lost POST response is resolved by lookup before replaying the exact stored payload.
    if (first.state === 'unknown') {
      try { receipt = (await api.get(`${path}/receipt`, guard)).receipt; }
      catch (caught) { if (caught.status !== 404) error = caught; }
    }
    if (!receipt && !error) {
      try { receipt = (await api.post(`${path}/completions`, copy(envelope), guard)).receipt; }
      catch (caught) { error = caught; }
    }
    if (!stillBound(guard) || session !== sessionSerial) return failure('OWNER_MISMATCH');
    if (receipt) {
      if (receipt.missionId !== envelope.missionId || receipt.completionId !== envelope.completionId) {
        const quarantined = await updateEntry(guard, envelope.missionId, envelope.completionId, (record, index) => {
          const [entry] = record.pending.splice(index, 1);
          record.quarantine.push({ ...entry, state: 'blocked', code: 'PAYLOAD_CONFLICT', receipt: copy(receipt) });
        });
        return quarantined.ok ? failure('PAYLOAD_CONFLICT') : quarantined;
      }
      if (!validReceipt(receipt, envelope, first.sourceDraft)) error = { code: 'INVALID_RECEIPT' };
      else {
      const removed = await updateEntry(guard, envelope.missionId, envelope.completionId,
        (record, index) => { record.pending.splice(index, 1); });
      return removed.ok ? { ok: true, status: 'confirmed', receipt } : removed;
      }
    }
    const code = error?.code || 'NETWORK_ERROR';
    const blocked = ['PAYLOAD_CONFLICT', 'UNSUPPORTED_VERSION', 'CATALOG_UNAVAILABLE', 'VALIDATION_ERROR'].includes(code);
    if (['OWNER_MISMATCH', 'ACCESS_REQUIRED'].includes(code) || [401, 403].includes(error?.status))
      return failure(code === 'ACCESS_REQUIRED' ? code : 'OWNER_MISMATCH');
    const updated = await updateEntry(guard, envelope.missionId, envelope.completionId, (record, index) => {
      const entry = record.pending[index];
      entry.attempts += 1;
      entry.state = blocked ? 'blocked' : 'unknown';
      entry.code = code;
      entry.nextAt = blocked ? 0 : now() + delay(entry.attempts, error?.retryAfterMs);
      if (blocked) record.quarantine.push(...record.pending.splice(index, 1));
    });
    return updated.ok ? failure(code, { retryable: !blocked }) : updated;
  }
  async function flush() {
    const guard = binding();
    if (!guard) return failure('OWNER_MISMATCH');
    if (!locks?.request) return failure('STORAGE_UNAVAILABLE');
    try {
      return await locks.request(`easyboost-grammar-mission-flush:${guard.owner}:g${guard.ownerGeneration}`,
        { mode: 'exclusive', ifAvailable: true }, (lock) => lock ? flushOnce() : failure('CONFLICT'));
    } catch (_) { return failure('STORAGE_UNAVAILABLE'); }
  }
  async function flushUntilIdle() {
    let outcome;
    for (let index = 0; index < MAX_PENDING; index += 1) {
      outcome = await flush();
      if (!outcome.ok || outcome.status !== 'confirmed') break;
    }
    if (outcome?.code === 'CONFLICT') return outcome;
    if (retryTimer !== null) clearTimer(retryTimer);
    retryTimer = null;
    const pending = await inspect();
    if ((outcome?.retryable || outcome?.status === 'backoff')
      && pending.ok && pending.pending[0] && pending.pending[0].state === 'unknown') {
      const guard = binding(); const session = sessionSerial;
      const wait = Math.max(1, Math.min(86_400_000, pending.pending[0].nextAt - now()));
      retryTimer = setTimer(() => {
        retryTimer = null;
        if (session === sessionSerial && guard && stillBound(guard)) void flushUntilIdle();
      }, wait);
    }
    return outcome || { ok: true, status: 'empty' };
  }
  async function lookupReceipt(envelope, sourceDraft) {
    const guard = binding();
    const session = sessionSerial;
    if (!guard || !validateEnvelope(envelope, envelope?.missionId)
      || sourceDraft?.missionId !== envelope.missionId) return failure('VALIDATION_ERROR');
    try {
      const payload = await api.get(`/api/v1/grammar/missions/${envelope.missionId}/receipt`, guard);
      if (!stillBound(guard) || session !== sessionSerial) return failure('OWNER_MISMATCH');
      return validReceipt(payload?.receipt, envelope, sourceDraft)
        ? { ok: true, status: 'confirmed', receipt: payload.receipt }
        : failure('INVALID_RECEIPT');
    } catch (error) {
      if (!stillBound(guard) || session !== sessionSerial) return failure('OWNER_MISMATCH');
      return failure(error?.code || 'NETWORK_ERROR');
    }
  }
  return Object.freeze({ inspect, resume, start, reserveIssue, takeoverIssue, commitIssue, resolveClosedIssue, rejectIssue,
    confirmPlanBinding, releasePlanBinding,
    verifyClosedReceipt,
    saveDraft, fenceAssistance, takeover,
    queueCompletion, flush, flushUntilIdle, lookupReceipt, ownerChanged, editorId });
}
