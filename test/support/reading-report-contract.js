import crypto from 'node:crypto';
import { READING_CATALOG_REVISION } from '../../public/reading-catalog-contract.js';
import { buildReadingReport } from '../../reading/report.js';
import { calculateLearningRewards } from '../../services/vocabulary-rewards.js';

function metadataFor(set, attemptId) {
  return {
    mode: set.kind === 'task10' ? 'reading_headings'
      : set.kind === 'task11' ? 'reading_gaps' : 'reading_detail',
    source: 'catalog', helpUsed: false, hintsUsed: 0,
    readingProvenance: 'canonical', readingSetId: set.id,
    readingSetRevision: set.revision, readingKind: set.kind, readingCefr: set.cefr,
    readingContentRef: `builtin:reading:${set.kind}:${set.cefr === 'B1' ? 'b1' : set.cefr === 'B2' ? 'b2' : 'b2-plus-c1'}:v1`,
    readingAttemptId: attemptId, readingSlice: set.kind === 'task10' ? 'gist' : 'detail',
    readingIndependent: true,
  };
}

export function readingFullSectionFixture(sets, { incomplete = true } = {}) {
  const attemptId = `reading-full-${crypto.randomUUID()}`;
  const answers = [sets.task10.task.answers, sets.task11.task.answers,
    sets.task12_18.task.questions.map((question) => question.answer)];
  if (incomplete) answers[2][6] = null;
  const statusFields = incomplete ? { readingIncomplete: true, readingIndependent: false }
    : { rewardKind: 'full_section', rewardSessionId: attemptId, readingIndependent: true };
  const encode = (values) => values.map((value) => value ?? '-').join('');
  const slices = [{
    id: crypto.randomUUID(), module: 'reading', activity: 'reading_headings', score: 7, maxScore: 7, durationMs: 42_000,
    metadata: { ...metadataFor(sets.task10, attemptId), ...statusFields,
      readingCatalogRevision: READING_CATALOG_REVISION, readingAnswers: encode(answers[0]) },
  }, {
    id: crypto.randomUUID(), module: 'reading', activity: 'reading_detail', score: incomplete ? 12 : 13, maxScore: 13, durationMs: 78_000,
    metadata: {
      mode: 'reading_detail', source: 'catalog', helpUsed: false, hintsUsed: 0,
      readingProvenance: 'canonical', readingSetRevision: READING_CATALOG_REVISION, readingKind: 'full_detail',
      readingCefr: 'mixed', readingContentRef: 'builtin:reading:full:detail:v1',
      readingSetRefs: `${sets.task11.id}@${sets.task11.revision}|${sets.task12_18.id}@${sets.task12_18.revision}`,
      readingAttemptId: attemptId, readingSlice: 'detail', ...statusFields,
      readingCatalogRevision: READING_CATALOG_REVISION, readingAnswers: encode([...answers[1], ...answers[2]]),
    },
  }];
  return { attemptId, answers, slices };
}

