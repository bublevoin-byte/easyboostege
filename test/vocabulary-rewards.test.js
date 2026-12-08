import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { createProgressRoutes } from '../routes/progress.js';
import { createFileRepository } from '../storage/file-repository.js';
import { calculateLearningRewards, calculateVocabularyRewards } from '../services/vocabulary-rewards.js';
import { applyVocabularyOutcome, migrateVocabularyProgress } from '../public/vocabulary-domain.js';
import {wordProgressPersistenceCandidate} from '../storage/word-progress-dto.js';

const START = Date.parse('2026-09-01T12:00:00Z');
const DAY = 86_400_000;
const summary = { summaryVersion: 'vocabulary-session-summary-v1',
  objectiveAttempts: 1, receptiveAttempts: 0, selfReportedAttempts: 0 };

test('points follow unique completed sessions and delayed word evidence', () => {
  const attempts = [0, 4, 12].map((days, index) => ({
    id: `session-${index}`, module: 'vocabulary',activity:'vocabulary_active_recall_session', created_at: START + days * DAY,
    metadata: summary,
  }));
  let word = migrateVocabularyProgress({ word: 'reliable' });
  for (const [days, mode, sessionId, contextId] of [
    [0, 'english_production', 'session-0', null],
    [4, 'contextual_production', 'session-1', 'reliable-new-context'],
    [12, 'english_production', 'session-2', null],
  ]) word = applyVocabularyOutcome(word, { now: START + days * DAY,
    mode, outcome: 'correct', sessionId, contextId });
  const rewards = calculateVocabularyRewards([...attempts, attempts[0]], [word]);
  assert.equal(rewards.points, 34);
  assert.equal(rewards.completedSessions, 3);
  assert.equal(rewards.delayedRecalls, 2);
  assert.equal(rewards.achievements.find((badge) => badge.id === 'remembered-later').earned, true);
  assert.equal(rewards.achievements.find((badge) => badge.id === 'own-rhythm').earned, false);
  assert.equal(calculateVocabularyRewards([], [word]).points, 0,
    'word counters alone cannot mint points without recorded sessions');
});

test('bonus checks cannot exceed each lesson’s independently correct answers',()=>{
  const facts=['first','second'].map(id=>({id,module:'vocabulary',activity:'vocabulary_active_recall_session',
    at:START,metadata:{summaryVersion:'vocabulary-session-summary-v1',objectiveAttempts:1,
      objectiveCorrect:1,productionCorrect:1,contextCorrect:0}}));
  const words=[],checks=[];
  for(let index=0;index<8;index++){
    const name=`practice${index}`;
    let word=migrateVocabularyProgress({word:name});
    word=applyVocabularyOutcome(word,{mode:'english_production',outcome:'correct',sessionId:'first',now:START-40*DAY});
    word=applyVocabularyOutcome(word,{mode:'english_production',outcome:'correct',sessionId:'second',now:START-4*DAY});
    words.push(word);
    checks.push(...word.dimensions.spelling.checks.map(check=>({word:name,dimension:'spelling',...check})));
  }
  const rewards=calculateLearningRewards(facts,words,checks);
  assert.equal(rewards.points,22,'one independently correct answer in the second lesson can earn at most one recall bonus');
  assert.equal(rewards.delayedRecalls,1);
});

test('assisted-only lessons cannot mint delayed recall or the recall achievement',()=>{
  const facts=['guided-one','guided-two'].map(id=>({id,module:'vocabulary',activity:'vocabulary_active_recall_session',
    at:START,metadata:{summaryVersion:'vocabulary-session-summary-v1',objectiveAttempts:0,
      objectiveCorrect:0,productionCorrect:0,contextCorrect:0,assistedAttempts:1}}));
  let word=migrateVocabularyProgress({word:'reliable'});
  word=applyVocabularyOutcome(word,{mode:'english_production',outcome:'correct',sessionId:'prior',now:START-50*DAY});
  const checks=[{word:'reliable',dimension:'spelling',sessionId:'guided-one',at:START-40*DAY},
    {word:'reliable',dimension:'spelling',sessionId:'guided-two',at:START-4*DAY}];
  const rewards=calculateLearningRewards(facts,[word],checks);
  assert.equal(rewards.points,20);
  assert.equal(rewards.delayedRecalls,0);
  assert.equal(rewards.achievements.find(row=>row.id==='remembered-later').earned,false);
});

