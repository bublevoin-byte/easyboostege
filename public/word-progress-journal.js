import {acknowledgeWordProgress,acknowledgeWordRewardChecks,enqueueWordProgress,
  mergeWordProgressOutboxes,readWordProgressOutbox,readWordRewardChecks} from './word-progress-outbox.js';
import {isWordProgressDominated} from '../shared/word-progress-order.js';

// Unique immutable writes avoid a shared read/modify/write race between tabs.
// ACK only edits records whose exact result has already reached the server.
export function createWordProgressJournal(storage,{newId=()=>globalThis.crypto?.randomUUID?.()
  ||`${Date.now()}-${Math.random().toString(36).slice(2)}`}={}){
  function prefix(authority){
    if(typeof authority?.owner!=='string'||!authority.owner||authority.owner.length>128
      ||!Number.isSafeInteger(authority.ownerGeneration)||authority.ownerGeneration<0)throw new Error('Invalid journal owner');
    return `easyboost.word-progress-journal.v1:${encodeURIComponent(authority.owner)}:g${authority.ownerGeneration}:`;
  }
  function keys(authority,kind='entry'){
    const start=prefix(authority)+kind+':';
    return Array.from({length:storage.length},(_,index)=>storage.key(index))
      .filter(key=>typeof key==='string'&&key.startsWith(start));
  }
  function append(authority,value,kind='entry'){
    if(keys(authority,kind).length>=5000)throw new Error('WORD_PROGRESS_JOURNAL_FULL');
    const key=prefix(authority)+kind+':'+newId();
    if(storage.getItem(key)!=null)throw new Error('WORD_PROGRESS_JOURNAL_COLLISION');
    const raw=JSON.stringify(value);storage.setItem(key,raw);return{key,raw};
  }
  function initialize(authority,fallback){
    const marker=prefix(authority)+'managed';
    if(storage.getItem(marker)==='1')return;
    let recovered=mergeWordProgressOutboxes(authority,fallback);
    for(const entry of readWordProgressOutbox(fallback,authority)){
      recovered=enqueueWordProgress(recovered,authority,entry.storageKey,entry.record,{word:entry.record.word});
      if(!recovered)throw new Error('WORD_PROGRESS_JOURNAL_FULL');
    }
    if(readWordProgressOutbox(recovered,authority).length||readWordRewardChecks(recovered,authority).length)append(authority,recovered);
    storage.setItem(marker,'1');
  }
  function read(authority){
    if(storage.getItem(prefix(authority)+'managed')!=='1')return null;
    const values=[];
    for(const key of keys(authority)){
      const raw=storage.getItem(key);if(raw==null)continue;
      values.push(JSON.parse(raw));
    }
    const outbox=mergeWordProgressOutboxes(authority,...values);
    if(!outbox)throw new Error('WORD_PROGRESS_JOURNAL_FULL');
    return outbox;
  }
  function acknowledge(authority,ack){
    const sent=Array.isArray(ack.entries)?ack.entries:[];
    for(const key of keys(authority)){
      const raw=storage.getItem(key);if(raw==null)continue;
      const value=JSON.parse(raw);
      const acknowledged=readWordProgressOutbox(value,authority).filter(entry=>sent.some(item=>
        item.record.word===entry.record.word&&(JSON.stringify(entry.record)===JSON.stringify(item.record)
          ||isWordProgressDominated(entry.record,item.record))));
      let remaining=acknowledgeWordProgress(value,authority,acknowledged);
      remaining=acknowledgeWordRewardChecks(remaining,authority,ack.rewardChecks);
      if(!readWordProgressOutbox(remaining,authority).length&&!readWordRewardChecks(remaining,authority).length)storage.removeItem(key);
      else if(JSON.stringify(remaining)!==raw)storage.setItem(key,JSON.stringify(remaining));
    }
  }
  function appendReadingCard(authority,edit){return append(authority,edit,'reading-card')}
  function readReadingCards(authority){
    return keys(authority,'reading-card').flatMap((key)=>{
      const raw=storage.getItem(key);
      if(raw===null)return [];
      try{return [{key,raw,edit:JSON.parse(raw)}]}catch(_){return []}
    });
  }
  function rollbackAppend(authority,written,kind='entry'){
    if(written?.key?.startsWith(prefix(authority)+kind+':')&&storage.getItem(written.key)===written.raw)
      storage.removeItem(written.key);
  }
  function acknowledgeReadingCards(authority,entries){
    for(const entry of entries)rollbackAppend(authority,entry,'reading-card');
  }
  function readPersonalWords(authority){
    try{
      const state=JSON.parse(storage.getItem(prefix(authority)+'personal-words'));
      return state&&Number.isSafeInteger(state.revision)&&state.revision>=1
        &&Array.isArray(state.personalWords)&&Array.isArray(state.personalWordTombstones)
        &&state.wstatus&&typeof state.wstatus==='object'&&!Array.isArray(state.wstatus)?state:null;
    }catch(_){return null}
  }
  function writePersonalWords(authority,state){
    storage.setItem(prefix(authority)+'personal-words',JSON.stringify(state));
    return true;
  }
  function clear(authority){
    for(const key of [...keys(authority),...keys(authority,'reading-card')])storage.removeItem(key);
    storage.removeItem(prefix(authority)+'managed');
    storage.removeItem(prefix(authority)+'personal-words');
    return true;
  }
  return Object.freeze({initialize,append,read,acknowledge,clear,rollbackAppend,
    appendReadingCard,readReadingCards,acknowledgeReadingCards,readPersonalWords,writePersonalWords});
}
