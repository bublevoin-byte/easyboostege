import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeWordLookupHistory } from '../public/word-lookup-history.js';

test('a recent lookup survives merging a newer local view with server history', () => {
  const server = [{ word: 'RELIABLE', tr: 'надёжный', context: 'Is this website reliable?', viewedAt: 100 }];
  const local = [{ word: 'reliable', tr: 'надёжный', context: 'Is this website reliable?', viewedAt: 200 },
    { word: 'she', tr: 'она', context: 'She is reliable.', viewedAt: 300 }];
  assert.deepEqual(mergeWordLookupHistory(server, local), [
    { word: 'reliable', tr: 'надёжный', context: 'Is this website reliable?', viewedAt: 200 },
    { word: 'she', tr: 'она', context: 'She is reliable.', viewedAt: 300 },
  ]);
  assert.deepEqual(mergeWordLookupHistory(null, [{ word: '', tr: '', viewedAt: 1 }]), []);
});
