// Isolated transport candidate. Importing this module sends no request.
// Durable claims, budgets, owner checks and raw-result persistence belong to the worker.
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu;
const internalError=Symbol('deferred-internal-error');
const issue=(code,providerDispatch='not_dispatched',httpStatus=null)=>Object.assign(new Error(code),{code,providerDispatch,httpStatus,[internalError]:true});
// Only documented request/admission rejections prove this POST was not accepted.
// A definitive HTTP response alone (notably 5xx) does not prove that. This says
// nothing about a provider's billing policy: accounting must retain its reserve.
// https://docs.x.ai/developers/debugging
const createRejectionStatuses=new Set([400,401,403,404,405,415,422,429]);
const localCreateFailures=new Set(['DEFERRED_CHAT_BODY_INVALID','DEFERRED_IDEMPOTENCY_INVALID']);
export function classifyDeferredCreateFailure(error) {
  if(error?.[internalError]!==true)return null;
  if(error.providerDispatch==='not_dispatched'&&localCreateFailures.has(error.code)&&error.httpStatus===null) {
    return {code:error.code,httpStatus:null};
  }
  if(error.providerDispatch==='definitive_response'&&error.code==='DEFERRED_CREATE_REJECTED'
    &&createRejectionStatuses.has(error.httpStatus))return {code:'DEFERRED_CREATE_REJECTED_HTTP_'+error.httpStatus,httpStatus:error.httpStatus};
  return null;
}
export function createXaiDeferredClient({apiKey,fetchImpl=globalThis.fetch,timeoutMs=30000,maxBodyBytes=262144}={}) {
  if(typeof apiKey!=='string'||!apiKey||typeof fetchImpl!=='function')throw issue('AI_NOT_CONFIGURED');
  if(!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>90000
    ||!Number.isInteger(maxBodyBytes)||maxBodyBytes<256||maxBodyBytes>1048576)throw issue('DEFERRED_LIMITS_INVALID');
  async function request(method,route,body,key){
    const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),timeoutMs);
    let dispatched=false;
    try{
      const headers={Authorization:'Bearer '+apiKey};
      if(method==='POST'){headers['Content-Type']='application/json';headers['Idempotency-Key']=key;}
      dispatched=true;
      const response=await fetchImpl('https://api.x.ai'+route,{method,headers,signal:controller.signal,redirect:'manual',
        ...(method==='POST'?{body:JSON.stringify(body)}:{})});
      if(response.status===202&&method==='GET'){
        // xAI specifies an empty pending body. It is not a JSON completion or a new inference.
        return {kind:'pending',httpStatus:202};
      }
      if(!response.ok){
        // A deferred GET rejection cannot prove whether a prior retrieval consumed the result.
        throw issue(method==='GET'?'DEFERRED_RESULT_UNAVAILABLE':'DEFERRED_CREATE_REJECTED',
          method==='GET'?'possibly_dispatched':'definitive_response',response.status);
      }
      if(response.status!==200)throw issue('DEFERRED_RESPONSE_INVALID','possibly_dispatched',response.status);
      // Bound streaming bytes before allocating/parsing provider text; never log the raw body.
      const reader=response.body?.getReader();if(!reader)throw issue('DEFERRED_BODY_UNREADABLE','possibly_dispatched',200);
      const chunks=[];let bytes=0;
      while(true){const part=await reader.read();if(part.done)break;bytes+=part.value.byteLength;
        if(bytes>maxBodyBytes){await reader.cancel();throw issue('DEFERRED_BODY_TOO_LARGE','possibly_dispatched',200);}
        chunks.push(part.value);}
      const joined=new Uint8Array(bytes);let offset=0;for(const chunk of chunks){joined.set(chunk,offset);offset+=chunk.byteLength;}
      const raw=new TextDecoder('utf-8',{fatal:true}).decode(joined);
      if(method==='GET')return {kind:'completed',httpStatus:200,raw}; // Persist BEFORE JSON parsing or repair.
      let ack;try{ack=JSON.parse(raw);}catch{throw issue('DEFERRED_ACK_INVALID','possibly_dispatched',200);}
      if(!ack||typeof ack.request_id!=='string'||!uuid.test(ack.request_id))throw issue('DEFERRED_ACK_INVALID','possibly_dispatched',200);
      return {kind:'accepted',httpStatus:200,requestId:ack.request_id};
    }catch(error){
      if(error?.[internalError]===true)throw error;
      throw issue(controller.signal.aborted?'DEFERRED_TRANSPORT_TIMEOUT':'DEFERRED_TRANSPORT_LOST',
        dispatched?'possibly_dispatched':'not_dispatched');
    }finally{clearTimeout(timer);}
  }
  return {
    async create(chatBody,idempotencyKey){
      if(!chatBody||typeof chatBody!=='object'||Array.isArray(chatBody)||!Array.isArray(chatBody.messages)
        ||typeof chatBody.model!=='string'||!chatBody.model
        ||Object.hasOwn(chatBody,'deferred')||Object.hasOwn(chatBody,'background'))throw issue('DEFERRED_CHAT_BODY_INVALID');
      if(typeof idempotencyKey!=='string'||!/^writing:[a-zA-Z0-9._:-]{1,192}$/u.test(idempotencyKey))throw issue('DEFERRED_IDEMPOTENCY_INVALID');
      return request('POST','/v1/chat/completions',{...chatBody,deferred:true},idempotencyKey);
    },
    async retrieve(requestId){
      if(typeof requestId!=='string'||!uuid.test(requestId))throw issue('DEFERRED_REQUEST_ID_INVALID');
      return request('GET','/v1/chat/deferred-completion/'+requestId);
    },
  };
}
