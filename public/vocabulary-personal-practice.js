import {mergePersonalVocabularyCard,normalizePersonalVocabularyCards,normalizeVocabularyWord,personalVocabularyCardId} from './vocabulary-domain.js';

export function savePracticeVocabularyCard(cards, item, {now=Date.now()}={}) {
  const word=normalizeVocabularyWord(item?.w);
  const provenance=item?.provenance || (Number(item?.t)>0?'core':'generated');
  if(!word||!['core','generated'].includes(provenance)||!String(item?.tr||'').trim()) {
    throw new TypeError('Vocabulary item cannot create a practice card');
  }
  const current=normalizePersonalVocabularyCards(cards,{now});
  const id=personalVocabularyCardId(word),existing=current.find(card=>card.id===id);
  if(!existing&&current.length>=500)throw new RangeError('PERSONAL_WORDS_FULL');
  if(existing)return current;
  const card=mergePersonalVocabularyCard(null,{
    word,translation:item.tr,pronunciation:item.ipa||null,partOfSpeech:item.p||null,level:item.level||null,
    context:{source:'practice',text:String(item.ex||item.w).trim().slice(0,600),catalogWord:word,catalogProvenance:provenance},
  },{now});
  return current.concat(card).sort((a,b)=>a.id.localeCompare(b.id,'en'));
}
