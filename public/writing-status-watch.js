/* A bounded reader for one already-created writing attempt. It never dispatches work. */
export function createWritingStatusWatch({read,isCurrent,onResult,onStop,
  schedule=setTimeout,cancel=clearTimeout,maxReads=24,maxElapsedMs=300_000,now=Date.now}={}){
  let active=true,timer=null,controller=null,reads=0,networkFailures=0;
  const startedAt=now();
  function stop(reason){
    if(!active)return;
    active=false;cancel(timer);controller?.abort();controller=null;
    if(reason&&isCurrent())onStop?.(reason);
  }
  async function poll(){
    timer=null;
    if(!active||!isCurrent()){stop();return}
    if(reads>=maxReads||now()-startedAt>=maxElapsedMs){stop('limit');return}
    controller=new AbortController();reads++;
    let outcome;
    try{outcome=await read(controller.signal)}catch(error){outcome={kind:'unavailable',error}}
    controller=null;
    if(!active||!isCurrent()){stop();return}
    if(outcome?.kind==='complete'){
      // Settle before invoking UI: rendering the result may change the route generation.
      active=false;
      try{await onResult?.(outcome)}catch(error){if(isCurrent())onStop?.({kind:'stopped',error})}
      return;
    }
    if(outcome?.kind!=='pending'&&outcome?.kind!=='unavailable'){
      stop(outcome);return;
    }
    networkFailures=outcome.kind==='unavailable'?networkFailures+1:0;
    if(networkFailures>=3){stop(outcome);return}
    if(reads>=maxReads||now()-startedAt>=maxElapsedMs){stop('limit');return}
    timer=schedule(poll,Math.min(15_000,2_000*2**Math.min(reads,3)));
  }
  timer=schedule(poll,2_000);
  return {stop,active:()=>active};
}
