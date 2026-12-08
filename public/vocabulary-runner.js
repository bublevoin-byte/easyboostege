import { normalizeVocabularyWord, VOCABULARY_MODES } from './vocabulary-domain.js';
import { isAdaptiveBlockKey } from './adaptive-activity-contract.js';

// Local workflow continuity only. These fields are never server mastery/evidence.
const VERSION = 2;
const MAX_TASKS = 500;
const MODES = new Set([...VOCABULARY_MODES, 'introduction', 'bridge']);
const PHASES = new Set(['task', 'answer', 'review', 'summary']);
const RATINGS = new Set(['', 'knew', 'almost', 'not_known']);
const FLAGS = ['committed', 'reviewed', 'summarySaved', 'moduleAttemptReported', 'adaptiveReported'];
const ADAPTIVE_ACTIVITIES = {
  receptive_meaning: 'lexical_choice', english_production: 'productive',
  contextual_production: 'context', listening: 'listening',
};

function record(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function text(value, limit, { empty = true, canonical = false } = {}) {
  if (typeof value !== 'string' || value.length > limit) return null;
  const normalized = canonical ? value.normalize('NFKC').trim().replace(/\s+/gu, ' ') : value;
  return (!empty && !normalized) || normalized.length > limit ? null : normalized;
}

function ownerBinding(value) {
  if (!record(value)) return null;
  const username = text(value.username, 160, { empty: false, canonical: true });
  return username && Number.isSafeInteger(value.generation) && value.generation >= 0
    ? { username, generation: value.generation } : null;
}

function sameOwner(left, right) {
  return left && right && left.username === right.username && left.generation === right.generation;
}

function canonicalWord(value) {
  const word = text(value, 160, { empty: false });
  if (word == null) return null;
  const normalized = normalizeVocabularyWord(word);
  return normalized && normalized.length <= 120 ? normalized : null;
}

function catalogIdentity(catalog) {
  if (!Array.isArray(catalog) || !catalog.length || catalog.length > 5000) return null;
  const byWord = new Map();
  for (const item of catalog) {
    if (!record(item)) return null;
    const word = canonicalWord(item.w ?? item.word);
    const meaning = text(item.tr ?? '', 2000, { canonical: true });
    const example = text(item.ex ?? '', 4000, { canonical: true });
    if (!word || meaning == null || example == null) return null;
    const content = JSON.stringify([word, meaning, example]);
    if (byWord.has(word) && byWord.get(word) !== content) return null;
    byWord.set(word, content);
  }
  const content = JSON.stringify([...byWord].sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0));
  let first = 2166136261;
  let second = 2246822507;
  for (let index = 0; index < content.length; index += 1) {
    first = Math.imul(first ^ content.charCodeAt(index), 16777619);
    second = Math.imul(second ^ content.charCodeAt(index), 3266489909);
  }
  const hex = (value) => (value >>> 0).toString(16).padStart(8, '0');
  return { words: new Set(byWord.keys()), fingerprint: `vocabulary-catalog-v1:${byWord.size}:${hex(first)}${hex(second)}` };
}

function frozenCatalog(catalog) {
  if (!Array.isArray(catalog) || !catalog.length || catalog.length > 5000) return null;
  try { return catalog.map((item) => {
    if (!record(item)) throw new Error('Invalid card');
    const card = {};
    if(item.w==null&&item.word!=null){card.w=text(item.word,160,{empty:false});if(card.w==null)throw new Error('Invalid word')}
    for (const [key, limit] of [['w',160],['tr',2000],['ex',4000],['p',40],['ipa',120],
      ['id',200],['provenance',40],['level',80],['source',300]]) {
      if (item[key] == null) continue;
      const value=text(item[key],limit);if(value==null)throw new Error('Invalid card text');card[key]=value;
    }
    if (typeof item.t === 'string' || Number.isFinite(item.t)) card.t=item.t;
    const answers=(value)=>{if(!Array.isArray(value)||value.length>50)throw new Error('Invalid answers');
      return value.map((entry)=>{const result=text(entry,240,{empty:false});if(result==null)throw new Error('Invalid answer');return result})};
    if(item.acceptedAnswers!=null)card.acceptedAnswers=answers(item.acceptedAnswers);
    if(item.learningContext!=null){if(!record(item.learningContext))throw new Error('Invalid context');
      card.learningContext={};
      for(const key of ['id','prompt','answer','collocation','explanation','meaningExplanation','cue','translation']){
        if(item.learningContext[key]==null)continue;const value=text(item.learningContext[key],4000);
        if(value==null)throw new Error('Invalid context text');card.learningContext[key]=value;
      }
      for(const key of ['accepted','productionAccepted'])if(item.learningContext[key]!=null)
        card.learningContext[key]=answers(item.learningContext[key]);
    }
    return card;
  }); } catch { return null; }
}

