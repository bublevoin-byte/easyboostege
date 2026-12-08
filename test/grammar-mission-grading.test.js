import assert from 'node:assert/strict';
import test from 'node:test';

import { grade, normalizeGrammarMissionText } from '../public/grammar-mission-grading.js';
import { grammarMissionItemSchema } from '../validation/grammar-mission.js';

const catalogVersion = 'grammar-mission-pilot-v1';
// Synthetic approval exercises the grading boundary; it is not teacher approval of content.
const review = { machine: 'passed', independentLanguage: 'passed', status: 'approved', reviewedRevision: 1 };
const feedbackRu = { principle: 'Выбираем время по смыслу', contextClue: 'Время завершено',
  change: 'Используй форму прошедшего времени', workedSentence: 'We finished it yesterday.' };
const base = () => ({
  itemId: 'pilot.g.3.choice.1', itemRevision: 1, familyId: 'pilot.g.3.family.1',
  objectiveId: 'g3.finished_past_vs_present', topicId: 3, roleEligibility: ['initial'],
  responseKind: 'choice', taskKind: 'choice', promptRu: 'Выбери форму',
  instructionRu: 'Выбери один вариант', contextEn: 'We _____ it yesterday.',
  options: [{ optionId: 'option.past', textEn: 'finished' },
    { optionId: 'option.present', textEn: 'have finished' }],
  acceptedVariants: ['option.past'], correctOptionId: 'option.past',
  expectedIntention: 'finished_past', evidenceFacets: ['time_choice', 'verb_group_form'],
  inherentSupport: 'none', feedbackRu,
  knownWrongPatterns: [{ id: 'wrong.present', answer: 'option.present',
    diagnosticId: 'time_choice', feedbackRu: 'Здесь названо завершённое время.' }],
  normalizationPolicy: { terminalPunctuation: 'strict' }, review,
});
const slots = () => ({ ...base(), itemId: 'pilot.g.3.slots.1', taskKind: 'input',
  responseKind: 'slots', roleEligibility: ['guided'], contextEn: '_____ you ever _____ snowboarding?',
  segments: ['', ' you ever ', ' snowboarding?'],
  slots: [{ id: 'aux', labelRu: 'Вспомогательный', baseWord: 'HAVE', maxLength: 20 },
    { id: 'verb', labelRu: 'Смысловой', baseWord: 'TRY', maxLength: 20 }],
  acceptedVariants: [{ aux: 'Have', verb: 'tried' }, { aux: 'Did', verb: 'try' }],
  options: undefined, correctOptionId: undefined,
  knownWrongPatterns: [],
  feedbackRu: { ...feedbackRu, workedSentence: 'Have you ever tried snowboarding?' },
});
const sentence = () => ({ ...base(), itemId: 'pilot.g.3.sentence.1', taskKind: 'correction',
  responseKind: 'sentence', roleEligibility: ['guided'],
  contextEn: "We're not ready.", acceptedVariants: ["We're not ready.",
    'We are not ready.', "We aren't ready."], options: undefined, correctOptionId: undefined,
  normalizationPolicy: { terminalPunctuation: 'optional' },
  knownWrongPatterns: [{ id: 'wrong.tense', answer: 'We were not ready.',
    diagnosticId: 'tense_choice', feedbackRu: 'Здесь нужен настоящий момент.' }],
  feedbackRu: { ...feedbackRu, workedSentence: "We're not ready." },
});
function deepFreeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}
function catalog(item) {
  const content = deepFreeze(grammarMissionItemSchema.parse(item));
  return Object.freeze({ version: catalogVersion, resolveItem(reference) {
    return reference.itemId === content.itemId && reference.itemRevision === content.itemRevision
      ? content : null;
  } });
}
function ref(item) { return { catalogVersion, itemId: item.itemId, itemRevision: item.itemRevision }; }

