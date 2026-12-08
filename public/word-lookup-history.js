import { normalizeVocabularyWord } from './vocabulary-domain.js';

export function mergeWordLookupHistory(...lists) {
  const byKey = new Map();
  for (const candidate of lists.flat()) {
    if (!candidate || typeof candidate !== 'object') continue;
    const word = normalizeVocabularyWord(candidate.word),tr = String(candidate.tr || '').trim();
    const context = String(candidate.context || '').trim().slice(0, 300);
    const viewedAt = Number(candidate.viewedAt);
    if (!word || word.length > 120 || !tr || tr.length > 240
      || !Number.isSafeInteger(viewedAt) || viewedAt < 0 || viewedAt > 8_640_000_000_000) continue;
    const key = `${word}\u0000${context}`;
    const prior = byKey.get(key);
    if (!prior || prior.viewedAt <= viewedAt) byKey.set(key, { word, tr, context, viewedAt });
  }
  return [...byKey.values()].sort((left, right) => left.viewedAt - right.viewedAt)
    .slice(-100);
}