function taskValue(value, words) {
  if (!record(value) || !MODES.has(value.mode)) return null;
  const word = canonicalWord(value.word);
  const id = text(value.id, 200, { empty: false });
  if (!word || !words.has(word) || !id || typeof value.introduced !== 'boolean'
    || typeof value.reviewed !== 'boolean' || value.introduced !== (value.mode === 'introduction')) return null;
  if (value.bridge != null && typeof value.bridge !== 'boolean') return null;
  if (value.relearn != null && typeof value.relearn !== 'boolean') return null;
  if (value.contextFallback != null && !['unreviewed', 'restored'].includes(value.contextFallback)) return null;
  if (value.contextFallback != null && value.mode !== 'english_production') return null;
  if ((value.bridge === true) !== (value.mode === 'bridge')) return null;
  if (['introduction', 'bridge'].includes(value.mode) && (value.reviewed || value.relearn)) return null;
  return { id, word, mode: value.mode, introduced: value.introduced, reviewed: value.reviewed,
    ...(value.bridge != null ? { bridge: value.bridge } : {}),
    ...(value.relearn != null ? { relearn: value.relearn } : {}),
    ...(value.contextFallback ? { contextFallback: value.contextFallback } : {}) };
}

function validOutcome(mode, outcome, independentSuccess) {
  if (typeof independentSuccess !== 'boolean') return false;
  if (mode === 'russian_reveal') return ['knew', 'almost', 'not_known'].includes(outcome) && !independentSuccess;
  if (!VOCABULARY_MODES.includes(mode) || !['correct', 'almost', 'incorrect', 'not_known'].includes(outcome)) return false;
  if (outcome !== 'correct') return independentSuccess === false;
  if (mode === 'receptive_meaning') return independentSuccess === false;
  return independentSuccess === true || independentSuccess === false;
}

function resultValue(value, mode) {
  if (!record(value) || !validOutcome(mode, value.outcome, value.independentSuccess)) return null;
  const normalizedAnswer = text(value.normalizedAnswer, 2000);
  if (normalizedAnswer == null || (value.requiresSelfRating != null && value.requiresSelfRating !== false)
    || (value.alternative != null && (value.alternative !== true || value.outcome !== 'correct'
      || value.independentSuccess))) return null;
  return { outcome: value.outcome, normalizedAnswer, independentSuccess: value.independentSuccess,
    ...(value.alternative ? { alternative: true } : {}),
    ...(value.requiresSelfRating != null ? { requiresSelfRating: false } : {}) };
}

function eventValue(value, task) {
  if (!record(value) || canonicalWord(value.word) !== task.word || value.mode !== task.mode
    || value.introduced !== task.introduced || value.reviewed !== task.reviewed) return null;
  if (task.mode === 'introduction') {
    if (value.outcome != null || value.independentSuccess === true) return null;
    return { word: task.word, mode: task.mode, introduced: true, reviewed: false };
  }
  if (!validOutcome(task.mode, value.outcome, value.independentSuccess)) return null;
  return { word: task.word, mode: task.mode, outcome: value.outcome,
    ...(value.assisted===true?{assisted:true}:{}),
    independentSuccess: value.independentSuccess, introduced: false, reviewed: task.reviewed };
}