test('a shared injected resolver grades stable choice IDs and refuses indexes or changed revisions', () => {
  const item = base();
  const source = catalog(item);
  const selected = { selectedOptionId: 'option.past' };
  const before = structuredClone(selected);
  const result = grade(ref(item), selected, { catalog: source });
  assert.equal(result.status, 'graded');
  assert.equal(result.correct, true);
  assert.equal(result.canonicalizedAnswer, 'option.past');
  assert.equal(result.feedback.workedSentenceEn, 'We finished it yesterday.');
  assert.deepEqual(result.facetEvidence, { time_choice: 'demonstrated', verb_group_form: 'demonstrated' });
  assert.deepEqual(selected, before, 'grading never changes the raw answer held for history');
  assert.equal(grade(ref(item), 0, { catalog: source }).status, 'invalid_response');
  assert.equal(grade(ref(item), { selectedOptionId: '0' }, { catalog: source }).status, 'invalid_response');
  assert.equal(grade({ ...ref(item), itemRevision: 2 }, selected, { catalog: source }).status, 'invalid_reference');
  assert.equal(grade({ ...ref(item), catalogVersion: 'other-catalog' }, selected, { catalog: source }).status,
    'invalid_reference');
});

test('an inconsistent or malformed injected item fails closed before any answer is credited', () => {
  const item = base();
  const selected = { selectedOptionId: 'option.present' };
  const injected = (content) => ({ version: catalogVersion, resolveItem: () => content });
  assert.equal(grade(ref(item), selected, { catalog: injected({ ...item,
    acceptedVariants: ['option.present'] }) }).status, 'invalid_reference');
  assert.equal(grade(ref(item), { selectedOptionId: 'option.past' }, { catalog: injected({ ...item,
    correctOptionId: 'option.present' }) }).status, 'invalid_reference');
  assert.equal(grade(ref(item), selected, { catalog: injected({ ...item,
    review: { ...review, status: 'draft' } }) }).status, 'invalid_reference');
  assert.equal(grade(ref(item), selected, { catalog: injected({ ...item,
    knownWrongPatterns: [null] }) }).status, 'invalid_reference');
  assert.equal(grade(ref(item), selected, { catalog: { version: catalogVersion,
    resolveItem: () => { throw new Error('missing revision'); } } }).status, 'invalid_reference');
});

test('a reserved property name cannot become a slot or receive false credit', () => {
  const item = slots();
  const malicious = { ...item,
    slots: [{ ...item.slots[0], id: '__proto__' }],
    segments: ['It is ', '.', ''],
    acceptedVariants: [JSON.parse('{"__proto__":"good","verb":"tried"}')],
  };
  const source = { version: catalogVersion, resolveItem: () => malicious };
  const result = grade(ref(item), JSON.parse('{"__proto__":"wrong","verb":"tried"}'),
    { catalog: source });
  assert.equal(result.status, 'invalid_reference');
  assert.equal(result.correct, false);
  assert.equal(result.canonicalizedAnswer, null);
});

test('choice feedback without a gap reports the selected full-sentence option', () => {
  const item = { ...base(), contextEn: 'Choose the sentence.',
    options: [{ optionId: 'option.past', textEn: 'We finished it yesterday.' },
      { optionId: 'option.present', textEn: 'We have finished it yesterday.' }] };
  const result = grade(ref(item), { selectedOptionId: 'option.past' }, { catalog: catalog(item) });
  assert.equal(result.correct, true);
  assert.equal(result.feedback.submittedSentenceEn, 'We finished it yesterday.');
  assert.equal(result.feedback.workedSentenceEn, 'We finished it yesterday.');
});

