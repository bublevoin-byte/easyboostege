export async function assertWritingHistoryContract(assert, repository, owner, otherOwner) {
  const input = {
    taskType: 'writing_37', sourceTaskRef: 'builtin:writing_37:history',
    assignment: { from: 'Emily', stimulus: 'How are you? Where do you live? What do you enjoy?', questionsTopic: 'her new flat' },
    answer: 'Dear Emily,\n\nThis original text keeps its paragraphs.',
    evaluatedAnswer: 'Dear Emily,\n\nThis original text keeps its paragraphs.',
  };
  const completed = [];
  // History must remain pageable beyond the separate progress summary's recent-30 window.
  for (let index = 0; index < 35; index += 1) {
    const id = await repository.createWritingAttempt(owner, input, 'writing-v5');
    await repository.finishWritingAttempt(id, { status: 'completed', review: { overall_got: 4, overall_max: 6 } });
    completed.push(Number(id));
  }
  const foreign = await repository.createWritingAttempt(otherOwner, input, 'writing-v5');
  await repository.finishWritingAttempt(foreign, { status: 'completed', review: { overall_got: 4, overall_max: 6 } });
  await repository.createWritingAttempt(owner, input, 'writing-v5');
  const failed = await repository.createWritingAttempt(owner, input, 'writing-v5');
  await repository.finishWritingAttempt(failed, { status: 'failed', errorCode: 'TEST_FAILURE' });

  const first = await repository.getWritingCompletedAttempts(owner, { limit: 2 });
  assert.deepEqual(first.map((attempt) => Number(attempt.id)), completed.slice(-2).reverse());
  assert.ok(first.every((attempt) => attempt.username === owner && attempt.status === 'completed'));
  assert.equal(first[0].answer, input.answer);
  assert.equal(first[0].evaluated_answer, input.evaluatedAnswer);
  assert.equal(first[0].source_task_ref, input.sourceTaskRef);
  first[0].answer = 'Client-side mutation';
  assert.equal((await repository.getWritingAttempt(owner, completed.at(-1))).answer, input.answer);
  assert.equal(await repository.getWritingAttempt(owner, foreign), null);

  // Newer submissions cannot duplicate or displace the older rows on the next page.
  const newer = await repository.createWritingAttempt(owner, input, 'writing-v5');
  await repository.finishWritingAttempt(newer, { status: 'completed', review: { overall_got: 4, overall_max: 6 } });
  const remaining = await repository.getWritingCompletedAttempts(owner, { beforeId: Number(first.at(-1).id), limit: 51 });
  assert.deepEqual(remaining.map((attempt) => Number(attempt.id)), completed.slice(0, -2).reverse());
  assert.deepEqual(await repository.getWritingCompletedAttempts(owner, { beforeId: completed[0], limit: 20 }), []);
  assert.equal((await repository.getWritingCompletedAttempts(otherOwner, { limit: 20 })).length, 1);
  for (const options of [{ limit: 0 }, { limit: 52 }, { limit: 1.5 }, { beforeId: -1 }, { beforeId: Number.MAX_SAFE_INTEGER + 1 }]) {
    await assert.rejects(repository.getWritingCompletedAttempts(owner, options), /WRITING_HISTORY_PAGE_INVALID/u);
  }
}
