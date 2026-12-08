import assert from 'node:assert/strict';
import test from 'node:test';
import { englishTextHelpMarkup } from '../public/english-text-help.js';

const escapeHtml = (value) => String(value)
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;').replaceAll("'", '&#39;');

const ineligibleTexts = [
  ['long English token', 'UnbrokenStimulusToken'.repeat(8)],
  ['Cyrillic text', 'Прочитай условие: «Отдых & путешествия» <здесь>.'],
  ['no English words', '12345 < > & " 67890'],
];

for (const [label, text] of ineligibleTexts) {
  test(`hidden text helper does not duplicate ${label} without eligible words`, () => {
    assert.equal(englishTextHelpMarkup(text, escapeHtml, { visibleText: false }), '');
  });

  test(`visible text helper preserves escaped ${label} without eligible words`, () => {
    assert.equal(englishTextHelpMarkup(text, escapeHtml), escapeHtml(text));
    assert.equal(englishTextHelpMarkup(text, escapeHtml, { visibleText: true }), escapeHtml(text));
  });
}

test('hidden eligible text retains only the keyboard help entry point and word data', () => {
  const text = 'Please take care of your books.';
  const html = englishTextHelpMarkup(text, escapeHtml, { visibleText: false });
  assert.ok(html.startsWith('<button type="button" class="aisy-help-toggle" aria-expanded="false">'));
  assert.match(html, /class="aisy-help-choices"[^>]+ hidden><\/span>$/u);
  assert.ok(!html.includes('class="aisy-help-text"'));
  assert.ok(!html.includes(text));
  const words = JSON.parse(decodeURIComponent(html.match(/data-words="([^"]+)"/u)[1]));
  assert.deepEqual(words, ['Please', 'take care of', 'your', 'books']);
  assert.equal(englishTextHelpMarkup(text, escapeHtml, { visibleText: false, showToggle: false }), '');
});
