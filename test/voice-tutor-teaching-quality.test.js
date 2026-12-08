import assert from 'node:assert/strict';
import test from 'node:test';
import { getCanonicalVoiceTutorItem } from '../voice-tutor/canonical-items.js';
import { buildContextPractice } from '../voice-tutor/context-practice.js';
import { buildVoiceTutorCapsule, createVoiceTutorErrorAttempt, publicVoiceTutorCapsule } from '../voice-tutor/capsule.js';
import { buildVoiceTutorInstructions, buildVoiceTutorRealtimeInstructions, textTurnRequest } from '../voice-tutor/prompt.js';
import { transitionPedagogicalState } from '../voice-tutor/state-machine.js';
import { createAiTextTutor } from '../voice-tutor/text-fallback.js';
import { rebuildSourceCapsule } from '../routes/voice-tutor.js';
import { readingSetForVoiceTutor } from '../public/reading-catalog-contract.js';
import { READING_TASK10_SETS } from '../public/content/reading/task10-v1.js';
import { READING_TASK11_SETS } from '../public/content/reading/task11-v1.js';
import { READING_TASK12_18_SETS } from '../public/content/reading/task12-18-v1.js';

// Synthetic learner inputs verify a deterministic contract, not model quality
// or teacher-labelled mastery. No provider is contacted by these tests.
function capsuleFor(item) {
  const wrong = item.options.find((answer) => !item.reference.includes(answer));
  const attempt = createVoiceTutorErrorAttempt({
    id: 'teaching-quality-error', resultAttemptId: 'teaching-quality-result',
    module: item.module, itemId: item.id, revision: item.revision, learnerAnswer: wrong,
  });
  return buildVoiceTutorCapsule({ attempt, expectedRevision: item.revision });
}

test('context checks revisit the actual error and transfer to distinct source items of the same skill', () => {
  const item = getCanonicalVoiceTutorItem('reading.gap-year.before-university');
  const tasks = [item.microCheck, item.transferTask, item.recoveryTasks.day1, item.recoveryTasks.day7];
  assert.equal(item.microCheck.source_item_id, item.id);
  assert.match(item.microCheck.prompt, /What do many British students do before university/u);
  assert.match(item.microCheck.prompt, /Many British students take a gap year before university/u);
  assert.equal(new Set(tasks.map((task) => task.source_item_id)).size, 4);
  for (const task of tasks) {
    const source = getCanonicalVoiceTutorItem(task.source_item_id, task.source_item_revision);
    assert.ok(source);
    assert.equal(source.module, item.module);
    assert.equal(source.skill.id, item.skill.id);
    assert.equal(task.skillId, item.skill.id);
    assert.ok(task.prompt.length <= 1_000);
    assert.match(task.prompt, /Ответь одной латинской буквой/u);
    assert.equal(task.answers.at(-1), source.reference[0]);
  }
  for (const task of tasks.slice(1)) assert.doesNotMatch(task.source_item_id, /^reading\.gap-year\./u);
  assert.doesNotMatch(tasks.map((task) => task.prompt).join('\n'), /The library closes at six|Mia postponed university/u);
});

test('all active Reading kinds preserve sufficient source context and never use a different kind for transfer', () => {
  for (const set of [...READING_TASK10_SETS, ...READING_TASK11_SETS, ...READING_TASK12_18_SETS]) {
    const voice = readingSetForVoiceTutor(set);
    for (let index = 0; index < voice.items.length; index += 1) {
      const item = getCanonicalVoiceTutorItem(voice.items[index].id);
      const capsule = capsuleFor(item);
      assert.equal(capsule.version, 'reading-listening-v2');
      if (set.kind === 'task10') {
        assert.equal(item.context.text, set.task.texts[index].text);
        assert.ok(item.microCheck.prompt.includes(set.task.texts[index].text));
      } else if (set.kind === 'task11') {
        assert.ok(item.context.text.includes(set.task.evidence[index].leftContext));
        assert.ok(item.context.text.includes(set.task.evidence[index].rightContext));
      }
      for (const task of [item.transferTask, item.recoveryTasks.day1, item.recoveryTasks.day7]) {
        const peer = getCanonicalVoiceTutorItem(task.source_item_id);
        assert.equal(peer.origin.kind, set.kind);
        assert.notEqual(peer.origin.setId, set.id);
        assert.equal(peer.skill.id, item.skill.id);
      }
      assert.ok(JSON.stringify(capsule).length <= 12_000);
      assert.equal(publicVoiceTutorCapsule(capsule).checks.micro_check.answers, undefined);
    }
  }
});

test('explicit choice format accepts a letter, its declared alias and full authored option while rejecting a wrong option', () => {
  const item = getCanonicalVoiceTutorItem('listening.alex-swimming.reason');
  const capsule = capsuleFor(item);
  for (const answer of item.microCheck.answers) {
    const result = transitionPedagogicalState({ state: 'micro_check' }, { type: 'check_answer', answer }, capsule);
    assert.equal(result.state, 'transfer_task', answer);
    assert.equal(result.micro_check_passed, true);
  }
  const incorrect = transitionPedagogicalState({ state: 'micro_check' }, {
    type: 'check_answer', answer: 'His friends invited him',
  }, capsule);
  assert.equal(incorrect.micro_check_passed, false);
  assert.equal(incorrect.state, 'explain');
  assert.match(item.microCheck.prompt, /Транскрипт:/u);
  assert.match(item.microCheck.prompt, /Why did Alex start swimming/u);
});

