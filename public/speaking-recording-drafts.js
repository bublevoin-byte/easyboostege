// Keep one draft per owner and task type for free practice and one for the personal route.
// The session ID is checked inside the
// IndexedDB transaction so a stale tab cannot replace clips in a newer session.
const DATABASE_NAME = 'easyboost-speaking-recording-drafts-v1';
const STORE_NAME = 'recordings';
const POSITIONS = [0, 1, 4, 5, 1];
const MAX_DURATION = [0, 90, 20, 40, 180];
const MAX_RECORDING_BYTES = 12 * 1024 * 1024;

function openDatabase(indexedDB) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME, { keyPath: 'key' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function validClip(value, task, position) {
  return Number.isInteger(position) && position >= 1 && position <= POSITIONS[task]
    && value.blob instanceof Blob && value.blob.size > 0 && value.blob.size <= MAX_RECORDING_BYTES
    && Number.isInteger(value.durationSeconds) && value.durationSeconds >= 1
    && value.durationSeconds <= MAX_DURATION[task];
}

function draftConflict() {
  return Object.assign(new Error('Speaking draft changed in another view'), { code: 'SPEAKING_DRAFT_CHANGED' });
}

export async function accessSpeakingDraft(owner, task, sessionId, change, indexedDB = globalThis.indexedDB) {
  if (!owner?.owner || !Number.isSafeInteger(owner.ownerGeneration) || !POSITIONS[task]
    || (!change?.inspect && (typeof sessionId !== 'string' || !sessionId))) throw new TypeError('Invalid speaking draft binding');
  const key = JSON.stringify([owner.owner, owner.ownerGeneration, task, ...(owner.adaptiveDraft === true ? ['adaptive'] : [])]);
  const database = await openDatabase(indexedDB);
  try {
    const transaction = database.transaction(STORE_NAME, change && !change.inspect ? 'readwrite' : 'readonly');
    const complete = new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onabort = () => reject(transaction.error || new Error('Speaking draft transaction aborted'));
    });
    try {
      const store = transaction.objectStore(STORE_NAME);
      const entry = await requestResult(store.get(key));
      const current = { sessionId: entry?.sessionId || null, revision: entry?.revision || 0 };
      const pending = Array.isArray(entry?.clips) && entry.clips.find((pair) => pair?.[1]?.ratingSubmission);
      let trainingCount = Number.isSafeInteger(entry?.trainingCount) ? entry.trainingCount : 0;
      if (change?.inspect) {
        await complete;
        return { ...current, trainingCount, pendingRating: Boolean(pending), pendingCount: pending?.[1]?.ratingSubmission?.trainingCount || 0 };
      }
      const matches = entry?.sessionId === sessionId;
      const clips = new Map(matches && Array.isArray(entry.clips)
        ? entry.clips.filter((clip) => Array.isArray(clip) && clip[1] && validClip(clip[1], task, clip[0]))
        : []);
      if (change) {
        // Migrate old clips in the same transaction so all tabs see the same clip identity.
        for (const clip of clips.values()) {
          if (!clip.clipId) clip.clipId = globalThis.crypto.randomUUID();
        }
        if (!matches && !change.begin && (entry || !change.initialize)) throw draftConflict();
        if (!matches && change.begin && change.expected
          && (current.sessionId !== change.expected.sessionId || current.revision !== change.expected.revision)) throw draftConflict();
        const previous = clips.get(change.position);
        if ((change.recording || change.delete) && (
          previous?.ratingSubmission || (previous?.confirmed && !(change.delete && change.allowDeleteConfirmed))
          || ('previousClipId' in change && (previous?.clipId || null) !== change.previousClipId)
        )) throw draftConflict();
        if (change.submitRating) {
          if (previous?.clipId !== change.clipId || (previous.ratingSubmission
            && previous.ratingSubmission.rating !== change.submitRating)) throw draftConflict();
          const previousTarget = previous.ratingSubmission?.trainingCount || 0;
          const target = Number.isSafeInteger(change.priorCount)
            ? Math.max(trainingCount, change.priorCount) + 1 : 0;
          previous.ratingSubmission = { rating: change.submitRating, token: change.token, trainingCount: previousTarget || target };
        }
        if (change.rejectedToken && previous?.ratingSubmission?.token === change.rejectedToken) {
          delete previous.ratingSubmission;
        }
        if (change.acceptedClipId && previous?.clipId === change.acceptedClipId) {
          trainingCount = Math.max(trainingCount, previous.ratingSubmission?.trainingCount || 0);
          delete previous.ratingSubmission;
          previous.confirmed = true;
        }
        if (change.initialize && Number.isInteger(change.completedPositions)) {
          for (const [position, clip] of clips) {
            if (position <= change.completedPositions) {
              trainingCount = Math.max(trainingCount, clip.ratingSubmission?.trainingCount || 0);
              delete clip.ratingSubmission;
              clip.confirmed = true;
            }
          }
        }
        if (change.delete) clips.delete(change.position);
        if (change.recording) {
          if (!validClip(change.recording, task, change.position)) throw new TypeError('Invalid speaking recording');
          const { blob, durationSeconds, clipId, micCheck, localPlayback } = change.recording;
          clips.set(change.position, {
            blob, durationSeconds, clipId: clipId || globalThis.crypto.randomUUID(),
            micCheck: ['passed', 'quiet'].includes(micCheck) ? micCheck : 'skipped',
            localPlayback: localPlayback === true,
          });
        }
        if (change.playedClipId) {
          const clip = clips.get(change.position);
          if (clip?.clipId === change.playedClipId) clip.localPlayback = true;
        }
        await requestResult(store.put({
          key, sessionId, trainingCount, clips: [...clips],
          revision: current.revision + (change.recording || change.delete || change.submitRating || change.acceptedClipId ? 1 : 0),
          binding: { username: owner.owner, ownerGeneration: owner.ownerGeneration },
        }));
      }
      await complete;
      return clips;
    } catch (error) {
      try { transaction.abort(); } catch {}
      await complete.catch(() => {});
      throw error;
    }
  } finally { database.close(); }
}
