// A bounded, local morphology layer for the existing Aisy vocabulary bank.
// It offers a lemma hint, not a context-specific translation or a reviewed sense.
const IRREGULAR = Object.freeze({
  went: 'go', gone: 'go', goes: 'go', going:'go', does: 'do', doing:'do', did:'do', done:'do',
  being:'be', been:'be', was:'be', were:'be', came: 'come', seen: 'see', saw: 'see', gave: 'give', given: 'give',
  took: 'take', taken: 'take', made: 'make', bought: 'buy', brought: 'bring', thought: 'think',
  found: 'find', kept: 'keep', left: 'leave', felt: 'feel', told: 'tell', wrote: 'write',
  written: 'write', spoke: 'speak', spoken: 'speak', chose: 'choose', chosen: 'choose',
  knew: 'know', known: 'know', grew: 'grow', grown: 'grow', began: 'begin', begun: 'begin',
  ran: 'run', eaten: 'eat', ate: 'eat', drank: 'drink', drunk: 'drink',
  children: 'child', people: 'person', men: 'man', women: 'woman', feet: 'foot', teeth: 'tooth',
  better: 'good', best: 'good', worse: 'bad', worst: 'bad',
});

export function candidateLemmas(word) {
  const candidates = [];
  if (Object.hasOwn(IRREGULAR,word)) candidates.push(IRREGULAR[word]);
  if (['lying','dying','tying'].includes(word)) return [{lying:'lie',dying:'die',tying:'tie'}[word]];
  if (word.length < 4) return candidates;
  if (word.endsWith('ies') && word.length > 4) candidates.push(word.slice(0, -3) + 'y');
  if (word.endsWith('ied') && word.length > 4) candidates.push(word.slice(0,-3)+'y');
  const suffix=word.endsWith('ing')?'ing':word.endsWith('ed')?'ed':null;
  if(suffix&&word.length>suffix.length+1){
    const stem=word.slice(0,-suffix.length);
    const doubled=/([b-df-hj-np-tv-z])\1$/u.test(stem);
    const shortCvc=/^[^aeiou]*[aeiou][^aeiouwxy]$/u.test(stem);
    if(doubled)candidates.push(stem,stem.slice(0,-1));
    else {
      // hop -> hopping/hopped, whereas hope -> hoping/hoped.
      if(!shortCvc)candidates.push(stem);
      candidates.push(stem+'e');
    }
  }
  if (word.endsWith('es')) {
    const simple=word.slice(0,-1),syllabic=word.slice(0,-2);
    if (/(?:ss|sh|ch|[xzo])es$/u.test(word)) candidates.push(syllabic,simple);
    else candidates.push(simple,syllabic);
  } else if (word.endsWith('s')) candidates.push(word.slice(0, -1));
  return [...new Set(candidates)].filter((candidate) => candidate !== word
    && (candidate.length >= 3 || Object.hasOwn(IRREGULAR,word)&&IRREGULAR[word]===candidate));
}

export function lookupKnownWordForm(word, coreWords) {
  const term = String(word || '').trim().toLocaleLowerCase('en');
  if (!/^[a-z][a-z'-]{2,79}$/u.test(term)) return null;
  for (const lemma of candidateLemmas(term)) {
    for (const key of [lemma, `to ${lemma}`]) {
      const entries = coreWords?.[key];
      if (!Array.isArray(entries) || !entries.length) continue;
      if (IRREGULAR[term] !== lemma && !entries.some((entry) => ['n', 'v', 'ph'].includes(entry.partOfSpeech))) continue;
      const meanings = [...new Set(entries.map((entry) => String(entry.tr || '').trim()).filter(Boolean))];
      if (meanings.length) return { lemma: key, tr: `Форма слова ${key}: ${meanings.join('; ').slice(0, 120)}` };
    }
  }
  return null;
}
