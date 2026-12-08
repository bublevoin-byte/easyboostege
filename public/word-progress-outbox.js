import { localVocabularyProgress, migrateVocabularyProgress, normalizeVocabularyWord } from './vocabulary-domain.js';
import { isWordProgressDominated } from '../shared/word-progress-order.js';

const MAX_WORDS = 5000;
const MAX_REWARD_CHECKS = 5000;
function binding(value) {
  return value && typeof value.owner === 'string' && value.owner.length > 0 && value.owner.length <= 128
    && Number.isSafeInteger(value.ownerGeneration) && value.ownerGeneration >= 0
    ? { owner: value.owner, ownerGeneration: value.ownerGeneration } : null;
}

function entryValue(value) {
  if (!value || typeof value.storageKey !== 'string' || !value.storageKey || value.storageKey.length > 120
    || !value.record || value.record.masteryVersion !== 1) return null;
  const word = normalizeVocabularyWord(value.storageKey);
  if (!word || normalizeVocabularyWord(value.record.word) !== word) return null;
  return { storageKey: value.storageKey, record: migrateVocabularyProgress(value.record) };
}

export function readWordProgressOutbox(value, authority) {
  const owner = binding(authority);
  if (!owner || !value || ![1,2].includes(value.version) || value.owner !== owner.owner
    || value.ownerGeneration !== owner.ownerGeneration || !Array.isArray(value.entries)
    || value.entries.length > MAX_WORDS) return [];
  const entries = new Map();
  for (const candidate of value.entries) {
    const entry = entryValue(candidate);
    if (entry) entries.set(entry.record.word, entry);
  }
  return [...entries.values()];
}

function rewardCheckKey(row) {
  return JSON.stringify([row.word,row.dimension,row.sessionId]);
}
function rewardCheckValue(value) {
  if (!value || !['spelling','context'].includes(value.dimension)
    || typeof value.sessionId !== 'string' || !value.sessionId || value.sessionId.length > 120
    || !Number.isSafeInteger(value.at) || value.at < 0 || value.at > 8_640_000_000_000) return null;
  const word=normalizeVocabularyWord(value.word);
  if (!word || word.length > 120 || (value.contextId != null
    && (typeof value.contextId !== 'string' || !value.contextId || value.contextId.length > 120))
    || (value.dimension === 'context' && !value.contextId)) return null;
  return {word,dimension:value.dimension,sessionId:value.sessionId,at:value.at,
    ...(value.contextId?{contextId:value.contextId}:{})};
}
export function readWordRewardChecks(value, authority) {
  const owner=binding(authority);
  if (!owner || !value || ![1,2].includes(value.version) || value.owner !== owner.owner
    || value.ownerGeneration !== owner.ownerGeneration || (value.version===2
    && (!Array.isArray(value.rewardChecks) || value.rewardChecks.length>MAX_REWARD_CHECKS))) return [];
  const checks=new Map();
  for(const candidate of value.version===2?value.rewardChecks:[]){
    const row=rewardCheckValue(candidate);if(row)checks.set(rewardCheckKey(row),row);
  }
  return [...checks.values()];
}
function pack(entries, authority, rewardChecks=[]) {
  const owner = binding(authority);
  if(!owner || entries.length>MAX_WORDS || rewardChecks.length>MAX_REWARD_CHECKS)return null;
  return rewardChecks.length?{version:2,...owner,entries,rewardChecks}:{version:1,...owner,entries};
}

export function mergeWordProgressOutboxes(authority, ...values) {
  const entries = new Map(),checks=new Map();
  for (const value of values) {
    for (const entry of readWordProgressOutbox(value, authority)) {
      const existing = entries.get(entry.record.word);
      if (!existing || !isWordProgressDominated(entry.record, existing.record)) entries.set(entry.record.word, entry);
    }
    for(const row of readWordRewardChecks(value,authority))checks.set(rewardCheckKey(row),row);
  }
  return pack([...entries.values()], authority, [...checks.values()]);
}