export async function assertReadingReportRepositoryContract(assert, repository, owner, other, sets) {
  const attempts = [
    { id: crypto.randomUUID(), set: sets.task10, score: 4, maxScore: 7, durationMs: 70_000 },
    { id: crypto.randomUUID(), set: sets.task11, score: 5, maxScore: 6, durationMs: 60_000 },
    { id: crypto.randomUUID(), set: sets.task12_18, score: 6, maxScore: 7, durationMs: 80_000 },
  ];
  for (const attempt of attempts) {
    await repository.recordModuleAttempt(owner, {
      id: attempt.id, module: 'reading',
      activity: attempt.set.kind === 'task10' ? 'reading_headings'
        : attempt.set.kind === 'task11' ? 'reading_gaps' : 'reading_detail',
      score: attempt.score, maxScore: attempt.maxScore, durationMs: attempt.durationMs,
      metadata: metadataFor(attempt.set, attempt.id),
    });
    await new Promise((resolve) => setTimeout(resolve, 3));
  }
  const otherId = crypto.randomUUID();
  await repository.recordModuleAttempt(other, {
    id: otherId, module: 'reading', activity: 'reading_headings', score: 7, maxScore: 7,
    durationMs: 70_000, metadata: metadataFor(sets.task10, otherId),
  });
  const nonReadingId = crypto.randomUUID();
  await repository.recordModuleAttempt(owner, {
    id: nonReadingId, module: 'grammar', activity: 'grammar_forms', score: 1, maxScore: 1,
    durationMs: 1_000, metadata: { source: 'builtin' },
  });

  const bounded = await repository.getReadingCompletedAttempts(owner, { limit: 2 });
  assert.equal(bounded.length, 2);
  assert.deepEqual(new Set(bounded.map((attempt) => attempt.id)), new Set(attempts.slice(1).map((attempt) => attempt.id)));
  assert.equal(bounded.every((attempt) => attempt.username === owner && attempt.module === 'reading'), true);
  assert.equal(JSON.stringify(bounded).includes(otherId), false);
  assert.equal(JSON.stringify(bounded).includes(nonReadingId), false);

  const all = await repository.getReadingCompletedAttempts(owner, { limit: 500 });
  assert.equal(all.length, 3);
  assert.deepEqual(new Set(all.map((attempt) => attempt.id)), new Set(attempts.map((attempt) => attempt.id)));

  const before = buildReadingReport({ rows: all, scope: 'expanded' });
  const progressBefore = (await repository.exportUserData(owner)).progress_summary;
  const rewards = async () => calculateLearningRewards(await repository.getLearningRewardFacts(owner), []);
  const rewardsBefore = await rewards();
  const participation = readingFullSectionFixture(sets);
  const [gist, detail] = participation.slices;
  const list = async () => buildReadingReport({ rows: await repository.getReadingCompletedAttempts(owner), scope: 'expanded' });
  assert.deepEqual(await repository.recordModuleAttempt(owner, gist), { id: gist.id, created: true });
  assert.equal((await list()).evidence.participationAttempts, undefined);
  assert.deepEqual(await repository.recordModuleAttempt(owner, gist), { id: gist.id, created: false });
  assert.deepEqual(await repository.recordModuleAttempt(owner, detail), { id: detail.id, created: true });
  assert.deepEqual(await repository.recordModuleAttempt(owner, detail), { id: detail.id, created: false });

  const report = await list();
  assert.equal(report.evidence.participationAttempts, 1);
  assert.equal(report.evidence.includedAttempts, before.evidence.includedAttempts);
  assert.deepEqual(report.base.accuracy, before.base.accuracy);
  assert.deepEqual(report.expanded, before.expanded);
  const work = report.base.recentAttempts.find((item) => item.work?.attemptId === participation.attemptId);
  assert.equal(work.incomplete, true);
  assert.equal(work.independent, false);
  assert.equal(work.score, 19);
  assert.equal(work.maxScore, 20);
  assert.deepEqual(work.work.sets.map((set) => set.answers), participation.answers);
  assert.equal((await repository.getReadingCompletedAttempts(other)).length, 1);
  assert.deepEqual((await repository.exportUserData(owner)).progress_summary, progressBefore);
  const adaptive = await repository.getAdaptiveLearningEvidenceSources(owner);
  assert.equal(adaptive.attempts.some((attempt) => [gist.id, detail.id].includes(attempt.id)), false);
  assert.deepEqual(await rewards(), rewardsBefore);

  const complete = readingFullSectionFixture(sets, { incomplete: false });
  for (const slice of complete.slices) {
    assert.deepEqual(await repository.recordModuleAttempt(owner, slice), { id: slice.id, created: true });
    assert.deepEqual(await repository.recordModuleAttempt(owner, slice), { id: slice.id, created: false });
  }
  const after = await list();
  assert.equal(after.evidence.includedAttempts, before.evidence.includedAttempts + 1);
  assert.equal(after.evidence.participationAttempts, 1);
  assert.equal((await rewards()).points, rewardsBefore.points + 20);
}

export { metadataFor as readingReportAttemptMetadata };
