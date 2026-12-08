import {rewardWordChecks} from './learning-reward-checks.js';
import { isIncompleteReadingAttempt } from '../adaptive-learning/evidence-quality.js';
import {GRAMMAR_FORMS_ACTIVITY_IDS,GRAMMAR_TRANSFORMATIONS_ACTIVITY_IDS,
  READING_ACTIVITY_IDS,LISTENING_ACTIVITY_IDS,grammarActivityId} from '../public/learning-activity-contract.js';

import { GRAMMAR_MISSION_STABLE_CRITERIA } from '../public/grammar-mission-domain.js';

const DAY = 86_400_000;
const SUMMARY_VERSION = 'vocabulary-session-summary-v1';
const MODULE_POINTS = Object.freeze({ vocabulary: 10, grammar: 10, reading: 10, listening: 10 });
const SPEAKING_POINTS = Object.freeze({ task1: 10, task2: 15, task3: 15, task4: 20, full: 25 });
const WRITING_POINTS = Object.freeze({ writing_37: 20, writing_38: 30 });
const ACTIVITIES={grammar:new Set([...GRAMMAR_FORMS_ACTIVITY_IDS,...GRAMMAR_TRANSFORMATIONS_ACTIVITY_IDS]),
  reading:new Set(Object.values(READING_ACTIVITY_IDS)),listening:new Set(Object.values(LISTENING_ACTIVITY_IDS))};
const MISSION_KIND='grammar-mission-summary-v1';
const MISSION_CRITERIA=[GRAMMAR_MISSION_STABLE_CRITERIA.guided,
  GRAMMAR_MISSION_STABLE_CRITERIA.independent,...GRAMMAR_MISSION_STABLE_CRITERIA.recall];
function metadataOf(row){try{return typeof row?.metadata==='string'?JSON.parse(row.metadata):row?.metadata||{}}catch{return {}}}

function timestamp(value) {
  const at = typeof value === 'number' ? value : value instanceof Date ? value.getTime() : Date.parse(String(value));
  return Number.isSafeInteger(at) && at >= 0 ? at : null;
}

function completedVocabularyLimits(metadata){
  const count=(value)=>Number.isSafeInteger(value)&&value>=0?value:null;
  const objective=count(metadata?.objectiveCorrect)??count(metadata?.objectiveAttempts)??0;
  return {total:objective,spelling:count(metadata?.productionCorrect)??objective,
    context:count(metadata?.contextCorrect)??objective};
}

function rewardValue(row) {
  if (row?.module === 'writing') return row.status === 'completed'&&Object.hasOwn(WRITING_POINTS,row.activity) ? WRITING_POINTS[row.activity] : 0;
  if (row?.module === 'speaking') {
    const completed = row.activity === 'full' ? row.status === 'submitted'&&row.hasRecording===true : row.status === 'completed';
    return completed&&Object.hasOwn(SPEAKING_POINTS,row.activity) ? SPEAKING_POINTS[row.activity] : 0;
  }
  if (!Object.hasOwn(MODULE_POINTS, row?.module)) return 0;
  if (row.module !== 'vocabulary') {
    if (!ACTIVITIES[row.module]?.has(row.activity)
      || !(Number(row.duration_ms??row.durationMs)>0)
      || !Number.isFinite(Number(row.max_score ?? row.maxScore))
      || Number(row.max_score ?? row.maxScore) < 1) return 0;
    return row.activity==='grammar_forms_exam_19_24'||row.activity==='grammar_19_24' ? 20 : MODULE_POINTS[row.module];
  }
  return row.activity==='vocabulary_active_recall_session'||/^vocabulary_(?:lexical_choice|productive|context|listening)_topic_(?:[1-9]|10)$/u.test(row.activity||'')?MODULE_POINTS.vocabulary:0;
}

