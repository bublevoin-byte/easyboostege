import assert from 'node:assert/strict';
import test from 'node:test';
import {composeVocabularySession} from '../public/vocabulary-domain.js';
import {createVocabularySnapshot} from '../public/vocabulary-runner.js';
import {VOCABULARY_CORE_CORRECTIONS,shouldUseLegacyVocabularyCatalog} from '../public/vocabulary-core-corrections.js';
import core from '../shared/aisy-core-dictionary.json' with {type:'json'};

test('every reviewed correction targets a shipped word and retains the target in its example',()=>{
  assert.equal(Object.keys(VOCABULARY_CORE_CORRECTIONS).length,11);
  for(const [word,correction] of Object.entries(VOCABULARY_CORE_CORRECTIONS)){
    assert.ok(core.words[word],word);
    if(correction.ex)assert.ok(correction.ex.toLowerCase().includes(word.replace(/^to /u,'')),word);
    if(correction.tr)assert.equal(core.words[word][0].tr,correction.tr);
  }
});

test('existing in-progress words keep their old answer and example until their session ends',()=>{
  const owner={username:'learner',generation:1};
  const raw=[{w:'wage',tr:'заработная плата (почасовая)',ex:'The minimum wage went up.'}];
  const corrected=[{...raw[0],...VOCABULARY_CORE_CORRECTIONS.wage}];
  const snapshot=createVocabularySnapshot({sessionId:'00000000-0000-4000-8000-000000000001',startedAt:Date.now(),
    queue:composeVocabularySession(raw)},{owner,catalog:raw});
  assert.ok(snapshot);
  snapshot.schemaVersion=1;delete snapshot.catalog;
  assert.equal(shouldUseLegacyVocabularyCatalog(snapshot,owner,raw),true);
  assert.equal(shouldUseLegacyVocabularyCatalog(snapshot,owner,corrected),false);
  assert.equal(shouldUseLegacyVocabularyCatalog({...snapshot,phase:'summary'},owner,raw),false);
  assert.equal(shouldUseLegacyVocabularyCatalog(snapshot,{username:'other',generation:1},raw),false);
});