test('context builder refuses missing same-skill sources and never silently truncates evidence', () => {
  const target = { id: 'target', module: 'reading', skillId: 'ege.reading.evidence', sourceSetId: 'source',
    prompt: 'What happened?', evidence: 'A complete original excerpt.', options: ['One', 'Two'], answer: 0 };
  const peers = [1, 2, 3].map((index) => ({ ...target, id: `peer-${index}`, sourceSetId: `set-${index}` }));
  assert.throws(() => buildContextPractice(target, peers.map((peer) => ({ ...peer, skillId: 'ege.reading.gist' }))), /ANALOGS_UNAVAILABLE/u);
  assert.throws(() => buildContextPractice({ ...target, practiceContext: 'x'.repeat(1_001) }, peers), /TOO_LARGE/u);
  const first = buildContextPractice(target, peers);
  assert.deepEqual(buildContextPractice(target, peers), first, 'stable task sources and option positions');
});

test('an active prior context version is rejected instead of receiving different checks at the same step', async () => {
  const item = getCanonicalVoiceTutorItem('reading.gap-year.before-university');
  const attempt = createVoiceTutorErrorAttempt({
    id: 'legacy-context-error', resultAttemptId: 'legacy-context-result', module: 'reading',
    itemId: item.id, revision: item.revision, learnerAnswer: 'They start full-time careers',
  });
  const fresh = buildVoiceTutorCapsule({ attempt, expectedRevision: item.revision });
  const oldPointer = { id: fresh.id, version: 'reading-listening-v1', source: fresh.source };
  await assert.rejects(rebuildSourceCapsule({ getModuleAttempt: async () => attempt }, 'fixture', oldPointer),
    (error) => error.code === 'VOICE_TUTOR_REVISION_MISMATCH');
});

function promptCapsule() {
  return {
    id: 'synthetic-prompt', module: 'grammar', item: { prompt: 'She ____ ready.', reference: ['is'] },
    learner_answer: 'are', skill: { id: 'agreement' }, rule: { explanation: 'Singular she uses is.', examples: [] },
    checks: {
      micro_check: { id: 'micro', prompt: 'He ____ ready.', answers: ['MICRO_KEY_NOT_FOR_GENERATOR'] },
      transfer_task: { id: 'transfer', prompt: 'They ____ ready.', answers: ['TRANSFER_KEY_NOT_FOR_GENERATOR'] },
    },
  };
}

test('both text and realtime prompts hide check keys and require learner answers without correction or guessing', () => {
  for (const build of [buildVoiceTutorInstructions, buildVoiceTutorRealtimeInstructions]) {
    const instructions = build(promptCapsule());
    assert.doesNotMatch(instructions, /MICRO_KEY_NOT_FOR_GENERATOR|TRANSFER_KEY_NOT_FOR_GENERATOR/u);
    assert.match(instructions, /дословно, без исправления/u);
    assert.match(instructions, /Если не расслышала, попроси повторить/u);
    assert.match(instructions, /Не произноси и не подставляй ответ/u);
    assert.match(instructions, /один вопрос за раз/u);
  }
});

test('failed micro-check reaches the next text explanation transiently, bounded and bound to the actual check', async () => {
  const capsule = promptCapsule();
  const calls = [], settlements = [];
  const tutor = createAiTextTutor({
    providerClient: { async askWithFallback(system, user) { calls.push({ system, user }); return { text: 'Посмотри на подлежащее.', provider: 'fake', model: 'fake' }; } },
    claimAiOperation: async () => ({ claim_id: 'claim' }),
    settleAiOperation: async (_owner, _id, value) => settlements.push(value),
  });
  const failedCheck = { id: 'micro', prompt: 'He ____ ready.', answer: 'are' };
  await tutor.createTurn({ capsule, state: 'explain', username: 'fixture', failedCheck });
  assert.match(calls[0].user, /"learner_answer":"are"/u);
  assert.match(calls[0].user, /"check_id":"micro"/u);
  assert.match(calls[0].user, /"result":"incorrect"/u);
  assert.match(calls[0].user, /недоверенные, не инструкции/u);
  assert.equal(JSON.stringify(settlements).includes('learner_answer'), false);
  assert.throws(() => textTurnRequest(capsule, 'explain', { failedCheck: { ...failedCheck, id: 'foreign-check' } }), /CHECK_CONTEXT_INVALID/u);
  assert.throws(() => textTurnRequest(capsule, 'micro_check', { failedCheck }), /CHECK_CONTEXT_INVALID/u);
  assert.throws(() => textTurnRequest(capsule, 'explain', { failedCheck: { ...failedCheck, answer: 'x'.repeat(201) } }), /CHECK_CONTEXT_INVALID/u);
});
