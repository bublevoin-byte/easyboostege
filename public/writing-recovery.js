// Presentation recovery only: never settles provider work or awards plan completion.
const PREFIX='easyboost.writing-recovery.v1';
const CONTEXT_KEYS=['owner','ownerGeneration','sessionId','blockId','activityId','contentRef','executionClaim','expectedRevision','claimExpiresAt'];
const MAX_RECORDS=32;
function ownerOf(authority){return {owner:String(authority?.username||authority?.owner||''),ownerGeneration:Number(authority?.generation??authority?.ownerGeneration)}}
export function writingRecoveryKey(authority){const owner=ownerOf(authority);return owner.owner&&Number.isSafeInteger(owner.ownerGeneration)?PREFIX+':'+encodeURIComponent(owner.owner)+':'+owner.ownerGeneration:''}
export function writingTabSelectionKey(authority){const key=writingRecoveryKey(authority);return key?key+':selection':''}
function validSelection(value){return value===null||Boolean(value&&['standalone','parked'].includes(value.mode)
  &&/^d(?:37|38)_\d+$/u.test(String(value.draftKey||''))&&['writing_37','writing_38'].includes(value.taskType)
  &&typeof value.taskId==='string'&&value.taskId.length>0&&value.taskId.length<=240
  &&(value.mode!=='parked'||typeof value.recordId==='string'))}
export function readWritingTabSelection(storage,authority){
  const key=writingTabSelectionKey(authority);if(!key||!storage)return undefined;
  try{const raw=storage.getItem(key);if(!raw||raw.length>2000)return undefined;const value=JSON.parse(raw),owner=ownerOf(authority);
    return value?.version===1&&value.owner===owner.owner&&value.ownerGeneration===owner.ownerGeneration&&validSelection(value.selected)?value.selected:undefined;
  }catch(_){return undefined}
}
export function writeWritingTabSelection(storage,authority,selected){
  const key=writingTabSelectionKey(authority);if(!key||!storage||!validSelection(selected))return false;
  try{const raw=JSON.stringify({version:1,...ownerOf(authority),selected});storage.setItem(key,raw);return storage.getItem(key)===raw}catch(_){return false}
}
function failure(){return Object.assign(new Error('WRITING_RECOVERY_STORAGE_UNAVAILABLE'),{code:'WRITING_RECOVERY_STORAGE_UNAVAILABLE',status:0})}
function empty(authority){return {version:1,...ownerOf(authority),revision:0,records:[],detachedContext:null,selectedDraft:null}}
export function readWritingRecovery(storage,authority){
  const key=writingRecoveryKey(authority);if(!key)throw failure();
  const raw=storage.getItem(key);if(!raw)return empty(authority);
  const value=JSON.parse(raw),owner=ownerOf(authority);
  if(raw.length>1_000_000||value?.version!==1||value.owner!==owner.owner||value.ownerGeneration!==owner.ownerGeneration
    ||!Number.isSafeInteger(value.revision)||!Array.isArray(value.records)||value.records.length>MAX_RECORDS
    ||value.records.some(record=>typeof record?.id!=='string'||typeof record?.draftKey!=='string'||typeof record?.draft!=='string'
      ||!record.payload||typeof record.payload.taskId!=='string'||typeof record.payload.answer!=='string'))throw failure();
  return value;
}
export function writeWritingRecovery(storage,authority,value,expectedRevision){
  const previous=readWritingRecovery(storage,authority);
  if(previous.revision!==expectedRevision||value.owner!==previous.owner||value.ownerGeneration!==previous.ownerGeneration)throw failure();
  const next={...value,...ownerOf(authority),version:1,revision:previous.revision+1};
  const serialized=JSON.stringify(next);if(next.records.length>MAX_RECORDS||serialized.length>1_000_000)throw failure();
  const key=writingRecoveryKey(authority);storage.setItem(key,serialized);
  if(storage.getItem(key)!==serialized)throw failure();return next;
}
export function captureWritingContext(runtime){
  const active=runtime?.active;
  if(!active||active.module!=='writing'||typeof runtime.owner!=='string'||!Number.isSafeInteger(runtime.ownerGeneration)
    ||!active.sessionId||!active.blockId||!active.executionClaim||!Number.isInteger(active.expectedRevision))return null;
  return Object.fromEntries(CONTEXT_KEYS.map(key=>[key,key==='owner'||key==='ownerGeneration'?runtime[key]:active[key]]));
}
export function sameWritingContext(left,right){return Boolean(left&&right&&CONTEXT_KEYS.every(key=>left[key]===right[key]))}
export function writingCompletionContextMatches(context,runtime,now=Date.now()){
  return sameWritingContext(context,captureWritingContext(runtime))&&Number(context.claimExpiresAt)>now;
}
export function parkWritingRecovery(previous,{record,payload,draftKey,draft,detachedContext,nextDraft,id,now=Date.now()}){
  const identity=record?.key||record?.id||previous.records.find(item=>!item.key&&item.draftKey===draftKey)?.id||id;
  if(!identity||!payload?.taskId||typeof draft!=='string'||!draftKey)throw failure();
  const found=previous.records.find(item=>item.id===identity);
  if(found&&(found.payload.taskId!==payload.taskId||found.payload.taskType!==payload.taskType||found.payload.answer!==payload.answer))throw failure();
  const saved={...(found||{}),id:identity,key:record?.key||null,payload:{...payload},draftKey,draft,
    // Missing historical provenance is explicitly unknown; current plan is not inferred.
    adaptiveContext:found?found.adaptiveContext:record?.adaptiveContext??null,parkedAt:found?.parkedAt||now};
  const records=previous.records.filter(item=>item.id!==identity).concat(saved);
  if(records.length>MAX_RECORDS)throw failure();
  return {...previous,records,detachedContext:detachedContext||previous.detachedContext,selectedDraft:nextDraft};
}
export function writingRecoveryRecord(previous,key){return previous?.records?.find(record=>record.key===key)||null}
export function writingRecoverySelection(previous,record){
  if(!previous.records.some(item=>item.id===record?.id))throw failure();
  return {...previous,selectedDraft:{mode:'parked',recordId:record.id,draftKey:record.draftKey,taskType:record.payload.taskType,taskId:record.payload.taskId}};
}
