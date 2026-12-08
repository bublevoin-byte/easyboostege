// Editorial corrections for new sessions. The original EGE_WORDS remain intact
// so active snapshots created before this content revision can finish unchanged.
import {restoreVocabularySnapshot} from './vocabulary-runner.js';

export function shouldUseLegacyVocabularyCatalog(snapshot,owner,rawCatalog){
  return Boolean(snapshot&&snapshot.schemaVersion===1&&snapshot.phase!=='summary'
    &&restoreVocabularySnapshot(snapshot,{owner,catalog:rawCatalog}));
}

export const VOCABULARY_CORE_CORRECTIONS = Object.freeze({
  wage: { tr: 'заработная плата; оплата труда' },
  'take on': { tr: 'нанимать (людей); брать на себя (работу)' },
  'check in': { ex: 'Please check in two hours before your flight.' },
  board: { ex: 'We need to board the plane now.' },
  habitat: { ex: 'A forest is a habitat for bears.' },
  renewable: { ex: 'Wind is a renewable source of energy.' },
  'run out of': { tr: 'остаться без; исчерпать запас' },
  download: { ex: 'You can download the app for free.' },
  store: { ex: 'Cloud services store our photos.' },
  habit: { ex: 'I have a habit of reading at night.' },
  'be keen on': { ex: 'You can be keen on both music and sport.' },
});
