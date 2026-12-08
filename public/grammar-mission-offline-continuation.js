import { grammarMissionOutboxKey } from './grammar-mission-outbox.js';
import { restoreGrammarMissionSnapshot } from './grammar-mission-runner.js';
import { createGrammarMissionRegistry } from './grammar-mission-content.js';

// Only a previously adopted owner incarnation and its exact durable attempt can enter
// the restricted offline screen. This does not establish a session or subscription.
export function offlineGrammarMissionContinuation(storage, owner, authority) {
  if (!storage || !owner?.username || !Number.isSafeInteger(owner.generation)
    || owner.generation < 0 || authority?.deleted
    || authority?.ownerGeneration !== owner.generation) return null;
  let record;
  try { record = JSON.parse(storage.getItem(grammarMissionOutboxKey(owner.username, owner.generation))); }
  catch (_) { return null; }
  if (!record || record.version !== 1 || record.owner !== owner.username
    || record.ownerGeneration !== owner.generation || !Number.isSafeInteger(record.revision)
    || record.revision < 1 || !Array.isArray(record.pending) || !Array.isArray(record.quarantine)) return null;
  const pending = record.active ? null : record.pending.at(-1);
  const draft = record.active?.draft || pending?.sourceDraft;
  if (!draft?.missionId || !draft.catalogSnapshot || !draft.manifest
    || (draft.manifest.missionId || draft.manifest.localMissionId) !== draft.missionId
    || draft.manifest.offlineTraining === true
    || !/^[A-Za-z0-9_-]{43,512}$/u.test(draft.manifest.serverToken || '')) return null;
  if (pending && (pending.envelope?.missionId !== draft.missionId
    || pending.envelope.completionId !== draft.completionId
    || pending.envelope.manifestDigest !== draft.manifest.manifestDigest
    || pending.envelope.serverToken !== draft.manifest.serverToken
    || pending.envelope.terminalReason !== draft.terminalReason
    || JSON.stringify(pending.envelope.answers) !== JSON.stringify(draft.answers))) return null;
  const restored = restoreGrammarMissionSnapshot({ ok: true, revision: record.revision,
    active: record.active || { draft, assisted: false, fences: [] } }, draft.missionId);
  if (!restored.ok || (!record.active && draft.phase !== 'result')) return null;
  const pinned = draft.catalogSnapshot;
  if (pinned.version !== draft.manifest.catalogVersion || !Array.isArray(pinned.items)) return null;
  try {
    const catalog = createGrammarMissionRegistry(pinned);
    if (!draft.manifest.roleAssignments.every((row) => catalog.resolveItem(row.itemRef))) return null;
  } catch (_) { return null; }
  return Object.freeze({ username: owner.username, generation: owner.generation, missionId: draft.missionId });
}
