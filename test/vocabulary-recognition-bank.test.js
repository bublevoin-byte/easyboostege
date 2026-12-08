import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import { buildVocabularyRecognitionOptions, gradeVocabularyAnswer } from '../public/vocabulary-domain.js';

const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const start = app.indexOf('const EGE_WORDS=[');
const end = app.indexOf('\ndecorateCoreVocabulary(EGE_WORDS);', start);
assert.ok(start >= 0 && end > start, 'the original catalog must remain the test input');
const context = {};
vm.runInNewContext(`${app.slice(start, end)}\nglobalThis.catalog=EGE_WORDS;`, context);
const catalog = Array.from(context.catalog, (item) => ({ ...item }));
const grammar = (item) => ['v', 'ph', 'id'].includes(item.p) ? 'v' : item.p;

test('real 299-word bank has diverse, stable, unbiased recognition across fixed attempt seeds', () => {
  assert.equal(catalog.length, 299);
  const positionsAcrossSeeds = new Map();
  for (const seed of ['first-session', 'second-session', 1, 42, 20260915]) {
    const positions = [0, 0, 0, 0];
    const prefixes = new Map();
    for (const target of catalog) {
      const choices = buildVocabularyRecognitionOptions(catalog, target, { seed });
      assert.equal(choices.length, 4, target.w);
      assert.equal(new Set(choices).size, 4, target.w);
      assert.equal(choices.filter((choice) => choice === target.tr).length, 1, target.w);
      assert.deepEqual(buildVocabularyRecognitionOptions(catalog, target, { seed }), choices);
      assert.deepEqual(buildVocabularyRecognitionOptions([...catalog].reverse(), target, { seed }), choices);
      const position = choices.indexOf(target.tr);
      positions[position] += 1;
      const seenPositions = positionsAcrossSeeds.get(target.w) || new Set();
      seenPositions.add(position);
      positionsAcrossSeeds.set(target.w, seenPositions);
      const prefix = JSON.stringify(choices.slice(0, 3));
      prefixes.set(prefix, (prefixes.get(prefix) || 0) + 1);
      for (const choice of choices) {
        assert.equal(gradeVocabularyAnswer({ mode: 'receptive_meaning', answer: choice,
          acceptedAnswers: [target.tr] }).outcome, choice === target.tr ? 'correct' : 'incorrect');
      }
    }
    assert.ok(positions.every((count) => count >= 40 && count <= 110), `${seed}: ${positions}`);
    assert.ok(Math.max(...prefixes.values()) < 15, `${seed}: repeated distractors`);
  }
  assert.ok([...positionsAcrossSeeds.values()].filter((positions) => positions.size > 1).length > 280);
});

test('bank distractors prefer compatible grammar and same topic, excluding alternate translations', () => {
  for (const target of catalog.filter((item) => item.p !== 'adv')) {
    const choices = buildVocabularyRecognitionOptions(catalog, target, { seed: 'semantic-sample' });
    for (const choice of choices.filter((value) => value !== target.tr)) {
      assert.ok(catalog.some((item) => item.tr === choice && grammar(item) === grammar(target)),
        `${target.w}: ${choice} must have a compatible part of speech`);
    }
  }
  const target = catalog.find((item) => item.w === 'achievement');
  const choices = buildVocabularyRecognitionOptions(catalog, target, { seed: 'semantic-sample' });
  assert.ok(choices.every((choice) => catalog.some((item) => item.tr === choice && item.t === target.t && item.p === 'n')));
  for (const word of ['to argue', 'salary', 'to convince', 'to take care of']) {
    const item = catalog.find((entry) => entry.w === word);
    const forbidden = { 'to argue': ['ссориться'], salary: ['заработная плата (почасовая)'],
      'to convince': ['уговаривать'], 'to take care of': ['присматривать за'] }[word];
    for (let seed = 0; seed < 20; seed += 1) {
      assert.ok(buildVocabularyRecognitionOptions(catalog, item, { seed })
        .every((choice) => !forbidden.includes(choice)), `${word}: ambiguous alternate meaning`);
    }
  }
});

test('abroad uses reviewed adverbial choices when the bank has no grammatical peers', () => {
  const target = catalog.find((item) => item.w === 'abroad');
  const reviewed = ['за границей', 'внутри страны', 'поблизости', 'в помещении'].sort();
  const positions = new Set();
  for (const seed of ['personal-word-session', 'semantic-sample', 1, 42, 20260915]) {
    const choices = buildVocabularyRecognitionOptions(catalog, target, { seed });
    assert.deepEqual([...choices].sort(), reviewed);
    assert.deepEqual(buildVocabularyRecognitionOptions(catalog, target, { seed }), choices);
    positions.add(choices.indexOf(target.tr));
  }
  assert.ok(positions.size > 1);
  const peers = [
    { w: 'locally', tr: 'на месте', p: 'adv', t: 4 },
    { w: 'outside', tr: 'снаружи', p: 'adv', t: 4 },
    { w: 'everywhere', tr: 'повсюду', p: 'adv', t: 4 },
  ];
  const fromCatalog = buildVocabularyRecognitionOptions(catalog.concat(peers), target);
  assert.deepEqual([...fromCatalog].sort(), [target.tr, ...peers.map((item) => item.tr)].sort(),
    'a sufficient real grammatical pool keeps the generic catalog selection');
});