test('retained independent checks keep their bonus after later assisted mastery wins a device race',()=>{
  const facts=['first','second'].map((id,index)=>({id,module:'vocabulary',
    activity:'vocabulary_active_recall_session',at:START+index*DAY,
    metadata:{summaryVersion:'vocabulary-session-summary-v1',objectiveAttempts:1,
      objectiveCorrect:1,productionCorrect:1,contextCorrect:0}}));
  let independent=migrateVocabularyProgress({word:'reliable'});
  independent=applyVocabularyOutcome(independent,{mode:'english_production',outcome:'correct',
    sessionId:'first',now:START-40*DAY});
  independent=applyVocabularyOutcome(independent,{mode:'english_production',outcome:'correct',
    sessionId:'second',now:START-4*DAY});
  let assisted=migrateVocabularyProgress({word:'reliable'});
  for(let index=0;index<3;index++)assisted=applyVocabularyOutcome(assisted,{mode:'english_production',
    outcome:'correct',assisted:true,sessionId:`assisted-${index}`,now:START+index*DAY});
  const selected=wordProgressPersistenceCandidate(independent,assisted);
  assert.equal(selected.dimensions.spelling.independentSuccesses,0);
  const retained=independent.dimensions.spelling.checks.map(check=>({word:'reliable',dimension:'spelling',...check}));
  assert.equal(calculateLearningRewards(facts,[selected],retained).points,22);
});

test('one account earns stable points across six skills without duplicate or empty-session rewards', () => {
  const facts = [
    { id: 'v1', module: 'vocabulary', activity: 'vocabulary_active_recall_session', at: START, metadata: summary },
    { id: 'g1', module: 'grammar', activity: 'grammar_forms_topic_3', at: START, maxScore: 8, score: 0 },
    { id: 'g2', module: 'grammar', activity: 'grammar_forms_topic_3', at: START + 10_000, maxScore: 8, score: 8 },
    { id: 'r1', module: 'reading', activity: 'reading_gaps', at: START, maxScore: 7, score: 4 },
    { id: 'l1', module: 'listening', activity: 'listening_matching', at: START, maxScore: 6, score: 3 },
    { id: 17, module: 'writing', activity: 'writing_37', status: 'completed', at: START },
    { id: 's1', module: 'speaking', activity: 'task1', status: 'completed', at: START },
    { id: 'open', module: 'speaking', activity: 'task4', status: 'assigned', at: START },
    { id: 'bad', module: 'writing', activity: 'writing_38', status: 'pending', at: START },
  ];
  const rewards = calculateLearningRewards([...facts, facts[0]].map(row=>({...row,durationMs:65_000})), []);
  assert.equal(rewards.points, 70);
  assert.equal(rewards.completedSessions, 6);
  assert.deepEqual(rewards.byModule, { vocabulary: 10, grammar: 10, reading: 10,
    listening: 10, writing: 20, speaking: 10 });
  assert.equal(rewards.achievements.find((item) => item.id === 'three-skills').earned, true);
  assert.equal(rewards.achievements.find((item) => item.id === 'first-letter').earned, true);
  assert.equal(rewards.achievements.find((item) => item.id === 'first-voice').earned, true);
  assert.equal(calculateLearningRewards(facts.slice(-2), []).points, 0);
});

