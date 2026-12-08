import {migrateVocabularyProgress} from '../public/vocabulary-domain.js';

export function rewardWordChecks(words){
  const unique=new Map();
  for(const raw of Array.isArray(words)?words:[]){
    const progress=migrateVocabularyProgress(raw);
    for(const dimension of ['spelling','context'])for(const check of progress.dimensions[dimension].checks||[]){
      const row={word:progress.word,dimension,sessionId:check.sessionId,at:check.at,
        contextId:check.contextId||null};
      unique.set(rewardCheckKey(row),row);
    }
  }
  return [...unique.values()];
}
export function rewardCheckKey(row){return JSON.stringify([row.word,row.dimension,row.sessionId])}

export function hasCompletedOralRecording(responses){
  if(!Array.isArray(responses))return false;
  if(responses.length!==4)return false;
  return responses.every((task,index)=>{
    const rows=Array.isArray(task.entries)?task.entries:[task];
    return rows.length===[1,4,5,1][index]&&rows.every(row=>row.status==='completed'&&Number(row.recordingDurationSeconds)>0);
  });
}