test('named slots accept only authored whole tuples and never synthesize a mixed alternative', () => {
  const item = slots();
  const source = catalog(item);
  const accepted = grade(ref(item), { aux: '  HAVE ', verb: 'Tried' }, { catalog: source });
  assert.equal(accepted.correct, true);
  assert.deepEqual(accepted.canonicalizedAnswer, { aux: 'have', verb: 'tried' });
  assert.equal(accepted.feedback.workedSentenceEn, 'HAVE you ever Tried snowboarding?');
  const mixed = grade(ref(item), { aux: 'Have', verb: 'try' }, { catalog: source });
  assert.equal(mixed.correct, false);
  assert.equal(mixed.diagnosis.status, 'unclassified');
  assert.equal(grade(ref(item), { aux: 'Have' }, { catalog: source }).status, 'invalid_response');
  assert.equal(grade(ref(item), { aux: 'Have', verb: 'tried', extra: 'x' }, { catalog: source }).status,
    'invalid_response');
  assert.equal(grade(ref(item), { aux: 'Have', verb: 'x'.repeat(101) }, { catalog: source }).status,
    'invalid_response');
});

test('only authored contractions are accepted and the learner alternative remains in feedback', () => {
  const item = sentence();
  const source = catalog(item);
  const alternative = "  We aren’t   READY!  ";
  const result = grade(ref(item), alternative, { catalog: source });
  assert.equal(result.correct, true);
  assert.equal(result.canonicalizedAnswer, "we aren't ready");
  assert.equal(result.feedback.workedSentenceEn, alternative.trim());
  assert.equal(grade(ref(item), 'We are ready.', { catalog: source }).correct, false,
    'normalization never erases negation');
  const narrower = catalog({ ...item, acceptedVariants: ["We're not ready."] });
  assert.equal(grade(ref(item), 'We are not ready.', { catalog: narrower }).correct, false,
    'a contraction is not expanded globally without an authored alternative');
  const strict = catalog({ ...item, normalizationPolicy: { terminalPunctuation: 'strict' } });
  assert.equal(grade(ref(item), "We're not ready", { catalog: strict }).correct, false);
  assert.equal(normalizeGrammarMissionText(' has, not had. ', { terminalPunctuation: 'strict' }),
    'has, not had.');
});

test('authored wrong patterns are exact; unknown and ambiguous near forms never gain credit', () => {
  const item = sentence();
  const source = catalog(item);
  const known = grade(ref(item), 'We were not ready.', { catalog: source });
  assert.equal(known.correct, false);
  assert.deepEqual(known.diagnosis, { status: 'known_error', diagnosticId: 'tense_choice',
    feedbackRu: 'Здесь нужен настоящий момент.' });
  assert.equal(known.explanationSource, 'authored_diagnostic');
  const typo = grade(ref(item), 'We are not raedy.', { catalog: source });
  assert.equal(typo.correct, false);
  assert.equal(typo.diagnosis.status, 'possible_typo');
  assert.equal(typo.explanationSource, 'possible_typo');
  assert.match(typo.feedback.changeRu, /не засчитан/u);
  const unknown = grade(ref(item), 'We is ready.', { catalog: source });
  assert.equal(unknown.correct, false);
  assert.equal(unknown.diagnosis.status, 'unclassified');
  assert.equal(unknown.diagnosis.diagnosticId, null);
  assert.match(unknown.feedback.changeRu, /не установлена/u);
  assert.equal(grade(ref(item), 'We had not ready.', { catalog: source }).diagnosis.status,
    'unclassified', 'has/had-like grammar changes are not called a typo');
});

test('inherent construction support cannot establish independent time choice', () => {
  const item = { ...sentence(), inherentSupport: 'construction_named' };
  const source = catalog(item);
  const result = grade(ref(item), "We're not ready.", { catalog: source });
  assert.equal(result.correct, true);
  assert.deepEqual(result.facetEvidence, { time_choice: 'not_established', verb_group_form: 'demonstrated' });
});

test('the browser-facing and server-facing imports evaluate the same immutable fixture identically', async () => {
  const browserImport = await import('../public/grammar-mission-grading.js?browser');
  const serverImport = await import('../public/grammar-mission-grading.js?server');
  const item = sentence();
  const source = catalog(item);
  const refValue = ref(item);
  const raw = "We aren't ready.";
  assert.deepEqual(browserImport.grade(refValue, raw, { catalog: source }),
    serverImport.grade(refValue, raw, { catalog: source }));
});
