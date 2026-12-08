import { freshPracticeState, validPracticeState, reducePractice } from './writing-practice-engine.js';

export function writingPracticeStorageKey(authority) {
  return typeof authority?.username === 'string' && authority.username.length > 0 && authority.username.length <= 64
    && Number.isSafeInteger(authority.generation) && authority.generation >= 0
    ? 'easyboost.writing-practice.v1:' + encodeURIComponent(authority.username) + ':' + authority.generation : null;
}
const failure = code => Object.assign(new Error(code), { code });

/** Confirm local writes before exposing a solution or advancing a control block. */
export function createWritingPracticeStore({ storage, authority, isCurrent,
  withLock = operation => globalThis.EasyBoostOwnerIncarnation?.withOwnerLock(authority?.username, operation),
  timeoutMs = 5000 }) {
  const key = writingPracticeStorageKey(authority);
  let state = freshPracticeState(), raw = null, saved = false, error = null, conflict = false;
  let busy = false, sequence = 0, pending = null, loaded = false;
  const current = () => Boolean(key) && isCurrent() === true;
  const snapshot = () => ({ state: structuredClone(state), saved, error, conflict });
  function read() {
    const value = storage.getItem(key);
    if (value !== null && value.length > 262144) throw failure('PRACTICE_STORAGE_INVALID');
    const parsed = value === null ? freshPracticeState() : JSON.parse(value);
    if (!validPracticeState(parsed)) throw failure('PRACTICE_STORAGE_INVALID');
    return { state: parsed, raw: value };
  }
  function load() {
    sequence++; busy = false; pending = null; conflict = false;
    if (!current()) { saved = false; error = 'PRACTICE_CONTEXT_CHANGED'; return snapshot(); }
    try {
      const result = read(); state = result.state; raw = result.raw;
      loaded = true; saved = true; error = null;
    } catch { loaded = false; saved = false; error = 'PRACTICE_STORAGE_UNAVAILABLE'; }
    return snapshot();
  }
  async function dispatch(event) {
    if (!current()) return { ...snapshot(), saved: false, error: 'PRACTICE_CONTEXT_CHANGED' };
    if (busy) return { ...snapshot(), saved: false, error: 'PRACTICE_BUSY' };
    if (pending && !saved && JSON.stringify(event) !== JSON.stringify(pending)) return snapshot();
    if (!loaded) { load(); if (!loaded) return snapshot(); }
    const operation = ++sequence, expectedRaw = raw;
    let next;
    try { next = reducePractice(state, event); }
    catch (reason) { error = reason.code || 'PRACTICE_INVALID_ACTION'; return snapshot(); }
    pending = structuredClone(event); busy = true; saved = false; error = null; conflict = false;
    let expired = false, timer, ran = false;
    const active = () => !expired && operation === sequence && current();
    try {
      const write = () => {
        if (!active()) throw failure('PRACTICE_CONTEXT_CHANGED');
        const latest = read();
        if (latest.raw !== expectedRaw) {
          state = latest.state; raw = latest.raw; pending = null; saved = true;
          conflict = true; ran = true; error = 'PRACTICE_CONFLICT'; return;
        }
        const encoded = JSON.stringify(next);
        storage.setItem(key, encoded);
        if (!active()) {
          if (storage.getItem(key) === encoded) storage.removeItem(key);
          throw failure('PRACTICE_CONTEXT_CHANGED');
        }
        if (storage.getItem(key) !== encoded) throw failure('PRACTICE_STORAGE_UNAVAILABLE');
        state = next; raw = encoded; pending = null; saved = true; ran = true;
      };
      await Promise.race([
        Promise.resolve().then(() => withLock(write)).then(() => { if (!ran) throw failure('PRACTICE_LOCK_UNAVAILABLE'); }),
        new Promise((_, reject) => { timer = setTimeout(() => { expired = true; reject(failure('PRACTICE_SAVE_TIMEOUT')); }, timeoutMs); }),
      ]);
    } catch (reason) {
      if (operation === sequence) { saved = false; error = reason.code || 'PRACTICE_STORAGE_UNAVAILABLE'; }
    } finally { clearTimeout(timer); if (operation === sequence) busy = false; }
    return snapshot();
  }
  function retry() { return pending ? dispatch(pending) : Promise.resolve(load()); }
  load();
  return { key, snapshot, load, reload: load, dispatch, retry };
}
