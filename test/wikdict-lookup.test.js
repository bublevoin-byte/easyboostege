import test from 'node:test';
import assert from 'node:assert/strict';
import {lookupWikdict,lookupWikdictForm,wikdictMetadata} from '../services/wikdict-lookup.js';

test('the redistributable WikDict subset includes broad words and separate common senses', () => {
  assert.ok(wikdictMetadata.entries >= 60_000);
  assert.equal(wikdictMetadata.license, 'CC-BY-SA-4.0');
  assert.match(lookupWikdict('book').tr, /книга/u);
  assert.match(lookupWikdict('book').tr, /бронировать/u);
  assert.match(lookupWikdict('bank').tr, /банк/u);
  assert.match(lookupWikdict('bank').tr, /берег/u);
  assert.match(lookupWikdict('take off').tr, /взлетать/u);
  assert.equal(lookupWikdict('not-a-real-headword-xyz'), null);
  assert.match(lookupWikdictForm('boils').tr,/форма слова boil:.*кипеть/u);
  assert.match(lookupWikdictForm('went').tr,/форма слова go:.*ходить/u);
});

test('wiki markup is removed before a translation reaches a learner', () => {
  const hedge=lookupWikdict('hedge');
  assert.match(hedge.tr, /живая изгородь/u);
  assert.doesNotMatch(hedge.tr, /[\[\]<>]/u);
  assert.ok(hedge.tr.length<=160);
});
