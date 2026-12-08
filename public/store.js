(function initializeEasyBoostStore(global) {
  'use strict';

  const sync = global.EasyBoostSync;
  const incarnation = global.EasyBoostOwnerIncarnation;
  const SNAPSHOT_VERSION = 2;
  const LISTENING_REVIEW_LIMIT = 12;
  const LISTENING_PROGRESS_FIELDS = ['lis', 'lisExam', 'listeningPilotHistory'];
  const LISTENING_ATTEMPT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
  const READING_DRAFT_FIELDS = Object.freeze({ full: 'readingPilotDraft', short: 'readingTrainingDraft' });
  let mergeWordSnapshot = null;
  let wordJournal = null;

  function configureWordProgressSnapshots(merge,journal=null) {
    if (typeof merge !== 'function') throw new TypeError('Word snapshot merger is required');
    mergeWordSnapshot = merge;
    wordJournal = journal;
  }

  function recoverJournal(state,username,generation){
    if(!wordJournal||!mergeWordSnapshot)return state;
    const authority={owner:username,ownerGeneration:generation},outbox=wordJournal.read(authority);
    return outbox?mergeWordSnapshot(state,{wordProgressOutbox:outbox},authority)||state:state;
  }

  function clearWordProgressJournal(owner,ownerGeneration){
    try{return !wordJournal||wordJournal.clear({owner,ownerGeneration})}catch(_){return false}
  }

  function readingWordAuthority({username,generation}){
    const current=sync?.currentOwnerBinding?.();
    return current?.username===username&&current.generation===generation?{owner:username,ownerGeneration:generation}:null;
  }
  function readingWordEdits(binding,acknowledged=null){
    const authority=readingWordAuthority(binding);
    if(!authority)return [];
    try{
      if(acknowledged)wordJournal?.acknowledgeReadingCards(authority,acknowledged);
      return wordJournal?.readReadingCards(authority)||[];
    }catch(_){return []}
  }
  function appendReadingWordEdit(binding,edit){
    const authority=readingWordAuthority(binding);
    if(!authority||!wordJournal)return false;
    try{
      const entry=wordJournal.appendReadingCard(authority,edit);
      if(readingWordAuthority(binding))return true;
      wordJournal.acknowledgeReadingCards(authority,[entry]);
      return false;
    }catch(_){return false}
  }
  function readingWordProjection(binding){
    const authority=readingWordAuthority(binding);
    return authority?wordJournal?.readPersonalWords(authority)||null:null;
  }
  function saveReadingWordProjection(binding,state){
    const authority=readingWordAuthority(binding);
    if(!authority||!wordJournal)return false;
    try{return wordJournal.writePersonalWords(authority,state)}catch(_){return false}
  }

  function validOwner(value) {
    return typeof value === 'string' && value.length > 0 && value.length <= 64
      && !/[\u0000-\u001f\u007f]/u.test(value);
  }

  function listeningReviewPrefix(username, generation) {
    return 'easyboost.listening-review.v1:' + encodeURIComponent(username) + ':' + generation + ':';
  }

  function listeningReviewKeys(prefix) {
    const keys = [];
    for (let index = 0; index < global.localStorage.length; index += 1) {
      const key = global.localStorage.key(index);
      if (key?.startsWith(prefix)) keys.push(key);
    }
    return keys;
  }

  function listeningReviewRecord(snapshot, username, generation) {
    if (snapshot?.schema !== 'listening-runner-v1' || snapshot.phase !== 'result'
      || snapshot.owner?.username !== username || snapshot.owner.generation !== generation) return null;
    const evidence = snapshot.kind === 'exam' ? snapshot.evidence?.gist : snapshot.evidence;
    const id = evidence?.id;
    if (typeof id !== 'string' || !LISTENING_ATTEMPT_ID.test(id)) return null;
    const time = snapshot.finishedAt ?? evidence.startedAt;
    return { key: listeningReviewPrefix(username, generation) + id, snapshot, time: Number.isFinite(time) ? time : 0 };
  }

  function readListeningReviewRecords(username, generation) {
    return listeningReviewKeys(listeningReviewPrefix(username, generation)).flatMap((key) => {
      try {
        const record = listeningReviewRecord(JSON.parse(global.localStorage.getItem(key)), username, generation);
        return record?.key === key ? [record] : [];
      } catch (_) { return []; }
    });
  }

  function newestListeningReviews(records) {
    return records.sort((left, right) => right.time - left.time || right.key.localeCompare(left.key));
  }

  function persistListeningReviews(history, username, generation) {
    const saved = new Map(readListeningReviewRecords(username, generation).map((record) => [record.key, record]));
    const candidates = new Map(saved);
    if (Array.isArray(history)) {
      for (const snapshot of history.slice(0, LISTENING_REVIEW_LIMIT + 1)) {
        const record = listeningReviewRecord(snapshot, username, generation);
        if (record && !candidates.has(record.key)) candidates.set(record.key, record);
      }
    }
    const ranked = newestListeningReviews([...candidates.values()]);
    // Independent attempt keys let two tabs append without replacing each other's archive.
    for (const { key, snapshot } of ranked.slice(0, LISTENING_REVIEW_LIMIT)) {
      if (!saved.has(key) && global.localStorage.getItem(key) === null) global.localStorage.setItem(key, JSON.stringify(snapshot));
    }
    for (const { key } of ranked.slice(LISTENING_REVIEW_LIMIT)) {
      if (saved.has(key)) global.localStorage.removeItem(key);
    }
    return ranked.slice(0, LISTENING_REVIEW_LIMIT).map(({ snapshot }) => snapshot);
  }

  function clearListeningReviewHistory(username, generation) {
    if (!validOwner(username) || !Number.isSafeInteger(generation) || generation < 0) return false;
    try {
      for (const key of listeningReviewKeys(listeningReviewPrefix(username, generation))) global.localStorage.removeItem(key);
      return true;
    } catch (_) { return false; }
  }

  function saveListeningReview(authority, snapshot) {
    if (!matchesWorkflowOwner(authority)) return false;
    const { username, generation } = authority;
    if (!listeningReviewRecord(snapshot, username, generation)) return false;
    try {
      persistListeningReviews([snapshot], username, generation);
      if (matchesWorkflowOwner(authority)) return true;
      const current = sync?.ownerAuthSnapshot?.(username);
      if (current && (current.deleted || current.ownerGeneration !== generation)) clearListeningReviewHistory(username, generation);
      return false;
    } catch (_) { return false; }
  }

  function readCurrentOwner() {
    return incarnation?.readCurrentOwner?.() || null;
  }

  function writeCurrentOwner(owner, ownerGeneration) {
    if (!validOwner(owner) || !Number.isSafeInteger(ownerGeneration) || ownerGeneration < 0) return Promise.resolve(false);
    return incarnation.withOwnerLock(owner, (token) => incarnation.writeCurrentOwnerLocked(owner, ownerGeneration, token));
  }

  function clearCurrentOwner(owner, ownerGeneration, ownerLockToken = null) {
    if (!validOwner(owner) || !Number.isSafeInteger(ownerGeneration) || ownerGeneration < 0) return Promise.resolve(false);
    return incarnation.clearMatchingStorage(owner, 'eb_current', (raw) => {
      try {
        const value = JSON.parse(raw);
        return value?.version === 1 && value.owner === owner && value.ownerGeneration === ownerGeneration;
      } catch (_) { return ownerGeneration === 0 && raw === owner; }
    }, ownerLockToken);
  }

  function legacyDataKey(username) {
    return `eb_data_${username || 'guest'}`;
  }

  function dataKey(username, ownerGeneration) {
    return `${legacyDataKey(username)}_g${ownerGeneration}`;
  }

  function normalize(value) {
    const state = value && typeof value === 'object' ? value : {};
    state.box = state.box || {};
    state.wstatus = state.wstatus || {};
    state.learned = state.learned == null ? 0 : state.learned;
    state.streak = state.streak == null ? 0 : state.streak;
    state.lastDay = state.lastDay || null;
    state.dayMin = state.dayMin == null ? 0 : state.dayMin;
    state.dayMinDate = state.dayMinDate || new Date().toISOString().slice(0, 10);
    state.works = Array.isArray(state.works) ? state.works : [];
    state.essays = Number.isSafeInteger(state.essays) && state.essays >= 0 ? state.essays : 0;
    state.speak = state.speak || 0;
    state.srs = state.srs || {};
    state.personalWords = Array.isArray(state.personalWords) ? state.personalWords : [];
    state.personalWordTombstones = Array.isArray(state.personalWordTombstones)
      ? state.personalWordTombstones : [];
    state.prog = state.prog || { words: 0, gram: 0, read: 0, listen: 0, write: 0, speak: 0 };
    return state;
  }

  function expectedOwnerGeneration(username, provided) {
    if (Number.isSafeInteger(provided) && provided >= 0) return provided;
    const bound = sync?.ownerBoundGeneration?.(username);
    if (Number.isSafeInteger(bound) && bound >= 0) return bound;
    const current = sync?.ownerAuthSnapshot?.(username)?.ownerGeneration;
    return Number.isSafeInteger(current) && current >= 0 ? current : 0;
  }

  function readingDraftKey(username, generation, kind) {
    return `easyboost_reading_draft_v1:${encodeURIComponent(username)}:${generation}:${kind}`;
  }

  function matchesWorkflowOwner(authority) {
    const binding = sync?.currentOwnerBinding?.();
    return validOwner(authority?.username) && Number.isSafeInteger(authority.generation) && authority.generation >= 0
      && binding?.username === authority.username && binding.generation === authority.generation;
  }

  function listeningWorkflowKey(username, generation) {
    return `easyboost.listening-workflow.v1:${encodeURIComponent(username)}:${generation}`;
  }

  function listeningClockPrefix(username, generation) {
    return `easyboost.listening-clock.v1:${encodeURIComponent(username)}:${generation}:`;
  }

  function listeningAttemptId(runner) {
    return runner?.kind === 'exam' ? runner.evidence?.gist?.id : runner?.evidence?.id;
  }

  function validListeningRunner(runner, username, generation) {
    if (!runner || runner.schema !== 'listening-runner-v1' || runner.owner?.username !== username
      || runner.owner.generation !== generation || !['question', 'result'].includes(runner.phase)
      || !['matching', 'true_false', 'interview', 'exam'].includes(runner.kind)) return false;
    const id = listeningAttemptId(runner);
    return typeof id === 'string' && LISTENING_ATTEMPT_ID.test(id);
  }

  function validDisputedListeningDraft(draft, username, generation) {
    const { runner, receipts } = draft || {};
    return validListeningRunner(runner, username, generation) && runner.phase === 'question'
      && Array.isArray(receipts) && receipts.length === (runner.kind === 'exam' ? 2 : 1)
      && receipts.some(Boolean) && receipts.every((receipt) => receipt === null
        || Number.isSafeInteger(receipt?.score) && Number.isSafeInteger(receipt.maxScore)
          && receipt.score >= 0 && receipt.maxScore > 0 && receipt.score <= receipt.maxScore);
  }

  function listeningProgressProjection(source) {
    const progress = {};
    for (const key of LISTENING_PROGRESS_FIELDS) {
      const value = source?.[key];
      if (value && typeof value === 'object' && !Array.isArray(value)) progress[key] = value;
    }
    return progress;
  }

  function validListeningOutbox(pending, username, generation) {
    if (!Array.isArray(pending)) return false;
    const ids = new Set();
    return pending.every((entry) => {
      const { id, evidence, result } = entry || {};
      if (typeof id !== 'string' || !LISTENING_ATTEMPT_ID.test(id) || ids.has(id)
        || evidence?.id !== id || evidence.module !== 'listening' || evidence.ownerBinding?.username !== username
        || evidence.ownerBinding.generation !== generation || !Number.isSafeInteger(result?.score) || result.score < 0
        || !Number.isSafeInteger(result.maxScore) || result.maxScore < 1 || result.score > result.maxScore
        || !Number.isFinite(result.durationMs) || result.durationMs < 0) return false;
      ids.add(id);
      return true;
    });
  }

  function applyListeningClock(record, username, generation) {
    if (record.runner?.kind !== 'exam' || record.runner.phase !== 'question') return record;
    try {
      const key = listeningClockPrefix(username, generation) + record.revision;
      const checkpoint = JSON.parse(global.localStorage.getItem(key));
      if (checkpoint?.id === listeningAttemptId(record.runner) && Number.isFinite(checkpoint.elapsedMs)
        && checkpoint.elapsedMs > record.runner.elapsedMs) {
        record.runner = { ...record.runner, elapsedMs: checkpoint.elapsedMs };
      }
    } catch (_) { /* The full workflow remains readable if the clock checkpoint is damaged. */ }
    return record;
  }

  function checkpointListeningClock(authority, revision, id, elapsedMs) {
    if (!Number.isFinite(elapsedMs) || elapsedMs < 0) return false;
    const record = readListeningWorkflow(authority);
    const runner = record?.runner;
    if (record?.revision !== revision || runner?.kind !== 'exam' || runner.phase !== 'question'
      || listeningAttemptId(runner) !== id) return false;
    if (runner.elapsedMs >= elapsedMs) return true;
    try {
      // A closing page cannot await Web Locks. This separate, revision-scoped key
      // cannot replace answers, playback counts, or a terminal result.
      const key = listeningClockPrefix(authority.username, authority.generation) + revision;
      global.localStorage.setItem(key, JSON.stringify({ id, elapsedMs }));
      return true;
    } catch (_) { return false; }
  }

  function storedListeningWorkflow(username, generation) {
    const raw = global.localStorage.getItem(listeningWorkflowKey(username, generation));
    if (raw === null) return null;
    const record = JSON.parse(raw);
    if (!record || record.version !== 1 || !Number.isSafeInteger(record.revision) || record.revision < 1
      || (record.runner !== null && !validListeningRunner(record.runner, username, generation))
      || !validListeningOutbox(record.pending, username, generation)) throw new TypeError('Invalid Listening workflow');
    const disputedDrafts = Array.isArray(record.disputedDrafts)
      ? record.disputedDrafts.filter((draft) => validDisputedListeningDraft(draft, username, generation)) : [];
    return applyListeningClock({ revision: record.revision, runner: record.runner,
      progress: listeningProgressProjection(record.progress), pending: record.pending,
      ...(disputedDrafts.length ? { disputedDrafts } : {}) }, username, generation);
  }

  function readListeningWorkflow(authority) {
    if (!matchesWorkflowOwner(authority)) return null;
    const { username, generation } = authority;
    try {
      const record = storedListeningWorkflow(username, generation);
      if (record) return record;
      const raw = global.localStorage.getItem(dataKey(username, generation))
        ?? (generation === 0 ? global.localStorage.getItem(legacyDataKey(username)) : null);
      let parsed = null;
      try { parsed = JSON.parse(raw); } catch (_) { /* No recoverable legacy snapshot. */ }
      const state = parsed?.version === SNAPSHOT_VERSION
        ? (parsed.ownerGeneration === generation ? parsed.state : null) : (generation === 0 ? parsed : null);
      const runner = validListeningRunner(state?.listeningRunner, username, generation) ? state.listeningRunner : null;
      const saved = state && parsed?.legacyListeningCredit;
      const legacySnapshot = runner?.phase === 'question'
        ? listeningProgressProjection(saved?.id === listeningAttemptId(runner) ? saved.progress : state) : null;
      return applyListeningClock({ revision: 0, runner, progress: listeningProgressProjection(state), pending: [],
        ...(legacySnapshot ? { legacySnapshot } : {}) }, username, generation);
    } catch (_) { return null; }
  }

  async function withListeningWorkflow(authority, callback) {
    const unavailable = { status: 'storage_unavailable', record: null };
    const changed = { status: 'owner_changed', record: null };
    if (!matchesWorkflowOwner(authority)) return changed;
    try {
      const result = await incarnation?.withOwnerLock(authority.username, (token) => {
        if (!matchesWorkflowOwner(authority)) return changed;
        const record = readListeningWorkflow(authority);
        return record ? callback(record, token) : unavailable;
      });
      return result ?? unavailable;
    } catch (_) { return unavailable; }
  }

  function commitListeningWorkflow(authority, expectedRevision, next, lockToken) {
    if (!matchesWorkflowOwner(authority)) return { status: 'owner_changed', record: null };
    const { username, generation } = authority;
    const current = readListeningWorkflow(authority);
    const unavailable = { status: 'storage_unavailable', record: current };
    if (!current || !incarnation?.tokenMatches(lockToken, username)) return unavailable;
    if (current.revision !== expectedRevision) return { status: 'stale', record: current };
    let runner = next?.runner;
    const revision = current.revision + 1;
    if (!Number.isSafeInteger(revision) || (runner !== null && !validListeningRunner(runner, username, generation))
      || !validListeningOutbox(next.pending, username, generation)) return unavailable;
    const previousId = listeningAttemptId(current.runner);
    const nextId = listeningAttemptId(runner);
    if ((runner?.phase === 'result' && (current.runner?.phase !== 'question' || previousId !== nextId))
      || (current.runner?.phase === 'result' && previousId === nextId)) return { status: 'stale', record: current };
    if (runner?.kind === 'exam' && runner.phase === 'question' && previousId === nextId
      && current.runner.elapsedMs > runner.elapsedMs) runner = { ...runner, elapsedMs: current.runner.elapsedMs };
    const disputedDrafts = current.disputedDrafts ?? [];
    if (next.disputedReceipts !== undefined) {
      const dispute = { runner: current.runner, receipts: next.disputedReceipts };
      if (runner !== null || !validDisputedListeningDraft(dispute, username, generation)) return unavailable;
      if (!disputedDrafts.some((draft) => listeningAttemptId(draft.runner) === previousId)) disputedDrafts.unshift(dispute);
    }
    try {
      const pending = new Map(current.pending.map((entry) => [entry.id, entry]));
      for (const entry of next.pending) if (!pending.has(entry.id)) pending.set(entry.id, entry);
      const progress = { ...current.progress, ...listeningProgressProjection(next.progress) };
      const record = { revision, runner, progress, pending: [...pending.values()],
        ...(disputedDrafts.length ? { disputedDrafts } : {}) };
      const encoded = JSON.stringify({ version: 1, ...record });
      global.localStorage.setItem(listeningWorkflowKey(username, generation), encoded);
      try { global.localStorage.removeItem(listeningClockPrefix(username, generation) + expectedRevision); } catch (_) { /* Older checkpoints cannot affect this revision. */ }
      // Return the independent persisted value, never a caller's subsequently mutable proposal.
      const saved = JSON.parse(encoded);
      delete saved.version;
      return { status: 'saved', record: saved };
    } catch (_) { return unavailable; }
  }

  async function ackListeningEvidence(authority, ids) {
    if (!Array.isArray(ids) || !ids.length) return false;
    const acknowledged = new Set(ids);
    return await withListeningWorkflow(authority, (record) => {
      const pending = record.pending.filter(({ id }) => !acknowledged.has(id));
      if (pending.length === record.pending.length) return true;
      const { username, generation } = authority;
      global.localStorage.setItem(listeningWorkflowKey(username, generation), JSON.stringify({ version: 1, ...record, pending }));
      return true;
    }) === true;
  }

  async function refreshListeningWorkflowProjection(authority, expectedRevision, serverState, canRefresh = () => true) {
    const incoming = listeningProgressProjection(serverState);
    if (!expectedRevision || !Object.keys(incoming).length) return false;
    return await withListeningWorkflow(authority, (record) => {
      if (!canRefresh() || record.revision !== expectedRevision || record.pending.length) return false;
      const queued = sync?.pendingModules?.() || {};
      if (LISTENING_PROGRESS_FIELDS.some((key) => Object.hasOwn(queued, key))) return false;
      const { username, generation } = authority;
      const progress = { ...record.progress, ...incoming };
      // The server aggregate may advance on another device. Reconcile only the clean
      // projection so a stale GET cannot change local answers or a pending result.
      const encoded = JSON.stringify({ version: 1, ...record, progress });
      global.localStorage.setItem(listeningWorkflowKey(username, generation), encoded);
      return true;
    }) === true;
  }

  function clearListeningWorkflow(username, generation) {
    if (!validOwner(username) || !Number.isSafeInteger(generation) || generation < 0) return false;
    try {
      global.localStorage.removeItem(listeningWorkflowKey(username, generation));
      const prefix = listeningClockPrefix(username, generation);
      for (let index = global.localStorage.length - 1; index >= 0; index--) {
        const key = global.localStorage.key(index);
        if (key?.startsWith(prefix)) global.localStorage.removeItem(key);
      }
      return true;
    } catch (_) { return false; }
  }

  function applyListeningWorkflow(state, username, generation) {
    const authority = sync?.ownerAuthSnapshot?.(username);
    if (authority && (authority.deleted || authority.ownerGeneration !== generation)) return state;
    try {
      const record = storedListeningWorkflow(username, generation);
      if (record) {
        state.listeningRunner = record.runner;
        Object.assign(state, record.progress);
      }
    } catch (_) { /* A workflow read reports corruption without resetting the durable record. */ }
    return state;
  }

  function versionedReadingDraft(username, generation, kind, fromNative = false) {
    let local = null;
    try {
      const saved = JSON.parse(global.localStorage.getItem(readingDraftKey(username, generation, kind)));
      if (saved?.version === 1 && Number.isSafeInteger(saved.revision) && saved.revision > 0
        && Object.hasOwn(saved, 'draft')) local = saved;
    } catch (_) { /* A missing record may have a legacy snapshot below. */ }
    if (kind !== 'full' || !fromNative) return local;
    const raw = global.EasyBoostAndroidRuntime?.readReadingDraft?.(username, generation);
    if (raw === undefined) return local;
    if (raw === null) return local || { revision: 0, draft: null };
    if (!raw || typeof raw !== 'object' || (raw.ownerId !== undefined && raw.ownerId !== username)) return local;
    const { _aisyReadingDraftRevision: revision, _aisyReadingDraftDeleted: deleted, ...draft } = raw;
    if (!Number.isSafeInteger(revision) || revision < 1) return local || { revision: 0, draft: raw };
    if (draft.ownerId !== username) return local;
    // The full draft is written to native storage first. It can survive a force-stop before the WebView mirror.
    if (local && local.revision >= revision) return local;
    return { revision, draft: deleted === true ? null : draft };
  }

  function readReadingDraft(authority, kind, fallback) {
    if (!Object.hasOwn(READING_DRAFT_FIELDS, kind) || !matchesWorkflowOwner(authority)) return { revision: 0, draft: undefined };
    const { username, generation } = authority;
    const field = READING_DRAFT_FIELDS[kind];
    const saved = versionedReadingDraft(username, generation, kind, true);
    if (saved?.revision) return { revision: saved.revision, draft: saved.draft };
    const local = loadLocal(username, generation, { restoreAndroidReadingDraft: true });
    return { revision: 0, draft: Object.hasOwn(local, field) ? local[field] : fallback };
  }

  function writeReadingDraft(authority, kind, expectedRevision, draft, options = {}) {
    const unavailable = { ok: false, reason: 'storage_unavailable' };
    const changedOwner = { ok: false, reason: 'owner_changed' };
    const android = global.EasyBoostAndroidRuntime;
    if (!matchesWorkflowOwner(authority)) return android ? changedOwner : Promise.resolve(changedOwner);
    if (!Object.hasOwn(READING_DRAFT_FIELDS, kind) || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
      return android ? unavailable : Promise.resolve(unavailable);
    }
    const { username, generation } = authority;
    let proposed;
    try { proposed = JSON.parse(JSON.stringify(draft)); }
    catch (_) { return android ? unavailable : Promise.resolve(unavailable); }
    function commit() {
      if (!matchesWorkflowOwner(authority)) return changedOwner;
      const current = readReadingDraft(authority, kind);
      if (current.revision !== expectedRevision) return { ok: false, reason: 'stale', current };
      let next = { revision: expectedRevision + 1, draft: proposed };
      if (options.clockOnly === true) {
        if (kind !== 'full' || !current.draft || current.draft.id !== proposed?.id || current.draft.submission) {
          return { ok: false, reason: 'stale', current };
        }
        if (!current.revision || !Number.isSafeInteger(proposed.durationMs) || proposed.durationMs <= current.draft.durationMs) {
          return { ok: true, ...current };
        }
        next = { revision: current.revision, draft: { ...current.draft, durationMs: proposed.durationMs } };
      } else if (kind === 'full' && proposed && current.draft?.id === proposed.id && !current.draft.submission
        && Number.isSafeInteger(current.draft.durationMs) && current.draft.durationMs > proposed.durationMs) {
        const durationMs = current.draft.durationMs;
        next.draft = { ...proposed, durationMs,
          ...(proposed.submission ? { submission: { ...proposed.submission, durationMs } } : {}) };
      }
      if (!Number.isSafeInteger(next.revision) || (next.draft !== null
        && (!next.draft || typeof next.draft !== 'object' || Array.isArray(next.draft)
          || (kind === 'full' ? next.draft.ownerId !== username
            : next.draft.owner?.username !== username || next.draft.owner.generation !== generation)))) return unavailable;
      let nativeSaved = false;
      try {
        if (kind === 'full' && options.clockOnly !== true && options.durableReadingDraft !== false
          && typeof android?.writeReadingDraft === 'function') {
          const nativeDraft = next.draft === null
            ? { ownerId: username, _aisyReadingDraftDeleted: true, _aisyReadingDraftRevision: next.revision }
            : { ...next.draft, _aisyReadingDraftRevision: next.revision };
          nativeSaved = android.writeReadingDraft(username, generation, nativeDraft);
          if (!nativeSaved) return unavailable;
        }
        global.localStorage.setItem(readingDraftKey(username, generation, kind), JSON.stringify({ version: 1, ...next }));
      } catch (_) { if (!nativeSaved) return unavailable; }
      return matchesWorkflowOwner(authority) ? { ok: true, ...next } : changedOwner;
    }
    // The native shell has one editor. Complete its synchronous durable write before yielding the input callback.
    if (android) return commit();
    return incarnation.withOwnerLock(username, commit).then((result) => result || unavailable, () => unavailable);
  }

  function clearReadingDrafts(username, generation) {
    if (!validOwner(username) || !Number.isSafeInteger(generation) || generation < 0) return false;
    let cleared = true;
    for (const kind of Object.keys(READING_DRAFT_FIELDS)) {
      try { global.localStorage.removeItem(readingDraftKey(username, generation, kind)); }
      catch (_) { cleared = false; }
    }
    return cleared;
  }

  function loadLocal(username, ownerGeneration, options = {}) {
    if (sync?.isOwnerDeleted?.(username)) return normalize({});
    const expected = expectedOwnerGeneration(username, ownerGeneration);
    const authority = sync?.ownerAuthSnapshot?.(username);
    if (authority && (authority.deleted || authority.ownerGeneration !== expected)) return normalize({});
    const recover = (state) => {
      const restored = recoverJournal(state,username,expected);
      delete restored.listeningReviewHistory;
      if (options.restoreListeningReviewHistory !== false) {
        try {
          const history = newestListeningReviews(readListeningReviewRecords(username, expected))
            .slice(0, LISTENING_REVIEW_LIMIT).map(({ snapshot }) => snapshot);
          if (history.length) restored.listeningReviewHistory = history;
        } catch (_) {}
      }
      for (const [kind, field] of Object.entries(READING_DRAFT_FIELDS)) {
        const saved = versionedReadingDraft(username, expected, kind, options.restoreAndroidReadingDraft === true);
        if (!saved) continue;
        const mirror = restored[field], draft = saved.draft;
        const legacyClock = saved.revision === 0 && draft && mirror && mirror.id === draft.id && mirror.currentKind === draft.currentKind
          && mirror.currentPosition === draft.currentPosition && !mirror.submission && !draft.submission
          && Number.isSafeInteger(mirror.durationMs) && mirror.durationMs > draft.durationMs
          && JSON.stringify(mirror.answers) === JSON.stringify(draft.answers);
        restored[field] = legacyClock ? { ...draft, durationMs: mirror.durationMs } : draft;
      }
      return applyListeningWorkflow(restored, username, expected);
    };
    try {
      const key = dataKey(username, expected);
      const raw = global.localStorage.getItem(key)
        ?? (expected === 0 ? global.localStorage.getItem(legacyDataKey(username)) : null);
      const parsed = JSON.parse(raw);
      const current = sync?.ownerAuthSnapshot?.(username);
      if (current && (current.deleted || current.ownerGeneration !== expected)) return normalize({});
      if (parsed && parsed.version === SNAPSHOT_VERSION && Number.isSafeInteger(parsed.ownerGeneration)) {
        if (parsed.ownerGeneration === expected) return recover(normalize(parsed.state));
        try { global.localStorage.removeItem(key); } catch (_) {}
        return normalize({});
      }
      return recover(expected === 0 ? normalize(parsed) : normalize({}));
    }
    catch (_) { return recover(normalize({})); }
  }

  function saveLocal(username, state, ownerGeneration, options = {}) {
    if (!username || sync?.isOwnerDeleted?.(username)) return false;
    const expected = expectedOwnerGeneration(username, ownerGeneration);
    const authority = sync?.ownerAuthSnapshot?.(username);
    if (authority && (authority.deleted || authority.ownerGeneration !== expected)) return false;
    let appendedWordRecord=null,appendedReadingCard=null,archiveStored=true;
    const binding={owner:username,ownerGeneration:expected};
    try {
      const latest=loadLocal(username,expected,{restoreListeningReviewHistory:false});
      if(state&&typeof state==='object'){
        try {
          const reviews = persistListeningReviews(state.listeningReviewHistory, username, expected);
          if (reviews.length) state.listeningReviewHistory = reviews;
          else delete state.listeningReviewHistory;
        } catch (_) { archiveStored = false; }
        applyListeningWorkflow(state, username, expected);
        // General autosaves have no right to replace either current Reading draft.
        for (const [kind, field] of Object.entries(READING_DRAFT_FIELDS)) {
          if (Object.hasOwn(latest, field) && (options.readingWorkflowWrite !== true
            || kind === 'short' || versionedReadingDraft(username, expected, kind))) state[field] = latest[field];
        }
        if(latest.readingFullProgress?.version===1
          &&latest.readingFullProgress.completedSections>(state.readingFullProgress?.completedSections??-1)){
          state.readingFullProgress=latest.readingFullProgress;
        }
      }
      if (mergeWordSnapshot && state && typeof state === 'object') {
        let mergeOptions=options;
        if(wordJournal){
          wordJournal.initialize(binding,latest.wordProgressOutbox);
          if(options.wordProgressWrite)appendedWordRecord=wordJournal.append(binding,options.wordProgressWrite);
          if(options.wordProgressAcknowledgement)wordJournal.acknowledge(binding,options.wordProgressAcknowledgement);
          latest.wordProgressOutbox=wordJournal.read(binding);mergeOptions={wordWorkflowWrite:options.wordWorkflowWrite===true};
        }
        const merged = mergeWordSnapshot(state, latest,binding, mergeOptions);
        if (!merged) return false;
        Object.assign(state, merged);
      }
      const snapshotState = state && typeof state === 'object' ? { ...state } : state;
      if (snapshotState && typeof snapshotState === 'object') delete snapshotState.listeningReviewHistory;
      // Freeze the pre-hydration progress for the legacy UUID, including when it
      // has no completion. A later server projection may describe another UUID.
      const listening = snapshotState?.listeningRunner?.phase === 'question'
        ? readListeningWorkflow({ username, generation: expected }) : null;
      const legacyId = listeningAttemptId(listening?.runner);
      const preserveLegacy = listening?.legacySnapshot && legacyId === listeningAttemptId(snapshotState?.listeningRunner);
      const encoded = JSON.stringify({
        version: SNAPSHOT_VERSION,
        ownerGeneration: expected,
        state: snapshotState,
        ...(preserveLegacy ? { legacyListeningCredit: { id: legacyId, progress: listening.legacySnapshot } } : {}),
      });
      const key = dataKey(username, expected);
      if(wordJournal&&options.readingWordEdit)appendedReadingCard=wordJournal.appendReadingCard(binding,options.readingWordEdit);
      if(options.readingWorkflowWrite===true&&options.durableReadingDraft!==false&&Object.hasOwn(state,'readingPilotDraft')
        &&!versionedReadingDraft(username,expected,'full')
        &&typeof global.EasyBoostAndroidRuntime?.writeReadingDraft==='function'
        &&!global.EasyBoostAndroidRuntime.writeReadingDraft(username,expected,state.readingPilotDraft))return false;
      global.localStorage.setItem(key, encoded);
      const current = sync?.ownerAuthSnapshot?.(username);
      if (!current || (!current.deleted && current.ownerGeneration === expected)) return archiveStored;
      clearWordProgressJournal(username,expected);
      clearListeningReviewHistory(username,expected);
      try { if (global.localStorage.getItem(key) === encoded) global.localStorage.removeItem(key); } catch (_) {}
      return false;
    } catch (_) {
      const current = sync?.ownerAuthSnapshot?.(username);
      if (current && (current.deleted || current.ownerGeneration !== expected)) clearListeningReviewHistory(username,expected);
      if(appendedWordRecord)try{wordJournal.rollbackAppend(binding,appendedWordRecord)}catch(__){}
      if(appendedReadingCard)try{wordJournal.acknowledgeReadingCards(binding,[appendedReadingCard])}catch(__){}
      return false;
    }
  }

  // Modules still waiting in the sync queue are newer than anything the server returned.
  function applyModules(state, modules) {
    const target = normalize(state);
    Object.keys(modules || {}).forEach((key) => {
      if (modules[key] === undefined) return;
      target[key] = key === 'prog' && modules.prog && typeof modules.prog === 'object' && !Array.isArray(modules.prog)
        ? { ...target.prog, ...modules.prog } : modules[key];
    });
    return target;
  }

  // Server answer first, the local snapshot when the network is gone, defaults only for a new device.
  function restore(username, serverState, pendingModules, ownerGeneration) {
    if (sync?.isOwnerDeleted?.(username)) return normalize({});
    const base = serverState ? normalize(serverState) : loadLocal(username, ownerGeneration);
    const localOnly=['grammarRunner','grammarLastResult','readingTrainingDraft','listeningRunner','listeningReviewHistory','listeningWorkflow','listeningCompletionOutbox','vocabularyRunner','wordProgressOutbox','writingComparisons'];
    const pending={...pendingModules};
    localOnly.forEach((key)=>{if(serverState)delete base[key];delete pending[key]});
    if (global.EasyBoostAndroidRuntime) {
      const local = serverState ? loadLocal(username, ownerGeneration) : base;
      for (const key of ['drafts', 'writingRevisions']) {
        delete pending[key];
        if (Object.hasOwn(local, key)) base[key] = local[key];
        else delete base[key];
      }
    }
    return applyListeningWorkflow(applyModules(base, pending), username, expectedOwnerGeneration(username, ownerGeneration));
  }

  global.EasyBoostStore = Object.freeze({
    normalize,
    readCurrentOwner,
    writeCurrentOwner,
    clearCurrentOwner,
    loadLocal,
    saveLocal,
    readReadingDraft,
    writeReadingDraft,
    clearReadingDrafts,
    readListeningWorkflow,
    checkpointListeningClock,
    withListeningWorkflow,
    commitListeningWorkflow,
    ackListeningEvidence,
    refreshListeningWorkflowProjection,
    clearListeningWorkflow,
    saveListeningReview,
    clearListeningReviewHistory,
    configureWordProgressSnapshots,
    clearWordProgressJournal,
    readingWordEdits,
    appendReadingWordEdit,
    readingWordProjection,
    saveReadingWordProjection,
    applyModules,
    restore,
    sync,
  });
})(window);
