import { SELF_CHECK_VERSION, SELF_CHECK_STEPS, SELF_CHECK_CHOICES, PRACTICE_ITEMS } from './writing-selfcheck-content.js';

const PREFIX = 'easyboost.writing-selfcheck.v1:';
const MAX_TASKS = 12;
const stepIds = new Set(SELF_CHECK_STEPS.map((step) => step.id));
const markIds = new Set(SELF_CHECK_CHOICES.map((choice) => choice.id));
const practiceOptions = new Map(PRACTICE_ITEMS.map((item) => [item.id, new Set(item.options.map((option) => option.id))]));
const fresh = () => ({ step: 0, open: false, marks: {}, choices: {} });
const blank = () => ({ version: SELF_CHECK_VERSION, items: [] });
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const only = (value, keys) => object(value) && Object.keys(value).every((key) => keys.includes(key));
const validMarks = (value) => object(value) && Object.entries(value).every(([key, mark]) => stepIds.has(key) && markIds.has(mark));
const validChoices = (value) => object(value) && Object.entries(value).every(([key, choice]) => practiceOptions.get(key)?.has(choice));
const validState = (value) => only(value, ['step', 'open', 'marks', 'choices'])
  && Number.isInteger(value.step) && value.step >= 0 && value.step <= SELF_CHECK_STEPS.length
  && typeof value.open === 'boolean' && validMarks(value.marks) && validChoices(value.choices);
function validRecord(value) {
  return only(value, ['taskId', 'fingerprint', 'state']) && typeof value.taskId === 'string'
    && value.taskId.length > 0 && value.taskId.length <= 300
    && typeof value.fingerprint === 'string' && /^[a-f0-9]{64}$/u.test(value.fingerprint) && validState(value.state);
}
export function validSelfCheckStorage(value) {
  return only(value, ['version', 'items']) && value.version === SELF_CHECK_VERSION
    && Array.isArray(value.items) && value.items.length <= MAX_TASKS && value.items.every(validRecord)
    && new Set(value.items.map((item) => item.taskId)).size === value.items.length;
}
export function selfCheckStorageKey(authority) {
  return typeof authority?.username === 'string' && authority.username.length > 0 && authority.username.length <= 64
    && Number.isSafeInteger(authority.generation) && authority.generation >= 0
    ? PREFIX + encodeURIComponent(authority.username) + ':' + authority.generation : null;
}
function contextValue(getContext) {
  const context = getContext();
  if (!context || typeof context.draft !== 'string' || context.draft.length > 100000
    || typeof context.task?.id !== 'string' || !context.task.id || context.task.id.length > 300) return null;
  const { id, from, stim, ask } = context.task;
  if (![from, stim, ask].every((value) => typeof value === 'string')) return null;
  return { taskId: id, text: JSON.stringify([SELF_CHECK_VERSION, id, from, stim, ask, context.draft]) };
}
export async function selfCheckFingerprint(text) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
function merge(state, patch) {
  return { ...state, ...patch, marks: { ...state.marks, ...patch.marks }, choices: { ...state.choices, ...patch.choices } };
}
function validPatch(patch) {
  return only(patch, ['step', 'open', 'marks', 'choices'])
    && (patch.step === undefined || Number.isInteger(patch.step) && patch.step >= 0 && patch.step <= SELF_CHECK_STEPS.length)
    && (patch.open === undefined || typeof patch.open === 'boolean')
    && (patch.marks === undefined || validMarks(patch.marks))
    && (patch.choices === undefined || validChoices(patch.choices));
}
function learningPatch(patch) {
  const result = {};
  if (patch.step !== undefined) result.step = patch.step;
  if (patch.open !== undefined) result.open = patch.open;
  if (Object.keys(patch.choices || {}).length) result.choices = patch.choices;
  return result;
}