export function calculateLearningRewards(facts, wordProgress, retainedChecks=null, missionFacts=null,
  objectiveTitle=()=> 'Грамматика · учебная цель') {
  const valid = new Map(),exams=new Map();
  const rows=(Array.isArray(facts)?facts:[]).filter(row=>!isIncompleteReadingAttempt(row?.module,metadataOf(row)));
  const legacyReadingFull=new Set(rows.filter(row=>metadataOf(row).readingKind==='full_detail')
    .map(row=>metadataOf(row).readingAttemptId));
  for (const row of rows) {
    let metadata = row?.metadata;
    try { if (typeof metadata === 'string') metadata = JSON.parse(metadata); } catch { continue; }
    const at = timestamp(row?.at ?? row?.created_at ?? row?.createdAt);
    const steps = Number(metadata?.objectiveAttempts || 0)+Number(metadata?.assistedAttempts||0)
      + Number(metadata?.receptiveAttempts || 0) + Number(metadata?.selfReportedAttempts || 0);
    const points = rewardValue(row);
    if (!points || row?.id == null || !String(row.id) || at == null) continue;
    if (row.module === 'vocabulary' && (metadata?.summaryVersion !== SUMMARY_VERSION
      || !Number.isFinite(steps) || steps < 1)) continue;
    if(['reading','listening'].includes(row.module)){
      const examId=metadata?.rewardKind==='full_section'?metadata.rewardSessionId:
        row.module==='reading'&&metadata?.readingAttemptId&&legacyReadingFull.has(metadata.readingAttemptId)?metadata.readingAttemptId:
        metadata?.mode===`${row.module}_exam`?`legacy-day-${Math.floor(at/DAY)}`:null;
      if(examId){
        if(typeof examId!=='string'||!/^[a-z0-9:._-]{8,180}$/iu.test(examId))continue;
        const key=`${row.module}:${examId}`,group=exams.get(key)||{id:examId,module:row.module,
          activity:`${row.module}_full_section`,at,points:20,parts:new Set()};
        group.at=Math.max(group.at,at);group.parts.add(row.activity);exams.set(key,group);continue;
      }
    }
    const id = String(row.id), key = `${row.module}:${row.activity || ''}:${id}`;
    if (!valid.has(key)) valid.set(key, { id, at, module: row.module, activity: row.activity || '', points,
      ...(row.module==='vocabulary'?{checkLimits:completedVocabularyLimits(metadata)}:{}) });
  }
  for(const [key,exam] of exams){const required=exam.module==='reading'?['reading_headings','reading_detail']:['listening_matching','listening_detail'];
    if(required.every(part=>exam.parts.has(part)))valid.set(key,exam)}
  for(const fact of Array.isArray(missionFacts?.participation)?missionFacts.participation:[]){
    if(fact?.kind!==MISSION_KIND||fact.rewardEligible!==true
      ||!Number.isInteger(fact.topicId)||fact.topicId<1||fact.topicId>20
      ||typeof fact.id!=='string'||!fact.id)continue;
    const activity=grammarActivityId(fact.topicId),at=timestamp(fact.completedAt);
    if(!ACTIVITIES.grammar.has(activity)||at===null)continue;
    const key=`grammar-mission:${activity}:${fact.id}`;
    if(!valid.has(key))valid.set(key,{id:fact.id,at,module:'grammar',activity,points:MODULE_POINTS.grammar});
  }
  const sorted = [...valid.values()].sort((left, right) => left.at - right.at || left.id.localeCompare(right.id));
  const daily = new Map(), sessions = [];
  for (const row of sorted) {
    const day = Math.floor(row.at / DAY);
    const key = `${day}:${row.module}:${row.activity}`;
    const limit = row.module === 'vocabulary' ? 3 : 1;
    if ((daily.get(key) || 0) >= limit) continue;
    daily.set(key, (daily.get(key) || 0) + 1);
    sessions.push(row);
  }
  const completed = new Map([...valid.values()].filter((row) => row.module === 'vocabulary').map((row) => [row.id, row]));
  const delayed = new Set();
  const contextWords = new Set();
  const byWord=new Map(),usage=new Map(),seenChecks=new Set();
  const progressByWord=new Map((Array.isArray(wordProgress)?wordProgress:[])
    .filter((row)=>typeof row?.word==='string').map((row)=>[row.word,row]));
  const candidateChecks=[...(retainedChecks??rewardWordChecks(wordProgress))]
    .filter((check)=>check&&Number.isSafeInteger(check.at)&&check.at>=0)
    .sort((left,right)=>left.at-right.at||String(left.word).localeCompare(String(right.word),'en')
      ||String(left.dimension).localeCompare(String(right.dimension),'en'));
  for(const check of candidateChecks){
    const session=completed.get(check.sessionId),dimension=check.dimension;
    if(!session||!['spelling','context'].includes(dimension)||!progressByWord.has(check.word))continue;
    const key=JSON.stringify([check.word,dimension,check.sessionId]);
    if(seenChecks.has(key))continue;
    const used=usage.get(check.sessionId)||{total:0,spelling:0,context:0};
    if(used.total>=session.checkLimits.total||used[dimension]>=session.checkLimits[dimension])continue;
    seenChecks.add(key);used.total++;used[dimension]++;usage.set(check.sessionId,used);
    if(!byWord.has(check.word))byWord.set(check.word,[]);byWord.get(check.word).push(check);
  }
  for (const [word, checks] of byWord) {
    checks.sort((left,right)=>left.at-right.at);
    for (const check of checks.slice(1)) {
      if (check.at - checks[0].at >= DAY) delayed.add(`${word}\u0000${check.sessionId}`);
    }
    if (checks.some((check) => check.dimension === 'context')) contextWords.add(word);
  }
  const byModule = { vocabulary: 0, grammar: 0, reading: 0, listening: 0, writing: 0, speaking: 0 };
  for (const row of sessions) byModule[row.module] += row.points;
  byModule.vocabulary+=delayed.size*2;
  const points = sessions.reduce((sum, row) => sum + row.points, 0) + delayed.size * 2;
  const days = [...new Set(sessions.map((row) => Math.floor(row.at / DAY)))].sort((a, b) => a - b);
  const hasRhythm = days.some((first, index) => days[index + 2] != null && days[index + 2] - first <= 6);
  const activeModules = Object.values(byModule).filter((value) => value > 0).length;
  const achievements = [
    { id: 'first-step', name: 'Первый шаг', earned: sessions.length > 0 },
    { id: 'remembered-later', name: 'Вспомнил позже', earned: delayed.size > 0 },
    { id: 'own-rhythm', name: 'Свой ритм', earned: hasRhythm },
    { id: 'words-in-context', name: 'Слова в деле', earned: contextWords.size >= 5 },
    { id: 'first-letter', name: 'Первое письмо', earned: byModule.writing > 0 },
    { id: 'first-voice', name: 'Мой голос', earned: byModule.speaking > 0 },
    { id: 'three-skills', name: 'Три навыка', earned: activeModules >= 3 },
  ];
  const grammarAlbum = grammarMissionAlbum(missionFacts, objectiveTitle);
  return { version: 2, points, level: 1 + Math.floor(points / 50),
    nextLevelAt: (1 + Math.floor(points / 50)) * 50,
    completedSessions: sessions.length, delayedRecalls: delayed.size, byModule, achievements, grammarAlbum };
}

function grammarMissionAlbum(missionFacts,objectiveTitle){
  const byObjective=new Map();
  for(const fact of Array.isArray(missionFacts?.unlocks)?missionFacts.unlocks:[]){
    if(typeof fact?.objectiveId!=='string'||!fact.objectiveId
      ||!MISSION_CRITERIA.includes(fact.criterionId)
      ||timestamp(fact.unlockedAt)===null)continue;
    const rows=byObjective.get(fact.objectiveId)||new Map();
    if(!rows.has(fact.criterionId))rows.set(fact.criterionId,fact.unlockedAt);
    byObjective.set(fact.objectiveId,rows);
  }
  const objectives=[...byObjective].map(([objectiveId,criteria])=>({objectiveId,
    title:objectiveTitle(objectiveId),unlocks:MISSION_CRITERIA.filter((criterionId)=>criteria.has(criterionId))
      .map((criterionId)=>({criterionId,unlockedAt:timestamp(criteria.get(criterionId))}))}));
  objectives.sort((left,right)=>left.title.localeCompare(right.title,'ru')
    ||left.objectiveId.localeCompare(right.objectiveId));
  return {version:1,objectives};
}

export const calculateVocabularyRewards = calculateLearningRewards;