function normalizeSnapshot(source, binding, identity) {
  if (!record(source) || ![1,VERSION].includes(source.schemaVersion)
    || !sameOwner(ownerBinding(source.owner), binding) || source.catalogFingerprint !== identity.fingerprint) return null;
  const sessionId = text(source.sessionId, 120, { empty: false });
  if (!sessionId || !/^[a-z0-9:_-]+$/iu.test(sessionId)
    || !Number.isSafeInteger(source.startedAt) || source.startedAt < 1
    || !Array.isArray(source.queue) || !source.queue.length || source.queue.length > MAX_TASKS
    || !Number.isSafeInteger(source.index) || source.index < 0 || source.index > source.queue.length
    || !PHASES.has(source.phase) || FLAGS.some((flag) => typeof source[flag] !== 'boolean')) return null;
  const queue = source.queue.map((item) => taskValue(item, identity.words));
  if (queue.some((item) => !item)) return null;
  const summary = source.phase === 'summary';
  if (summary !== (source.index === queue.length)) return null;
  if (!summary && (source.summarySaved || source.moduleAttemptReported || source.adaptiveReported)) return null;
  const current = queue[source.index];
  const inputAnswer = text(source.inputAnswer, 2000);
  const selectedChoice = text(source.selectedChoice, 240);
  if (inputAnswer == null || selectedChoice == null || !RATINGS.has(source.selectedRating)) return null;
  let pendingResult = null;
  if (source.pendingResult != null) {
    pendingResult = resultValue(source.pendingResult, current?.mode);
    if (!pendingResult) return null;
  }
  if (source.committed !== Boolean(pendingResult)) return null;
  if (summary || source.phase === 'task') {
    if (source.committed || source.reviewed || pendingResult) return null;
  } else if (source.phase === 'review') {
    if (!source.committed || !current || !VOCABULARY_MODES.includes(current.mode)) return null;
  } else if (current?.mode === 'receptive_meaning') {
    if (!source.committed || source.reviewed) return null;
  } else if (current?.mode === 'russian_reveal') {
    if (source.committed || !source.reviewed) return null;
  } else return null;
  if (selectedChoice && current?.mode !== 'receptive_meaning') return null;
  if (source.selectedRating && (current?.mode !== 'russian_reveal' || source.phase === 'task')) return null;
  if (summary && (inputAnswer || selectedChoice || source.selectedRating)) return null;

  const completedTasks = queue.slice(0, source.index).filter((item) => !item.bridge);
  if (source.committed) completedTasks.push(current);
  if (!Array.isArray(source.events) || source.events.length !== completedTasks.length || source.events.length > MAX_TASKS) return null;
  const events = source.events.map((event, index) => eventValue(event, completedTasks[index]));
  if (events.some((event) => !event)) return null;
  if (pendingResult && (events.at(-1)?.outcome !== pendingResult.outcome
    || events.at(-1)?.independentSuccess !== pendingResult.independentSuccess)) return null;
  if (!record(source.repeatCounts) || Object.keys(source.repeatCounts).length > MAX_TASKS) return null;
  const repeatsInQueue = new Map();
  queue.filter((item) => item.relearn).forEach((item) => repeatsInQueue.set(item.word, (repeatsInQueue.get(item.word) || 0) + 1));
  const repeatCounts = {};
  for (const [key, count] of Object.entries(source.repeatCounts)) {
    const word = canonicalWord(key);
    if (!word || word !== key || !identity.words.has(word) || !Number.isSafeInteger(count) || count < 0 || count > 2
      || count !== (repeatsInQueue.get(word) || 0)) return null;
    Object.defineProperty(repeatCounts, word, { value: count, enumerable: true, writable: true, configurable: true });
  }
  if ([...repeatsInQueue].some(([word, count]) => repeatCounts[word] !== count)) return null;

  const adaptiveMode = source.adaptiveMode;
  const adaptiveActivity = source.adaptiveActivity;
  if (adaptiveMode == null) {
    if (adaptiveActivity != null || source.adaptiveReported) return null;
  } else if (!Object.hasOwn(ADAPTIVE_ACTIVITIES, adaptiveMode) || typeof adaptiveActivity !== 'string'
    || !new RegExp(`^vocabulary_${ADAPTIVE_ACTIVITIES[adaptiveMode]}_topic_(?:[1-9]|10)$`, 'u').test(adaptiveActivity)) return null;
  if (source.planBlockKey != null && (!adaptiveActivity || !isAdaptiveBlockKey(source.planBlockKey))) return null;
  if (source.adaptiveReported && !source.moduleAttemptReported) return null;
  if (source.hinted != null && typeof source.hinted !== 'boolean') return null;
  return { schemaVersion: source.schemaVersion, owner: { ...binding }, catalogFingerprint: identity.fingerprint,
    ...(source.schemaVersion===VERSION?{catalog:frozenCatalog(source.catalog)}:{}),
    sessionId, startedAt: source.startedAt, queue, index: source.index, events, repeatCounts,
    phase: source.phase, inputAnswer, selectedChoice, selectedRating: source.selectedRating, pendingResult,
    ...Object.fromEntries(FLAGS.map((flag) => [flag, source[flag]])),
    ...(source.hinted ? { hinted: true } : {}),
    adaptiveMode: adaptiveMode ?? null, adaptiveActivity: adaptiveActivity ?? null,
    ...(source.planBlockKey ? { planBlockKey: source.planBlockKey } : {}) };
}