/** Local learning notes only. Never reads/writes the letter, a score, or mastery. */
export function createSelfCheckStore({ storage, authority, isCurrent, getContext,
  withLock = (operation) => globalThis.EasyBoostOwnerIncarnation?.withOwnerLock(authority?.username, operation),
  fingerprint = selfCheckFingerprint, saveTimeoutMs = 5000 }) {
  const key = selfCheckStorageKey(authority);
  let state = fresh(), saved = false, changed = false, currentText = null, currentFingerprint = null, currentTaskId = null;
  let sequence = 0, pending = {};
  const active = () => Boolean(key) && isCurrent() === true;
  const snapshot = () => ({ state: structuredClone(state), saved, changed });
  const current = (capture, number) => active() && sequence === number && contextValue(getContext)?.text === capture.text;
  function readStorage() {
    const encoded = storage.getItem(key);
    if (encoded === null) return blank();
    const parsed = JSON.parse(encoded);
    if (!validSelfCheckStorage(parsed)) throw new Error('INVALID_SELFCHECK');
    return parsed;
  }
  function adopt(record, capture, hash) {
    const sameLocal = currentText === capture.text;
    changed = Boolean((record && record.fingerprint !== hash) || (currentText !== null && !sameLocal));
    if (!sameLocal) {
      pending = currentTaskId === capture.taskId ? learningPatch(pending) : {};
      const previous = record?.state || (currentTaskId === capture.taskId ? state : fresh());
      state = merge(record?.fingerprint === hash ? structuredClone(record.state)
        : { ...structuredClone(previous), marks: {} }, pending);
    } else if (record) {
      state = merge(record.fingerprint === hash ? record.state : { ...record.state, marks: {} }, pending);
    }
    currentText = capture.text; currentFingerprint = hash; currentTaskId = capture.taskId;
  }
  async function refresh() {
    if (!active()) return null;
    const capture = contextValue(getContext), number = ++sequence;
    if (!capture) { saved = false; return snapshot(); }
    try {
      const hash = await fingerprint(capture.text);
      if (!current(capture, number)) return null;
      const data = readStorage();
      adopt(data.items.find((item) => item.taskId === capture.taskId), capture, hash);
      saved = Object.keys(pending).length === 0;
    } catch {
      if (!current(capture, number)) return null;
      if (currentText !== capture.text) {
        changed = currentText !== null; state = { ...(currentTaskId === capture.taskId ? state : fresh()), marks: {} };
        pending = currentTaskId === capture.taskId ? learningPatch(pending) : {}; currentFingerprint = null;
      }
      currentText = capture.text; currentTaskId = capture.taskId; saved = false;
    }
    return snapshot();
  }
  async function update(patch) {
    if (!active() || !validPatch(patch)) return null;
    const capture = contextValue(getContext), number = ++sequence;
    if (!capture) return null;
    // Drop revision-specific judgments before any asynchronous hashing or lock wait.
    if (currentText !== capture.text) {
      state = { ...(currentTaskId === capture.taskId ? state : fresh()), marks: {} };
      pending = currentTaskId === capture.taskId ? learningPatch(pending) : {}; changed = currentText !== null;
      currentFingerprint = null; currentText = capture.text; currentTaskId = capture.taskId;
    }
    pending = merge(pending, structuredClone(patch));
    state = merge(state, patch); saved = false;
    let expired = false, timer;
    try {
      const hash = currentFingerprint || await fingerprint(capture.text);
      if (!current(capture, number)) return null;
      currentFingerprint = hash;
      const write = () => {
        if (expired || !current(capture, number)) throw new Error('STALE_SELFCHECK');
        const data = readStorage();
        const previous = data.items.find((item) => item.taskId === capture.taskId);
        const base = previous?.fingerprint === hash ? previous.state
          : { ...(previous?.state || fresh()), marks: {} };
        const next = merge(base, pending);
        if (!validState(next)) throw new Error('INVALID_SELFCHECK_STATE');
        const record = { taskId: capture.taskId, fingerprint: hash, state: next };
        const items = [...data.items.filter((item) => item.taskId !== capture.taskId), record].slice(-MAX_TASKS);
        const encoded = JSON.stringify({ version: SELF_CHECK_VERSION, items });
        storage.setItem(key, encoded);
        if (!current(capture, number)) {
          if (storage.getItem(key) === encoded) storage.removeItem(key);
          throw new Error('STALE_SELFCHECK');
        }
        if (storage.getItem(key) !== encoded) throw new Error('SELFCHECK_WRITE_FAILED');
        state = structuredClone(next); pending = {}; saved = true;
      };
      await Promise.race([
        Promise.resolve().then(() => withLock(write)).then(() => {
          if (!saved) throw new Error('SELFCHECK_LOCK_UNAVAILABLE');
        }),
        new Promise((_, reject) => { timer = setTimeout(() => { expired = true; reject(new Error('SELFCHECK_SAVE_TIMEOUT')); }, saveTimeoutMs); }),
      ]);
    } catch {
      if (!current(capture, number)) return null;
      saved = false;
    } finally { clearTimeout(timer); }
    return current(capture, number) ? snapshot() : null;
  }
  return { key, snapshot, refresh, update };
}
