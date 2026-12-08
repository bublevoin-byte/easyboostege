import test from 'node:test';
import assert from 'node:assert/strict';
import core from '../shared/aisy-core-dictionary.json' with { type: 'json' };
import { lookupKnownWordForm } from '../services/basic-dictionary-forms.js';
import {lookupWikdictForm} from '../services/wikdict-lookup.js';

test('known inflections get a local lemma hint without a model call', () => {
  assert.match(lookupKnownWordForm('achieved', core.words).tr, /достигать/u);
  assert.match(lookupKnownWordForm('achievements', core.words).tr, /достижение/u);
  assert.match(lookupKnownWordForm('booking', core.words).tr, /бронировать/u);
  assert.equal(lookupKnownWordForm('unseenword', core.words), null);
});

test('inflection guesses do not turn an adjective into an unrelated noun', () => {
  assert.equal(lookupKnownWordForm('affordables', core.words), null);
  assert.equal(lookupKnownWordForm('abroads', core.words), null);
});

test('known short irregular verb bases remain available without short false guesses',()=>{
  for(const [word,base] of [['went','go'],['gone','go'],['goes','go'],['doing','do'],['being','be']])
    assert.match(lookupWikdictForm(word)?.tr||'',new RegExp(`^Возможная форма слова ${base}:`,'u'),word);
  assert.doesNotMatch(lookupWikdictForm('uses').tr,/слова us:/u);
  assert.doesNotMatch(lookupWikdictForm('lies').tr,/слова li:/u);
});
