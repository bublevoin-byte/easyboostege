import crypto from 'node:crypto';
import { prepareFullReadingSubmission } from '../../reading/full-submissions.js';
import { buildReadingReport } from '../../reading/report.js';
import { calculateLearningRewards } from '../../services/vocabulary-rewards.js';
import { readingFullSectionFixture } from './reading-report-contract.js';

function prepared(fixture) {
  const result = prepareFullReadingSubmission(fixture.slices);
  if (!result) throw new Error('Invalid full Reading test fixture');
  return result;
}

function secondVersion(fixture, replacement, { reuseSliceIds = true } = {}) {
  replacement.slices.forEach((slice, index) => {
    if (reuseSliceIds) slice.id = fixture.slices[index].id;
    slice.metadata.readingAttemptId = fixture.attemptId;
    if (slice.metadata.rewardSessionId) slice.metadata.rewardSessionId = fixture.attemptId;
  });
  return prepared(replacement);
}

export async function assertFullReadingCommitContract(assert, repository, owner, other, sets) {
  const now = new Date();
  const commit = (submission, username = owner) => repository.commitFullReadingSubmission(username, submission, { now });
  const readRows = (username = owner) => repository.getReadingCompletedAttempts(username);
  const report = async () => buildReadingReport({ rows: await readRows() });
  const rewards = async () => calculateLearningRewards(await repository.getLearningRewardFacts(owner), []);
  await repository.mergeProgress(owner, { unrelated: { kept: true }, readingPilot: { completedSets: 5 } });

  const participation = readingFullSectionFixture(sets);
  const partial = prepared(participation);
  const first = await commit(partial);
  assert.equal(first.incomplete, true);
  assert.equal(first.independent, false);
  assert.equal(first.duplicate, false);
  assert.equal(first.score, 19);
  assert.equal(first.readingFullProgress.completedSections, 0);
  const replacedPartial = secondVersion(participation, readingFullSectionFixture(sets, { incomplete: false }));
  const rejectedPartialChange = await commit(replacedPartial);
  assert.deepEqual(rejectedPartialChange, { ...first, duplicate: true, conflict: true });
  assert.deepEqual((await report()).base.recentAttempts[0].work, first.work);
  assert.equal((await rewards()).points, 0);

  const completeFixture = readingFullSectionFixture(sets, { incomplete: false });
  const complete = prepared(completeFixture);
  const firstComplete = await commit(complete);
  assert.deepEqual(await commit(complete), { ...firstComplete, duplicate: true, conflict: false });
  const changedComplete = readingFullSectionFixture(sets, { incomplete: false });
  const newDetailAnswer = (changedComplete.answers[2][6] + 1) % 4;
  changedComplete.slices[1].metadata.readingAnswers = changedComplete.slices[1].metadata.readingAnswers.slice(0, -1) + newDetailAnswer;
  changedComplete.slices[1].score -= 1;
  const lastComplete = await commit(secondVersion(completeFixture, changedComplete));
  assert.deepEqual(lastComplete, { ...firstComplete, duplicate: true, conflict: true });
  assert.equal(lastComplete.score, 20);
  assert.deepEqual(lastComplete.readingFullProgress.totals, {
    task10: { correct: 7, total: 7 }, task11: { correct: 6, total: 6 }, task12_18: { correct: 7, total: 7 },
  });
  assert.equal((await rewards()).points, 20);

  const raceA = readingFullSectionFixture(sets, { incomplete: false });
  const raceB = readingFullSectionFixture(sets, { incomplete: false });
  const gist = raceB.slices[0].metadata.readingAnswers;
  raceB.slices[0].metadata.readingAnswers = gist[1] + gist[0] + gist.slice(2);
  raceB.slices[0].score -= 2;
  raceB.slices[1].metadata.readingAnswers = raceB.slices[1].metadata.readingAnswers.slice(0, -1) + newDetailAnswer;
  raceB.slices[1].score -= 1;
  const competing = [prepared(raceA), secondVersion(raceA, raceB, { reuseSliceIds: false })];
  const results = await Promise.all([
    ...competing.map((submission) => commit(submission)),
    repository.mergeProgress(owner, { words: { fresh: true }, readingFullProgress: { version: 1, completedSections: 99 } }),
  ]);
  const winner = results.slice(0, 2).findIndex(({ duplicate }) => !duplicate);
  assert.ok(winner >= 0);
  assert.deepEqual(results[1 - winner], { ...results[winner], duplicate: true, conflict: true });
  assert.deepEqual(results[winner].work, competing[winner].accepted.work);
  const persisted = (await readRows()).filter(({ metadata }) => metadata.readingAttemptId === raceA.attemptId);
  assert.deepEqual(new Set(persisted.map(({ id }) => id)), new Set(competing[winner].attempts.map(({ id }) => id)));
  const preserved = (await repository.getProgress(owner)).readingFullProgress;
  assert.deepEqual(preserved, results[winner].readingFullProgress);
  assert.equal(preserved.completedSections, 2);
  assert.equal(preserved.sets.length, 3);
  assert.equal(preserved.sets.every((set) => set.attempts === 2), true);
  assert.equal(preserved.totals.task10.correct, winner === 0 ? 14 : 12);
  assert.equal(preserved.totals.task12_18.correct, winner === 0 ? 14 : 13);
  assert.deepEqual((await repository.getProgress(owner)).words, { fresh: true });
  await repository.saveProgress(owner, { unrelated: { kept: true }, words: { fresh: true },
    readingPilot: { completedSets: 5 }, readingFullProgress: { version: 1, completedSections: 0 } });
  const state = await repository.getProgress(owner);
  assert.deepEqual(state.readingFullProgress, preserved);
  assert.deepEqual(state.readingPilot, { completedSets: 5 });
  assert.deepEqual(state.unrelated, { kept: true });
  assert.equal(Number((await repository.exportUserData(owner)).progress_summary.find(({ module }) => module === 'reading').attempt_count), 4);

  await assert.rejects(repository.recordModuleAttempt(owner, { ...raceA.slices[0], id: crypto.randomUUID() }), /READING_ATOMIC_SUBMISSION_REQUIRED/u);
  await assert.rejects(repository.recordModuleAttempt(other, { ...raceA.slices[0], id: persisted[0].id }),
    /READING_ATTEMPT_ID_CONFLICT/u);
  const colliding = readingFullSectionFixture(sets, { incomplete: false });
  colliding.slices[1].id = persisted[0].id;
  await assert.rejects(commit(prepared(colliding), other), /READING_ATTEMPT_ID_CONFLICT/u);
  assert.deepEqual(await readRows(other), [], 'an ID collision rolls back even the otherwise free sibling slice');
  assert.equal((await repository.getProgress(other)).readingFullProgress, undefined);

  const old = readingFullSectionFixture(sets);
  await repository.recordModuleAttempt(owner, old.slices[0]);
  await assert.rejects(commit(prepared(old)), /READING_LEGACY_PARTIAL_CONFLICT/u);
  assert.equal((await readRows()).filter(({ metadata }) => metadata.readingAttemptId === old.attemptId).length, 1);
  await repository.recordModuleAttempt(owner, old.slices[1]);
  const existing = await commit(prepared(old));
  assert.equal(existing.duplicate, true);
  assert.equal(existing.conflict, false);
  assert.deepEqual(existing.work.sets.map(({ answers }) => answers), old.answers);
  assert.deepEqual(existing.readingFullProgress, preserved, 'legacy rows do not inflate the new projection');
}
