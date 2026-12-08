import assert from 'node:assert/strict';
import test from 'node:test';
import {savePracticeVocabularyCard} from '../public/vocabulary-personal-practice.js';
import {mergePersonalVocabularyCard,normalizePersonalVocabularyCards,upsertReadingVocabularyCard} from '../public/vocabulary-domain.js';
import {personalVocabularyCardsSchema} from '../validation/personal-words.js';

const item={w:'to achieve',tr:'достигать',p:'v',t:2,ex:'We can achieve our goals.'};
test('practice word retains honest source through server validation and local reload',()=>{
  const cards=savePracticeVocabularyCard([],item,{now:1000});
  const saved=personalVocabularyCardsSchema.parse(cards);
  const restored=normalizePersonalVocabularyCards(JSON.parse(JSON.stringify(saved)),{now:2000});
  assert.deepEqual(restored,cards);
  assert.deepEqual(cards[0].contexts,[{source:'practice',text:item.ex,catalogWord:'achieve',catalogProvenance:'core'}]);
  assert.equal(cards[0].provenance,'personal');
  assert.deepEqual(savePracticeVocabularyCard(restored,{...item,w:'ACHIEVE'},{now:3000}),cards);
  assert.ok(!('mastery' in cards[0])&&!('srs' in cards[0]));
});
test('adding an already saved Reading word preserves its exact context and timestamp',()=>{
  const cards=upsertReadingVocabularyCard([],{word:'achieve',translation:item.tr,context:{source:'reading',readingProvenance:'technical',text:item.ex}},{now:1000});
  assert.deepEqual(savePracticeVocabularyCard(cards,item,{now:2000}),cards);
  assert.doesNotThrow(()=>personalVocabularyCardsSchema.parse(cards));
});
test('practice context cannot claim another word or unsupported source fields',()=>{
  const cards=savePracticeVocabularyCard([],item,{now:1000});
  assert.equal(personalVocabularyCardsSchema.safeParse([{...cards[0],contexts:[{...cards[0].contexts[0],catalogWord:'other'}]}]).success,false);
  assert.equal(personalVocabularyCardsSchema.safeParse([{...cards[0],contexts:[{...cards[0].contexts[0],readingSetId:'invented'}]}]).success,false);
  assert.throws(()=>savePracticeVocabularyCard([],{...item,provenance:'unknown'}),TypeError);
});
test('reading cannot add a 501st personal card and displace an existing word',()=>{
  const cards=Array.from({length:500},(_,index)=>mergePersonalVocabularyCard(null,{
    word:`saved${index}`,translation:`слово ${index}`,
    context:{text:`Saved word ${index}.`,source:'reading',readingProvenance:'technical'},
  },{now:1000+index}));
  assert.throws(()=>upsertReadingVocabularyCard(cards,{
    word:'aardvark',translation:'трубкозуб',
    context:{text:'An aardvark is an animal.',source:'reading',readingProvenance:'technical'},
  },{now:5000}),/PERSONAL_WORDS_FULL/u);
  assert.equal(cards.length,500);
  assert.equal(cards.some(card=>card.word==='saved499'),true);
});
