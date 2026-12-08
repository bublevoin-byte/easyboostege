import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { operationLimits } from '../ai/operations.js';
import { assignmentFor, readBuiltinTasks } from '../ai/task-bank.js';
import { prepareWritingPrompt, RELEASED_WRITING_PROMPT_VERSION } from '../ai/writing.js';

const pinnedCases = [
  {
    taskType: 'writing_37', taskId: 'builtin:writing_37:emily-new-flat',
    answer: 'Dear Alex,\n\nThank you for your letter. My friends and I read together at the library. Did you enjoy your trip? What did you do there? When did you return home?\n\nBest wishes,\nSam',
    hash: 'b64b783c6063c77524f5f3c555ea0e8d9c2c1237141f8fb2b23ae74f010cce84',
  },
  {
    taskType: 'writing_38', taskId: 'builtin:writing_38:teen-sport',
    answer: 'The school survey compares 45% and 25%. The figures differ by 20 percentage points. Sports facilities encourage students to stay active.',
    hash: 'de5b22cc4d95f7505170b34cfe647c63b88ac33e4d67aa0e7208dbfae55da21f',
  },
];

// The reference preparation (prompt, facts and assessed scope) came from the
// pinned release-r2 modules and these same assignments and synthetic answers.
for (const sample of pinnedCases) {
  test(sample.taskType + ' uses the released v9 prompt and keeps candidate preparation separate', () => {
    const task = readBuiltinTasks().find(({ externalId }) => externalId === sample.taskId);
    const input = {
      taskType: sample.taskType,
      assignment: assignmentFor(task.operation, task.content),
      answer: sample.answer,
    };
    const promptVersion = RELEASED_WRITING_PROMPT_VERSION;
    const released = prepareWritingPrompt(input, { promptVersion });
    assert.equal(promptVersion, 'writing-v9');
    assert.equal(operationLimits(sample.taskType).promptVersion, promptVersion);
    assert.equal(createHash('sha256').update(JSON.stringify(released)).digest('hex'), sample.hash);
    assert.notDeepEqual(prepareWritingPrompt(input).prompt, released.prompt);
  });
}
