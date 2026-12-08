import assert from 'node:assert/strict';
import test from 'node:test';
import { getCatalog, gradeLearningAnswer } from '../writing-learning/catalog.js';
import { createLearningState, learningSessionDto, sourceContext, transitionLearningState } from '../writing-learning/domain.js';

test('teacherless feedback preserves the complete authored correct and incorrect grading contracts', () => {
  const catalog = getCatalog();
  for (const task of [...catalog.practice, ...catalog.initial, ...catalog.delayed]) {
    for (const [outcome, answers, title] of [
      ['correct', task.answers, 'Приём применён'],
      ['incorrect', task.wrong, 'Проверь порядок слов'],
    ]) {
      for (const answer of answers) {
        assert.deepEqual(gradeLearningAnswer(task, answer), {
          outcome, title, explanation: task.explanation, correctAnswer: task.answers[0],
        }, `${task.id}: ${answer}`);
      }
    }
  }
});

test('an unlisted valid direct question stays uncertain and offers a self-guided next step', () => {
  const task = getCatalog().initial.find((item) => item.id === 'control-colour');
  const feedback = gradeLearningAnswer(task, "What is your jacket's colour?");
  assert.deepEqual(Object.keys(feedback).sort(), ['correctAnswer', 'explanation', 'outcome', 'title']);
  assert.equal(feedback.outcome, 'uncertain');
  assert.equal(feedback.title, 'Нужна дополнительная проверка формулировки');
  assert.equal(feedback.correctAnswer, task.answers[0]);
  assert.match(feedback.explanation, /не можем подтвердить его правильность/u);
  assert.match(feedback.explanation, /не объявляем его ошибкой и не засчитываем освоение автоматически/u);
  assert.match(feedback.explanation, /Сравни смысл и порядок слов с показанным вариантом/u);
  assert.match(feedback.explanation, /другую формулировку для следующего ответа/u);
  assert.doesNotMatch(feedback.explanation, /преподавател|учител/u);
});

test('uncertain practice feedback provides the comparison answer and permits the offered next step', () => {
  const now = Date.UTC(2026, 9, 8, 12);
  const source = sourceContext({ id: 21, status: 'completed', task_type: 'writing_37',
    source_task_ref: 'builtin:writing_37:21', answer: 'How old your dog is?',
    review: { errors: [{ kind: 'err', wrong: 'How old your dog is?', right: 'How old is your dog?' }] } });
  let run = { state: createLearningState({ id: '00000000-0000-4000-8000-000000000001', source, now }), evidence: {} };
  const advance = (type, answer, eventId) => transitionLearningState(run.state, {
    eventId, expectedRevision: run.state.revision, type, ...(answer === undefined ? {} : { answer }),
  }, { now, evidence: run.evidence });
  run = advance('continue', undefined, '00000000-0000-4000-8000-000000000002');
  run = advance('answer', "Where's your classroom?", '00000000-0000-4000-8000-000000000003');
  const dto = learningSessionDto(run.state, { now, evidence: run.evidence });
  assert.equal(dto.feedback.outcome, 'uncertain');
  assert.equal(dto.feedback.correctAnswer, 'Where is your classroom?');
  assert.match(dto.feedback.explanation, /показанным вариантом/u);
  assert.equal(dto.canContinue, true);
  run = advance('continue', undefined, '00000000-0000-4000-8000-000000000004');
  const next = learningSessionDto(run.state, { now, evidence: run.evidence });
  assert.equal(next.phase, 'practice');
  assert.equal(next.currentItem.id, 'practice-feeling');
  assert.equal(next.feedback, null);
});
