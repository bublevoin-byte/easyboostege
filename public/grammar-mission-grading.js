import { GRAMMAR_MISSION_LIMITS } from './grammar-mission-domain.js';
import { grammarMissionReviewEligible } from './grammar-mission-review-policy.js';

const FACETS = ['time_choice', 'verb_group_form'];
const EMPTY_FACETS = Object.freeze({ time_choice: 'not_established', verb_group_form: 'not_established' });
const STABLE_ID = /^[a-z][a-z0-9._:-]{0,127}$/u;
const SLOT_ID = /^[a-z][a-z0-9_]{0,31}$/u;

// The resolver is injected by the catalog. Validate the fields used for grading even if
// a caller bypasses the content schema; an inconsistent key must never award credit.
function validItem(item, ref) {
  if (!item || item.itemId !== ref.itemId || item.itemRevision !== ref.itemRevision
    || !grammarMissionReviewEligible(item, item.itemRevision, ref.catalogVersion)
    || !['choice', 'slots', 'sentence'].includes(item.responseKind)
    || !['none', 'construction_named', 'worked_answer'].includes(item.inherentSupport)
    || !['strict', 'optional'].includes(item.normalizationPolicy?.terminalPunctuation)
    || !Array.isArray(item.acceptedVariants) || !item.acceptedVariants.length
    || item.acceptedVariants.length > 16
    || !Array.isArray(item.evidenceFacets) || !item.evidenceFacets.length
    || item.evidenceFacets.some((facet) => typeof facet !== 'string' || !STABLE_ID.test(facet))
    || !Array.isArray(item.knownWrongPatterns) || item.knownWrongPatterns.length > 16
    || item.knownWrongPatterns.some((pattern) => !pattern || typeof pattern.answer !== 'string'
      || !pattern.answer || typeof pattern.diagnosticId !== 'string'
      || !pattern.diagnosticId || typeof pattern.feedbackRu !== 'string'
      || !pattern.feedbackRu)
    || !item.feedbackRu || ['principle', 'contextClue', 'change', 'workedSentence']
      .some((key) => typeof item.feedbackRu[key] !== 'string' || !item.feedbackRu[key])
    || typeof item.contextEn !== 'string') return false;
  if (item.responseKind === 'choice') {
    if (!Array.isArray(item.options) || item.options.length < 2 || item.options.length > 6
      || item.options.some((option) => !option || typeof option.optionId !== 'string'
        || !option.optionId || typeof option.textEn !== 'string')
      || new Set(item.options.map((option) => option.optionId)).size !== item.options.length
      || typeof item.correctOptionId !== 'string'
      || !item.options.some((option) => option.optionId === item.correctOptionId)
      || item.acceptedVariants.length !== 1
      || item.acceptedVariants[0] !== item.correctOptionId) return false;
  } else if (item.responseKind === 'slots') {
    if (!Array.isArray(item.slots) || !item.slots.length
      || item.slots.length > GRAMMAR_MISSION_LIMITS.slots
      || item.slots.some((slot) => !slot || typeof slot.id !== 'string' || !SLOT_ID.test(slot.id)
        || !Number.isSafeInteger(slot.maxLength) || slot.maxLength < 1
        || slot.maxLength > GRAMMAR_MISSION_LIMITS.slotCharacters)
      || new Set(item.slots.map((slot) => slot.id)).size !== item.slots.length
      || !Array.isArray(item.segments) || item.segments.length !== item.slots.length + 1
      || item.segments.some((segment) => typeof segment !== 'string')
      || item.acceptedVariants.some((variant) => !sameKeys(variant, item.slots)
        || item.slots.some((slot) => typeof variant[slot.id] !== 'string'
          || !variant[slot.id] || variant[slot.id].length > slot.maxLength))) return false;
  } else if (item.acceptedVariants.some((variant) => typeof variant !== 'string'
    || !variant || variant.length > GRAMMAR_MISSION_LIMITS.sentenceCharacters)) return false;
  return true;
}

export function normalizeGrammarMissionText(value, policy = {}) {
  if (typeof value !== 'string') return null;
  let text = value.replace(/[\u2018\u2019]/gu, "'").replace(/\s+/gu, ' ').trim().toLocaleLowerCase('en');
  if (policy.terminalPunctuation === 'optional') text = text.replace(/[.?!]$/u, '').trimEnd();
  return text;
}

function sameKeys(value, slots) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const keys = Object.keys(value).sort();
  const expected = slots.map((slot) => slot.id).sort();
  return keys.length === expected.length && keys.every((key, index) => key === expected[index]);
}

function normalizedSlots(value, item) {
  if (!sameKeys(value, item.slots || [])) return null;
  const normalized = {};
  for (const slot of item.slots) {
    const text = value[slot.id];
    if (typeof text !== 'string' || text.length > Math.min(slot.maxLength,
      GRAMMAR_MISSION_LIMITS.slotCharacters)) return null;
    normalized[slot.id] = normalizeGrammarMissionText(text, item.normalizationPolicy);
  }
  return normalized;
}

function renderedSlots(item, values) {
  return item.segments.reduce((text, segment, index) => text
    + (index ? String(values[item.slots[index - 1].id] || '').trim() : '') + segment, '')
    .replace(/\s+([,.?!;:])/gu, '$1').replace(/\s+/gu, ' ').trim();
}

function normalizedAnswer(item, answer) {
  if (item.responseKind === 'choice') {
    if (!answer || typeof answer !== 'object' || Array.isArray(answer)
      || Object.keys(answer).length !== 1 || typeof answer.selectedOptionId !== 'string'
      || !item.options.some((option) => option.optionId === answer.selectedOptionId)) return null;
    return answer.selectedOptionId;
  }
  if (item.responseKind === 'slots') return normalizedSlots(answer, item);
  if (typeof answer !== 'string' || answer.length > GRAMMAR_MISSION_LIMITS.sentenceCharacters) return null;
  return normalizeGrammarMissionText(answer, item.normalizationPolicy);
}