test('file rewards read completed writing and speaking without exposing another owner', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-reward-facts-'));
  const file = path.join(directory, 'data.json');
  await fs.writeFile(file, JSON.stringify({
    writing_attempts: [
      { id: 1, username: 'alice', task_type: 'writing_38', status: 'completed', evaluated_at: START },
      { id: 2, username: 'bob', task_type: 'writing_37', status: 'completed', evaluated_at: START },
    ],
    speaking_task1_sessions: [
      { id: 's1', username: 'alice', status: 'completed', completed_at: START },
      { id: 's2', username: 'alice', status: 'assigned', completed_at: null },
    ],
    speaking_task2_sessions: [], speaking_task3_sessions: [], speaking_task4_sessions: [],
    speaking_full_sessions: [{ id: 'sf', username: 'alice', status: 'submitted', submitted_at: START,
      responses:[1,4,5,1].map(count=>({entries:Array.from({length:count},()=>({status:'completed',recordingDurationSeconds:10}))})) }],
  }));
  const db = createFileRepository(file);
  try {
    const alice = await db.getLearningRewardFacts('alice');
    assert.equal(calculateLearningRewards(alice, []).points, 65);
    assert.deepEqual(alice.map((row) => row.module), ['writing', 'speaking', 'speaking']);
    assert.equal(calculateLearningRewards(await db.getLearningRewardFacts('bob'), []).points, 20);
  } finally {
    await db.close();
    const resolved = path.resolve(directory);
    if (!resolved.startsWith(path.resolve(os.tmpdir()) + path.sep)
      || !path.basename(resolved).startsWith('aisy-reward-facts-')) throw new Error('Unsafe test cleanup path');
    await fs.rm(resolved, { recursive: true, force: true });
  }
});

test('the account-bound rewards API replays a completion once and isolates another learner', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-rewards-test-'));
  const db = createFileRepository(path.join(directory, 'data.json'));
  let server;
  try {
    await db.createUser('alice', 'hash');
    await db.createUser('bob', 'hash');
    const completion = { id: '10000000-0000-4000-8000-000000000101', module: 'vocabulary',
      activity: 'vocabulary_active_recall_session', score: 1, maxScore: 1, durationMs: 65_000,
      metadata: summary };
    assert.equal((await db.recordModuleAttempt('alice', completion)).created, true);
    assert.equal((await db.recordModuleAttempt('alice', completion)).created, false);
    assert.equal((await db.recordModuleAttempt('alice', { id: '10000000-0000-4000-8000-000000000102',
      module: 'grammar', activity: 'grammar_forms_topic_3', score: 0, maxScore: 8,
      durationMs: 65_000, metadata: { helpUsed: true } })).created, true);
    const app = express();
    app.use(express.json());
    app.use(createProgressRoutes({ authentication: { auth(req, res, next) {
      const owner = req.get('x-test-user');
      if (!owner) return res.status(401).end();
      req.user = owner; return next();
    } }, db }));
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const url = `http://127.0.0.1:${server.address().port}/api/v1/learning-rewards`;
    const get = (owner, expected) => fetch(url, { headers: {
      'x-test-user': owner, 'x-easyboost-expected-owner': expected,
    } });
    assert.equal((await get('alice', 'bob')).status, 409);
    const alice = await get('alice', 'alice');
    assert.equal(alice.status, 200);
    assert.equal(alice.headers.get('x-easyboost-response-owner'), 'alice');
    const rewarded = await alice.json();
    assert.equal(rewarded.points, 20);
    assert.equal(rewarded.byModule.grammar, 10);
    assert.equal((await (await get('bob', 'bob')).json()).points, 0);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await db.close();
    const resolved = path.resolve(directory);
    if (!resolved.startsWith(path.resolve(os.tmpdir()) + path.sep)
      || !path.basename(resolved).startsWith('aisy-rewards-test-')) throw new Error('Unsafe test cleanup path');
    await fs.rm(resolved, { recursive: true, force: true });
  }
});
