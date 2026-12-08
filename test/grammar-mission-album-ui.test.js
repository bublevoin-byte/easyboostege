import assert from 'node:assert/strict';
import test from 'node:test';
import { renderGrammarMissionAlbum } from '../public/grammar-mission-album.js';

function element(tagName = 'div') {
  return {
    tagName, className: '', textContent: '', dataset: {}, children: [],
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = [...nodes]; },
    set innerHTML(_) { throw new Error('Album must not parse server text as HTML'); },
  };
}

function albumRoot() {
  const status = element('p');
  const list = element('ul');
  const root = element('section');
  root.querySelector = (selector) => ({ '#gm_album_status': status, '#gm_album_list': list })[selector];
  return { root, status, list };
}

function response(unlocks) {
  return { grammarAlbum: { version: 1, objectives: [{
    objectiveId: 'grammar.topic3.goal1', title: '<img src=x onerror=alert(1)>', unlocks,
  }] } };
}

test('album renders only server confirmed seals as text and clears them on owner change', () => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: element };
  try {
    const { root, status, list } = albumRoot();
    const unlocks = [
      { criterionId: 'grammar.objective.guided', unlockedAt: 1_000 },
      { criterionId: 'grammar.objective.recall_1', unlockedAt: 2_000 },
    ];
    assert.equal(renderGrammarMissionAlbum(root, { state: 'ready', rewards: response(unlocks) }), true);
    assert.equal(list.children.length, 1);
    assert.equal(list.children[0].children[0].textContent, '<img src=x onerror=alert(1)>');
    const marks = list.children[0].children[1].children;
    assert.equal(marks.length, 3);
    assert.match(marks[0].className, /is-earned/u);
    assert.doesNotMatch(marks[1].className, /is-earned/u);
    assert.match(marks[2].className, /is-earned/u);
    assert.equal(renderGrammarMissionAlbum(root, { state: 'owner_changed' }), true);
    assert.equal(list.children.length, 0);
    assert.match(status.textContent, /Аккаунт изменился/u);
  } finally { globalThis.document = previousDocument; }
});

test('album rejects unverified or unknown criteria and distinguishes empty, loading and unavailable', () => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: element };
  try {
    const { root, status, list } = albumRoot();
    assert.equal(renderGrammarMissionAlbum(root, { state: 'ready', rewards: response([
      { criterionId: 'grammar.objective.unknown', unlockedAt: 1_000 },
    ]) }), false);
    assert.equal(root.dataset.state, 'unavailable');
    assert.equal(list.children.length, 0);
    assert.equal(renderGrammarMissionAlbum(root, { state: 'ready', rewards: {
      grammarAlbum: { version: 1, objectives: [] },
    } }), true);
    assert.match(status.textContent, /после занятия/u);
    assert.equal(renderGrammarMissionAlbum(root, { state: 'loading' }), true);
    assert.match(status.textContent, /Проверяем/u);
    assert.equal(renderGrammarMissionAlbum(root, { state: 'offline' }), true);
    assert.match(status.textContent, /Нет сети/u);
    assert.equal(list.children.length, 0);
    assert.equal(renderGrammarMissionAlbum(root, { state: 'unavailable' }), true);
    assert.match(status.textContent, /Не удалось/u);
    assert.equal(renderGrammarMissionAlbum(root, { state: 'ready', rewards: {
      grammarAlbum: { version: 2, objectives: [] },
    } }), false);
  } finally { globalThis.document = previousDocument; }
});
