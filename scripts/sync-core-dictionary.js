import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { normalizeVocabularyWord } from '../public/vocabulary-domain.js';
import {VOCABULARY_CORE_CORRECTIONS} from '../public/vocabulary-core-corrections.js';

const project = fileURLToPath(new URL('..', import.meta.url));
const source = await fs.readFile(path.join(project, 'public/app.js'), 'utf8');
const start = source.indexOf('const EGE_WORDS=[');
const end = source.indexOf('\ndecorateCoreVocabulary(EGE_WORDS);', start);
if (start < 0 || end < 0) throw new Error('Could not locate the reviewed core word bank');
const sandbox = {};
vm.runInNewContext(`${source.slice(start, end)}\nglobalThis.words=EGE_WORDS`, sandbox,
  { timeout: 1_000, filename: 'public/app.js:core-vocabulary' });
const byWord = new Map();
for (const item of sandbox.words) {
  const word = normalizeVocabularyWord(item.w);
  const translation=VOCABULARY_CORE_CORRECTIONS[word]?.tr||item.tr;
  if (!word || !String(translation || '').trim()) throw new Error('Invalid core dictionary entry');
  const entries = byWord.get(word) || [];
  if (!entries.some((entry) => entry.tr === translation && entry.partOfSpeech === item.p)) {
    entries.push({ tr: String(translation), partOfSpeech: String(item.p || '') });
  }
  byWord.set(word, entries);
}
const dictionary = {
  source: 'aisy-core-v2',
  words: Object.fromEntries([...byWord].sort(([left], [right]) => left.localeCompare(right, 'en'))),
};
const target = path.join(project, 'shared/aisy-core-dictionary.json');
const expected = `${JSON.stringify(dictionary, null, 2)}\n`;
if (process.argv.includes('--check')) {
  const current = await fs.readFile(target, 'utf8').catch(() => '');
  if (current !== expected) throw new Error('Core dictionary is out of sync; run node scripts/sync-core-dictionary.js');
  process.stdout.write(`Core dictionary is current: ${byWord.size} entries.\n`);
} else {
  await fs.writeFile(target, expected, 'utf8');
  process.stdout.write(`Core dictionary written: ${byWord.size} entries.\n`);
}