export function createVocabularySnapshot(input, { owner, catalog } = {}) {
  try {
    const binding = ownerBinding(owner);
    const frozen = frozenCatalog(catalog);
    const identity = catalogIdentity(frozen);
    if (!binding || !identity || !record(input)
      || (input.owner != null && !sameOwner(ownerBinding(input.owner), binding))
      || (input.catalogFingerprint != null && input.catalogFingerprint !== identity.fingerprint)) return null;
    return normalizeSnapshot({ owner: binding, catalogFingerprint: identity.fingerprint,
      events: [], repeatCounts: {}, index: 0, phase: 'task', inputAnswer: '', selectedChoice: '', selectedRating: '',
      pendingResult: null, ...Object.fromEntries(FLAGS.map((flag) => [flag, false])),
      adaptiveMode: null, adaptiveActivity: null, ...input, schemaVersion:VERSION, catalog:frozen }, binding, identity);
  } catch { return null; }
}

export function restoreVocabularySnapshot(snapshot, { owner, catalog } = {}) {
  try {
    const binding = ownerBinding(owner);
    const frozen=snapshot?.schemaVersion===VERSION?frozenCatalog(snapshot.catalog):catalog;
    const identity = catalogIdentity(frozen);
    return binding && identity ? normalizeSnapshot(snapshot, binding, identity) : null;
  } catch { return null; }
}

export function vocabularySnapshotCatalog(snapshot, owner) {
  if(snapshot?.schemaVersion!==VERSION||snapshot.phase==='summary')return null;
  return restoreVocabularySnapshot(snapshot,{owner})?.catalog||null;
}

// An automatically removed word is not an authored recall question. Keep completed
// tasks/results intact; replace only unanswered tasks using the existing mode.
export function clarifyVocabularyQueue(queue, catalog, { startIndex = 0, exposedIndex = -1 } = {}) {
  const byWord = new Map(catalog.map(item => [normalizeVocabularyWord(item.w ?? item.word), item]));
  return queue.map((task, index) => {
    if (index < startIndex || task.mode !== 'contextual_production'
      || byWord.get(task.word)?.learningContext) return task;
    return { ...task, mode: 'english_production',
      contextFallback: index === exposedIndex ? 'restored' : 'unreviewed' };
  });
}

export function clarifyVocabularySnapshot(snapshot, catalog = snapshot?.catalog) {
  if (!snapshot || snapshot.phase === 'summary' || !Array.isArray(catalog)) return snapshot;
  const startIndex = snapshot.index + (snapshot.phase === 'task' ? 0 : 1);
  const queue = clarifyVocabularyQueue(snapshot.queue, catalog, {
    startIndex, exposedIndex: snapshot.phase === 'task' ? snapshot.index : -1,
  });
  return { ...snapshot, queue,
    ...(queue[snapshot.index] !== snapshot.queue[snapshot.index] ? { hinted: true } : {}) };
}