function matchesVariant(item, normalized, variant) {
  if (item.responseKind !== 'slots') {
    return normalized === (item.responseKind === 'choice' ? variant
      : normalizeGrammarMissionText(variant, item.normalizationPolicy));
  }
  const accepted = normalizedSlots(variant, item);
  return accepted && item.slots.every((slot) => accepted[slot.id] === normalized[slot.id]);
}

function submittedSentence(item, answer) {
  if (item.responseKind === 'choice') {
    const option = item.options.find((candidate) => candidate.optionId === answer.selectedOptionId);
    // Without a gap the option itself is the learner's selected full-sentence answer.
    return (item.contextEn.includes('_____')
      ? item.contextEn.replace('_____', option.textEn) : option.textEn).trim();
  }
  if (item.responseKind === 'slots') return renderedSlots(item, answer);
  return answer.trim();
}

function adjacentInternalTransposition(value, accepted) {
  if (value.length !== accepted.length || value.length < 5 || value === accepted) return false;
  const positions = [];
  for (let index = 0; index < value.length; index += 1) if (value[index] !== accepted[index]) positions.push(index);
  return positions.length === 2 && positions[1] === positions[0] + 1
    && positions[0] > 0 && positions[1] < value.length - 2
    && value[positions[0]] === accepted[positions[1]]
    && value[positions[1]] === accepted[positions[0]];
}

function possibleTypo(item, normalized) {
  if (item.responseKind === 'choice') return null;
  const candidates = [];
  for (const variant of item.acceptedVariants) {
    const accepted = item.responseKind === 'slots' ? normalizedSlots(variant, item)
      : normalizeGrammarMissionText(variant, item.normalizationPolicy);
    if (item.responseKind === 'slots') {
      const differences = item.slots.filter((slot) => normalized[slot.id] !== accepted[slot.id]);
      if (differences.length === 1 && adjacentInternalTransposition(normalized[differences[0].id],
        accepted[differences[0].id])) candidates.push(variant);
    } else {
      const words = normalized.split(' ');
      const acceptedWords = accepted.split(' ');
      if (words.length !== acceptedWords.length) continue;
      const differences = words.map((word, index) => index).filter((index) => words[index] !== acceptedWords[index]);
      if (differences.length === 1 && adjacentInternalTransposition(words[differences[0]],
        acceptedWords[differences[0]])) candidates.push(variant);
    }
  }
  return candidates.length === 1 ? candidates[0] : null;
}

function invalid(ref, code) {
  return { status: code, itemRef: ref, correct: false, canonicalizedAnswer: null,
    explanationSource: 'invalid', diagnosis: null, facetEvidence: { ...EMPTY_FACETS }, feedback: null };
}

export function grade(ref, answer, { catalog } = {}) {
  if (!ref || typeof ref.catalogVersion !== 'string' || !ref.catalogVersion
    || typeof ref.itemId !== 'string' || !ref.itemId
    || !Number.isSafeInteger(ref.itemRevision) || ref.itemRevision < 1
    || !catalog || catalog.version !== ref.catalogVersion
    || typeof catalog.resolveItem !== 'function') return invalid(ref, 'invalid_reference');
  let item;
  try { item = catalog.resolveItem(ref); } catch { return invalid(ref, 'invalid_reference'); }
  if (!validItem(item, ref)) return invalid(ref, 'invalid_reference');
  const normalized = normalizedAnswer(item, answer);
  if (normalized == null) return invalid(ref, 'invalid_response');
  const correct = item.acceptedVariants.some((variant) => matchesVariant(item, normalized, variant));
  const submitted = submittedSentence(item, answer);
  const normalizedSubmitted = normalizeGrammarMissionText(submitted, item.normalizationPolicy);
  const known = correct ? null : item.knownWrongPatterns.find((pattern) =>
    normalizeGrammarMissionText(pattern.answer, item.normalizationPolicy) === normalizedSubmitted
    || item.responseKind === 'choice' && pattern.answer === normalized);
  const typo = correct || known ? null : possibleTypo(item, normalized);
  const diagnosis = correct ? null : known
    ? { status: 'known_error', diagnosticId: known.diagnosticId, feedbackRu: known.feedbackRu }
    : typo ? { status: 'possible_typo', diagnosticId: null, nearVariant: typo }
      : { status: 'unclassified', diagnosticId: null };
  const facetEvidence = Object.fromEntries([...new Set([...FACETS, ...item.evidenceFacets])].map((facet) => [facet,
    correct && item.evidenceFacets.includes(facet)
      && (facet !== 'time_choice' || item.inherentSupport === 'none') ? 'demonstrated' : 'not_established']));
  return {
    status: 'graded', itemRef: ref, correct, canonicalizedAnswer: normalized,
    explanationSource: correct ? 'accepted_key' : known ? 'authored_diagnostic'
      : typo ? 'possible_typo' : 'generic',
    diagnosis, facetEvidence,
    feedback: {
      submittedSentenceEn: submitted,
      workedSentenceEn: correct ? submitted : item.feedbackRu.workedSentence,
      principleRu: item.feedbackRu.principle,
      contextClueRu: item.feedbackRu.contextClue,
      changeRu: correct ? item.feedbackRu.change : known ? known.feedbackRu
        : typo ? 'Похоже на опечатку. Проверь написание; ответ пока не засчитан.'
          : 'Конкретная причина пока не установлена. Сравни ответ с разобранным примером.',
    },
  };
}
