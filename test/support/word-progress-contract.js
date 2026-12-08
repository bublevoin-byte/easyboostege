import { applyVocabularyOutcome, migrateVocabularyProgress } from '../../public/vocabulary-domain.js';

export async function assertWordProgressRepositoryContract(assert, repository, owner, other) {
  const now = Date.parse('2026-08-04T10:00:00.000Z');
  await repository.upsertWordProgress(owner, [{
    word: ' To Achieve ', stage: 3, errorCount: 1, reviewCount: 4, dueAt: now,
  }]);
  await repository.upsertWordProgress(other, [{
    word: 'private', stage: 5, errorCount: 0, reviewCount: 20, dueAt: now,
  }]);

  const migrated = (await repository.getWordProgress(owner))[0];
  assert.deepEqual(migrated, migrateVocabularyProgress({
    word: 'achieve', stage: 3, errorCount: 1, reviewCount: 4, dueAt: now,
  }));
  assert.equal((await repository.getWordProgress(owner)).some((item) => item.word === 'private'), false);

  const mastered = applyVocabularyOutcome(migrated, {
    mode: 'english_production', outcome: 'correct', now,
  });
  await repository.upsertWordProgress(owner, [mastered]);
  assert.deepEqual(await repository.getWordProgress(owner), [mastered]);

  await repository.upsertWordProgress(owner, [mastered]);
  assert.deepEqual(await repository.getWordProgress(owner), [mastered]);
  await repository.upsertWordProgress(owner, [migrated]);
  assert.deepEqual(await repository.getWordProgress(owner), [mastered],
    'a dominated older absolute replay must not erase the newer independent attempt');

  await repository.upsertWordProgress(owner, [{
    word: 'to achieve', stage: 4, errorCount: 1, reviewCount: 6, dueAt: now + 4_000,
    legacyInput: true,
  }]);
  const afterLegacy = (await repository.getWordProgress(owner))[0];
  assert.equal(afterLegacy.stage, 4);
  assert.equal(afterLegacy.dimensions.spelling.independentSuccesses, 1);
  assert.equal(afterLegacy.dimensions.spelling.evidence, 'objective');

  const exported = await repository.exportUserData(owner);
  assert.equal(exported.word_progress.length, 1);
  assert.deepEqual(Object.keys(exported.word_progress[0]).sort(), [
    'dimensions', 'due_at', 'error_count', 'last_mode', 'last_outcome',
    'mastery_version', 'review_count', 'stage', 'updated_at', 'word',
  ]);
  assert.equal(exported.word_progress[0].mastery_version, 1);
  assert.equal(exported.word_progress[0].dimensions.spelling.independentSuccesses, 1);
  assert.equal(JSON.stringify(exported.word_progress).includes('username'), false);

  let rewardProgress=migrateVocabularyProgress({word:'rewardproof'});
  for(let index=0;index<13;index++){
    rewardProgress=applyVocabularyOutcome(rewardProgress,{mode:'english_production',outcome:'correct',
      sessionId:`reward-session-${index}`,now:now+index*31*86400000});
    await repository.upsertWordProgress(owner,[rewardProgress]);
  }
  assert.equal(rewardProgress.dimensions.spelling.checks.length,12);
  assert.equal((await repository.getLearningRewardChecks(owner)).filter(row=>row.word==='rewardproof').length,13);
  assert.deepEqual(await repository.getLearningRewardChecks(other),[]);
  const withRewards=await repository.exportUserData(owner);
  assert.equal(withRewards.learning_reward_checks.filter(row=>row.word==='rewardproof').length,13);
  assert.equal(JSON.stringify(withRewards.learning_reward_checks).includes('username'),false);

  const start=now+500*86400000,day=86400000;
  const first=applyVocabularyOutcome(migrateVocabularyProgress({word:'crossdevice'}),
    {mode:'english_production',outcome:'correct',sessionId:'first',now:start});
  await repository.upsertWordProgress(owner,[first]);
  const phone=applyVocabularyOutcome(first,
    {mode:'english_production',outcome:'correct',sessionId:'phone-offline',now:start+32*day});
  let desktop=applyVocabularyOutcome(first,
    {mode:'english_production',outcome:'correct',sessionId:'desktop-one',now:start+31*day});
  await repository.upsertWordProgress(owner,[desktop]);
  desktop=applyVocabularyOutcome(desktop,
    {mode:'english_production',outcome:'correct',sessionId:'desktop-two',now:start+62*day});
  await repository.upsertWordProgress(owner,[desktop]);
  await repository.upsertWordProgress(owner,[phone]);
  await repository.upsertWordProgress(owner,[phone]);
  assert.deepEqual(new Set((await repository.getLearningRewardChecks(owner))
    .filter(row=>row.word==='crossdevice').map(row=>row.sessionId)),
  new Set(['first','phone-offline','desktop-one','desktop-two']));
  assert.equal((await repository.getWordProgress(owner)).find(row=>row.word==='crossdevice')
    .dimensions.spelling.independentSuccesses,3,'late upload cannot replace newer mastery');

  assert.equal(await repository.deleteUserData(owner), true);
  assert.equal(await repository.exportUserData(owner), null);
  assert.deepEqual(await repository.getWordProgress(owner), []);
  assert.deepEqual(await repository.getLearningRewardChecks(owner), []);
}
