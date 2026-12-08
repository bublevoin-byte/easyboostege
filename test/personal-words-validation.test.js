import assert from 'node:assert/strict';
import test from 'node:test';

import { personalVocabularyCardsSchema } from '../validation/personal-words.js';
import { mergePersonalVocabularyCard } from '../public/vocabulary-domain.js';

function validCard(overrides = {}) {
  return {
    cardVersion: 1,
    id: 'personal:volunteer',
    canonicalWord: 'volunteer',
    word: 'volunteer',
    provenance: 'personal',
    meanings: ['волонтёр'],
    pronunciation: null,
    partOfSpeech: null,
    level: null,
    contexts: [{ text: 'They volunteer in other countries.', source: 'reading' }],
    createdAt: 1_000,
    updatedAt: 2_000,
    ...overrides,
  };
}

test('personal words persistence accepts only bounded canonical personal cards', () => {
  assert.equal(personalVocabularyCardsSchema.safeParse([validCard()]).success, true);
  assert.equal(personalVocabularyCardsSchema.safeParse([validCard({
    id: 'core:volunteer', provenance: 'core',
  })]).success, false);
  assert.equal(personalVocabularyCardsSchema.safeParse([validCard({
    id: 'personal:different',
  })]).success, false);
  assert.equal(personalVocabularyCardsSchema.safeParse([validCard({
    canonicalWord: 'Volunteer', word: 'Volunteer',
  })]).success, false);
  assert.equal(personalVocabularyCardsSchema.safeParse([validCard({
    contexts: Array.from({ length: 9 }, (_, index) => ({ text: `Context ${index}`, source: 'reading' })),
  })]).success, false);
  assert.equal(personalVocabularyCardsSchema.safeParse([validCard(), validCard()]).success, false);
});

test('a looked-up word can be saved, and matching text from reading does not make sync fail', () => {
  const lookup = mergePersonalVocabularyCard(null, {
    word: 'volunteer', translation: 'волонтёр',
    context: { text: 'They volunteer in other countries.', source: 'lookup', origin: 'listening' },
  }, { now: 1_000 });
  assert.equal(personalVocabularyCardsSchema.safeParse([lookup]).success, true);
  const reading = mergePersonalVocabularyCard(lookup, {
    word: 'volunteer', translation: 'работать волонтёром',
    context: { text: 'They volunteer in other countries.', source: 'reading' },
  }, { now: 2_000 });
  assert.equal(reading.contexts.length, 1);
  assert.equal(reading.contexts[0].source, 'reading');
  assert.equal(personalVocabularyCardsSchema.safeParse([reading]).success, true);
});