function newRewardChecks(previous,current){
  if(!previous)return [];
  const old=migrateVocabularyProgress({...previous,word:current.word}),rows=[];
  for(const dimension of ['spelling','context']){
    const seen=new Set((old.dimensions[dimension].checks||[]).map(check=>check.sessionId));
    for(const check of current.dimensions[dimension].checks||[])if(!seen.has(check.sessionId)){
      const row=rewardCheckValue({word:current.word,dimension,...check});if(row)rows.push(row);
    }
  }
  return rows;
}
function rewardChecksInRecord(record){
  const rows=[];
  for(const dimension of ['spelling','context'])for(const check of record.dimensions[dimension].checks||[]){
    const row=rewardCheckValue({word:record.word,dimension,...check});if(row)rows.push(row);
  }
  return rows;
}
export function enqueueWordProgress(value, authority, storageKey, progress, previous=null) {
  const entry = entryValue({ storageKey, record: migrateVocabularyProgress({ ...progress, word: storageKey }) });
  if (!binding(authority) || !entry) return null;
  if(value?.version===2&&(!Array.isArray(value.rewardChecks)||value.rewardChecks.length>MAX_REWARD_CHECKS))return null;
  const entries = new Map(readWordProgressOutbox(value, authority).map((item) => [item.record.word, item]));
  const incomingChecks=newRewardChecks(previous,entry.record);
  const existing = entries.get(entry.record.word);
  if (existing && isWordProgressDominated(entry.record, existing.record)) entry.record = existing.record;
  entries.set(entry.record.word, entry);
  const checks=new Map(readWordRewardChecks(value,authority).map(row=>[rewardCheckKey(row),row]));
  if(value?.version===1)for(const old of readWordProgressOutbox(value,authority))
    for(const row of rewardChecksInRecord(old.record))checks.set(rewardCheckKey(row),row);
  for(const row of incomingChecks)checks.set(rewardCheckKey(row),row);
  return pack([...entries.values()], authority,[...checks.values()]);
}

export function acknowledgeWordProgress(value, authority, sent) {
  if (!binding(authority) || !value || value.owner !== authority.owner
    || value.ownerGeneration !== authority.ownerGeneration) return value;
  const sentByWord = new Map((Array.isArray(sent) ? sent : []).map(entryValue)
    .filter(Boolean).map((entry) => [entry.record.word, JSON.stringify(entry)]));
  return pack(readWordProgressOutbox(value, authority).filter((entry) => (
    sentByWord.get(entry.record.word) !== JSON.stringify(entry)
  )), authority,readWordRewardChecks(value,authority));
}
export function acknowledgeWordRewardChecks(value,authority,sent){
  if(!binding(authority)||!value||value.owner!==authority.owner
    ||value.ownerGeneration!==authority.ownerGeneration)return value;
  const sentByKey=new Map((Array.isArray(sent)?sent:[]).map(rewardCheckValue).filter(Boolean)
    .map(row=>[rewardCheckKey(row),JSON.stringify(row)]));
  const remaining=readWordRewardChecks(value,authority).filter(row=>sentByKey.get(rewardCheckKey(row))!==JSON.stringify(row));
  return pack(readWordProgressOutbox(value,authority),authority,remaining);
}

export function recoverWordProgress(state, value, authority) {
  const entries = readWordProgressOutbox(value, authority);
  if (!entries.length) return { state, entries };
  const srs = { ...(state?.srs || {}) };
  for (const entry of entries) {
    const storedKey = Object.keys(srs).find((key) => normalizeVocabularyWord(key) === entry.record.word);
    if (storedKey) {
      const existing = migrateVocabularyProgress(localVocabularyProgress(storedKey, srs[storedKey]));
      if (isWordProgressDominated(entry.record, existing)) entry.record = existing;
      if (storedKey !== entry.storageKey) delete srs[storedKey];
    }
    srs[entry.storageKey] = localVocabularyProgress(entry.storageKey, entry.record);
  }
  return { state: { ...state, srs, wordProgressOutbox: pack(entries, authority,readWordRewardChecks(value,authority)) }, entries };
}

// Ordinary UI snapshots cannot overwrite the authoritative pending queue with a
// stale tab's copy. Only a word enqueue or an exact server ACK may change it.
export function mergeWordProgressSnapshot(state, latest, authority, options={}) {
  if(!options.wordWorkflowWrite&&Object.hasOwn(latest||{},'vocabularyRunner'))
    state={...state,vocabularyRunner:latest.vocabularyRunner};
  if(latest?.vocabularyRunner?.moduleAttemptReported===true&&state?.vocabularyRunner?.phase==='summary'
    &&latest.vocabularyRunner.sessionId===state.vocabularyRunner.sessionId
    &&latest.vocabularyRunner.owner?.username===authority.owner&&latest.vocabularyRunner.owner?.generation===authority.ownerGeneration){
    state={...state,vocabularyRunner:{...state.vocabularyRunner,moduleAttemptReported:true,
      adaptiveReported:latest.vocabularyRunner.adaptiveReported===true||state.vocabularyRunner.adaptiveReported}};
  }
  const hasDurable=Object.hasOwn(latest||{},'wordProgressOutbox');
  if(!hasDurable&&!state?.wordProgressOutbox&&!options.wordProgressEnqueue)return state;
  let outbox=mergeWordProgressOutboxes(authority,
    hasDurable?latest.wordProgressOutbox:state.wordProgressOutbox,options.wordProgressEnqueue);
  if(!outbox)return null;
  const recovered=recoverWordProgress(state,outbox,authority).state;
  if(options.wordProgressAcknowledgement){
    const ack=options.wordProgressAcknowledgement;
    outbox=acknowledgeWordProgress(outbox,authority,ack.entries);
    outbox=acknowledgeWordRewardChecks(outbox,authority,ack.rewardChecks);
  }
  return {...recovered,wordProgressOutbox:outbox};
}
