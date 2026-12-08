import {assertListeningAudioManifest} from './listening-audio-contract.js';

/*
 * Раньше этот файл читал apiGetBlob, lPlayBtn, SRV, TOKEN и LSLOW прямо из глобальной области,
 * куда их клал app.js. В модуле такой области нет, поэтому зависимости передаются явно.
 * Изменяемые значения (сессия, режим замедления) приходят функциями, а не копиями: обработчик
 * может переключить скорость уже после настройки, и озвучка обязана это увидеть.
 */
var TTS_CACHE={},TTS_PENDING=new Map(),TTS_CURRENT=null,TTS_SEQUENCE=0,TTS_ACTIVE_FINISH=null,TTS_LISTENING_MANIFEST=null,TTS_LISTENING_MANIFEST_PROMISE=null,TTS_PAUSED=false;
var WORD_SPEECH_ACTIVE=null,WORD_SPEECH_LISTENERS=new Set();
var WORD_SPEECH_STATE=Object.freeze({word:'',status:'idle',source:null,error:null,requestId:0});
var TTS_DEPS={
  apiGetBlob:function(){return Promise.reject(new Error('TTS is not configured'))},
  lPlayBtn:function(){},
  lStopFallback:function(){},
  lPauseFallback:function(){return false},
  lResumeFallback:function(){return false},
  lPlayRawFallback:function(){},
  wSpeakFallback:function(){},
  serverAvailable:function(){return false},
  slow:function(){return false},
  createAudio:function(url){return new Audio(url)},
  getSpeechSynthesis:function(){return globalThis.speechSynthesis||null},
  createSpeechUtterance:function(text){return new globalThis.SpeechSynthesisUtterance(text)},
  wordSpeechStartTimeoutMs:15000,
  wordSpeechStallTimeoutMs:5000,
  wordSpeechCompletionTimeoutMs:60000,
  ttsFetchTimeoutMs:12000,
  loadListeningManifest:function(){return Promise.reject(new Error('Listening audio manifest is not configured'))},
  listeningAudioStatus:function(){}
};

function configureTts(deps){if(deps&&Object.prototype.hasOwnProperty.call(deps,'loadListeningManifest')){
    TTS_LISTENING_MANIFEST=null;TTS_LISTENING_MANIFEST_PROMISE=null}
  Object.keys(deps||{}).forEach(function(key){TTS_DEPS[key]=deps[key]})}

function ttsAudioKey(text,voice,slow){return voice+'|'+(slow?1:0)+'|'+text}
function discardTtsAudio(key,url){if(!url||TTS_CACHE[key]!==url)return;
  delete TTS_CACHE[key];try{URL.revokeObjectURL(url)}catch(e){}}
function fetchTtsAudio(text,voice,slow,timeoutMs){
  var key=ttsAudioKey(text,voice,slow);
  if(TTS_CACHE[key])return Promise.resolve(TTS_CACHE[key]);
  if(TTS_PENDING.has(key))return TTS_PENDING.get(key).promise;
  var controller=new AbortController(),done=false,timer,resolvePending,rejectPending;
  var pending=new Promise(function(resolve,reject){resolvePending=resolve;rejectPending=reject});
  function settle(error,url){if(done)return;done=true;clearTimeout(timer);
    if(TTS_PENDING.get(key)===entry)TTS_PENDING.delete(key);
    if(error)rejectPending(error);else resolvePending(url)}
  var entry={promise:pending,cancel:function(){settle(new Error('TTS_FETCH_TIMEOUT'));controller.abort()}};
  TTS_PENDING.set(key,entry);
  if(timeoutMs>0){timer=setTimeout(entry.cancel,Math.max(1,Number(timeoutMs)));timer?.unref?.()}
  var response;try{response=TTS_DEPS.apiGetBlob('/api/v1/tts?text='+encodeURIComponent(text)+'&voice='+voice+(slow?'&slow=1':''),{signal:controller.signal})}
  catch(error){settle(error);return pending}
  Promise.resolve(response).then(function(blob){
    // An adapter may resolve even after abort. It must not replace a successful retry's cache.
    if(done)return;if(!blob.size)throw new Error('Empty TTS response');
    var url=URL.createObjectURL(blob);TTS_CACHE[key]=url;settle(null,url)
  }).catch(function(error){settle(error)});
  return pending}
function stopTtsAudio(){TTS_SEQUENCE++;TTS_PAUSED=false;if(WORD_SPEECH_ACTIVE)WORD_SPEECH_ACTIVE.cancel();if(TTS_CURRENT){try{TTS_CURRENT.pause()}catch(e){}TTS_CURRENT=null}
  if(TTS_ACTIVE_FINISH){var finish=TTS_ACTIVE_FINISH;TTS_ACTIVE_FINISH=null;finish(false)}}
function lStop(){stopTtsAudio();TTS_DEPS.lStopFallback();try{TTS_DEPS.lPlayBtn('')}catch(e){}}
function lPause(){if(TTS_PAUSED)return false;var paused=false;
  if(TTS_CURRENT){try{TTS_CURRENT.pause();paused=true}catch(e){}}
  if(!paused)try{paused=TTS_DEPS.lPauseFallback()===true}catch(e){}
  if(!paused)return false;TTS_PAUSED=true;try{TTS_DEPS.lPlayBtn('pause')}catch(e){}return true}
function lResume(){if(!TTS_PAUSED)return Promise.resolve(false);var resumed=false,result=Promise.resolve();
  if(TTS_CURRENT){resumed=true;try{result=Promise.resolve(TTS_CURRENT.play())}catch(error){result=Promise.reject(error)}}
  else try{resumed=TTS_DEPS.lResumeFallback()===true}catch(e){}
  if(!resumed){TTS_PAUSED=false;try{TTS_DEPS.lPlayBtn('error')}catch(e){}return Promise.resolve(false)}
  TTS_PAUSED=false;try{TTS_DEPS.lPlayBtn('play')}catch(e){}
  return result.then(function(){return true},function(){try{TTS_DEPS.lPlayBtn('error')}catch(e){}return false})}
function playbackCurrent(options){try{return typeof options?.isCurrent!=='function'||options.isCurrent()===true}catch(e){return false}}
function oncePlaybackStarted(options){
  var started=false;
  return {...options,
    shouldWaitForStart:function(){return !started&&(options.shouldWaitForStart?.()??options.waitForStart===true)},
    onStarted:function(){
      if(started||!playbackCurrent(options))return;
      started=true;
      return options.onStarted?.();
    }};
}
function installMediaStart(audio,sequence,options,fallback,{authorizeSound,denied}={}){
  function current(){return sequence===TTS_SEQUENCE&&TTS_CURRENT===audio&&playbackCurrent(options)}
  function showPlaying(){if(current()&&!audio.muted&&!audio.paused){
    try{TTS_DEPS.lPlayBtn('play')}catch(e){}
  }}
  if(!authorizeSound&&!options.shouldWaitForStart()){
    audio.onplaying=function(){if(current()){try{options.onStarted()}catch(e){}showPlaying()}};
    return;
  }
  // Decode the first segment silently. For synthesis, the counters and assistance must
  // already be saved when this transport can first emit sound.
  audio.muted=true;
  audio.onplaying=function(){
    if(!current())return;
    audio.pause();
    audio.onplaying=showPlaying;
    void Promise.resolve().then(authorizeSound||options.onStarted).then(function(approved){
      if(!current())return;
      if(approved!==true){denied?.();return}
      audio.currentTime=0;
      audio.muted=false;
      return audio.play();
    }).catch(fallback);
  };
}
function rawFallbackOptions(sequence,options){
  function current(){return sequence===TTS_SEQUENCE&&playbackCurrent(options)}
  return {isCurrent:current,
    onStarted:function(){if(current())return options.onStarted()},
    ...(options.authorizeSound?{startNative:function(start){return current()&&options.startNative?.(start)}}:{})};
}
function lPlayRaw(lines,options){
  options=oncePlaybackStarted(options||{});if(!playbackCurrent(options))return Promise.resolve(false);
  if(!TTS_DEPS.serverAvailable()){stopTtsAudio();TTS_DEPS.lStopFallback();var fallbackSequence=++TTS_SEQUENCE;
    return Promise.resolve(TTS_DEPS.lPlayRawFallback(lines,rawFallbackOptions(fallbackSequence,options))).then(function(result){
      if(!result&&fallbackSequence===TTS_SEQUENCE&&playbackCurrent(options))try{TTS_DEPS.lPlayBtn('error')}catch(e){}
      return Boolean(result)},function(){if(fallbackSequence===TTS_SEQUENCE&&playbackCurrent(options))try{TTS_DEPS.lPlayBtn('error')}catch(e){}return false})}
  stopTtsAudio();TTS_DEPS.lStopFallback();var requestSequence=++TTS_SEQUENCE;try{TTS_DEPS.lPlayBtn('load')}catch(e){}
  return new Promise(function(resolve){
    function settle(result){if(TTS_ACTIVE_FINISH===settle)TTS_ACTIVE_FINISH=null;resolve(Boolean(result))}
    var fallingBack=false;
    function fallbackAfterMediaFailure(){if(fallingBack)return;if(requestSequence!==TTS_SEQUENCE||!playbackCurrent(options)){settle(false);return}
      fallingBack=true;if(TTS_CURRENT){try{TTS_CURRENT.pause()}catch(e){}}TTS_CURRENT=null;
      Promise.resolve(TTS_DEPS.lPlayRawFallback(lines,rawFallbackOptions(requestSequence,options))).then(function(result){
        if(!result&&requestSequence===TTS_SEQUENCE&&playbackCurrent(options))try{TTS_DEPS.lPlayBtn('error')}catch(e){}settle(result)
      },function(){if(requestSequence===TTS_SEQUENCE&&playbackCurrent(options))try{TTS_DEPS.lPlayBtn('error')}catch(e){}settle(false)})}
    TTS_ACTIVE_FINISH=settle;
    Promise.all(lines.map(function(line){return fetchTtsAudio(line.t,line.s?'en-GB-SoniaNeural':'en-GB-RyanNeural',TTS_DEPS.slow())}))
      .then(function(urls){if(requestSequence!==TTS_SEQUENCE||!playbackCurrent(options)){settle(false);return}var index=0;(function playNext(){if(requestSequence!==TTS_SEQUENCE||!playbackCurrent(options)){settle(false);return}if(index>=urls.length){TTS_CURRENT=null;TTS_PAUSED=false;try{TTS_DEPS.lPlayBtn('')}catch(e){}settle(true);return}TTS_PAUSED=false;TTS_CURRENT=TTS_DEPS.createAudio(urls[index++]);
        var approval=index===1&&options.authorizeSound?{authorizeSound:options.authorizeSound,denied:function(){
          TTS_CURRENT=null;settle(false);try{TTS_DEPS.lPlayBtn('error')}catch(e){}
        }}:undefined;
        installMediaStart(TTS_CURRENT,requestSequence,options,fallbackAfterMediaFailure,approval);
        TTS_CURRENT.onended=playNext;TTS_CURRENT.onerror=fallbackAfterMediaFailure;Promise.resolve(TTS_CURRENT.play()).catch(fallbackAfterMediaFailure)})()})
      .catch(fallbackAfterMediaFailure);
  })}

function loadListeningManifest(){if(TTS_LISTENING_MANIFEST)return Promise.resolve(TTS_LISTENING_MANIFEST);
  if(!TTS_LISTENING_MANIFEST_PROMISE)TTS_LISTENING_MANIFEST_PROMISE=Promise.resolve().then(function(){return TTS_DEPS.loadListeningManifest()})
    .then(assertListeningAudioManifest).then(function(manifest){TTS_LISTENING_MANIFEST=manifest;return manifest})
    .catch(function(error){TTS_LISTENING_MANIFEST_PROMISE=null;throw error});
  return TTS_LISTENING_MANIFEST_PROMISE}
function listeningAssets(manifest,set,lineCount){if(!set||typeof set.id!=='string'||!Number.isSafeInteger(set.revision))return[];
  var assets=manifest.assets.filter(function(asset){return asset.setId===set.id&&asset.revision===set.revision})
    .sort(function(left,right){return left.segmentIndex-right.segmentIndex});
  if(assets.length!==lineCount||assets.some(function(asset,index){return asset.segmentIndex!==index}))return[];return assets}
function listeningStatus(status,onStatus,options){if(!playbackCurrent(options))return;try{TTS_DEPS.listeningAudioStatus(status)}catch(e){}try{if(typeof onStatus==='function')onStatus(status)}catch(e){}}
function listeningFallback(lines,status,onStatus,options){if(!playbackCurrent(options))return false;stopTtsAudio();TTS_DEPS.lStopFallback();listeningStatus(status,onStatus,options);
  var approval;
  var authorizeSound=options.authorizeAssistance?function(){
    return approval??=Promise.resolve().then(function(){return playbackCurrent(options)&&options.authorizeAssistance(status)});
  }:null;
  var lifecycle=authorizeSound?{...options,authorizeSound,shouldWaitForStart:function(){return false},onStarted:undefined,
    startNative:function(start){return options.startNativeAssistance?.(status,start)}}:options;
  return lPlayRaw(lines,lifecycle).then(function(){return false})}
async function lPlayListeningSet(set,lines,onStatus,options){lines=Array.isArray(lines)?lines:[];options=oncePlaybackStarted(options||{});
  if(!playbackCurrent(options))return false;
  stopTtsAudio();TTS_DEPS.lStopFallback();var requestSequence=++TTS_SEQUENCE;
  try{TTS_DEPS.lPlayBtn('load')}catch(e){}
  if(TTS_DEPS.slow())return listeningFallback(lines,'assisted-slow',onStatus,options);
  var manifest;try{manifest=await loadListeningManifest()}catch(e){if(requestSequence!==TTS_SEQUENCE||!playbackCurrent(options))return false;return listeningFallback(lines,'fallback',onStatus,options)}
  if(requestSequence!==TTS_SEQUENCE||!playbackCurrent(options))return false;
  var assets=listeningAssets(manifest,set,lines.length);if(!assets.length)return listeningFallback(lines,'fallback',onStatus,options);
  var index=0,fellBack=false,fallbackPlayback=null;
  function fallback(){if(fellBack||requestSequence!==TTS_SEQUENCE||!playbackCurrent(options))return;fellBack=true;fallbackPlayback=listeningFallback(lines,'fallback-error',onStatus,options)}
  async function playNext(){if(requestSequence!==TTS_SEQUENCE||!playbackCurrent(options))return;
    if(index>=assets.length){TTS_CURRENT=null;TTS_PAUSED=false;try{TTS_DEPS.lPlayBtn('')}catch(e){}return}
    var asset=assets[index++];if(index===1)listeningStatus('static',onStatus,options);
    try{TTS_PAUSED=false;TTS_CURRENT=TTS_DEPS.createAudio(asset.path);TTS_CURRENT.onended=function(){playNext().catch(fallback)};TTS_CURRENT.onerror=fallback;
      installMediaStart(TTS_CURRENT,requestSequence,options,fallback);
      await TTS_CURRENT.play()}catch(e){fallback()}}
  await playNext();if(fellBack)await fallbackPlayback;return !fellBack&&requestSequence===TTS_SEQUENCE&&playbackCurrent(options)}
function getWordSpeechState(){return WORD_SPEECH_STATE}
function subscribeWordSpeech(listener){if(typeof listener!=='function')return function(){};
  WORD_SPEECH_LISTENERS.add(listener);try{listener(WORD_SPEECH_STATE)}catch(e){}
  return function(){WORD_SPEECH_LISTENERS.delete(listener)}}
function wordSpeechState(request,status,source,error){
  WORD_SPEECH_STATE=Object.freeze({word:request.word,status:status,source:source||null,error:error||null,requestId:request.id});
  WORD_SPEECH_LISTENERS.forEach(function(listener){try{listener(WORD_SPEECH_STATE)}catch(e){}})}
function stopWordSpeech(){if(WORD_SPEECH_ACTIVE){stopTtsAudio();try{TTS_DEPS.lStopFallback()}catch(e){}}
  else if(WORD_SPEECH_STATE.status!=='idle')wordSpeechState({word:WORD_SPEECH_STATE.word,id:WORD_SPEECH_STATE.requestId},'idle',null,null)}

// One observable word request owns both media and system speech. The promise is
// completion, not a claim that calling play()/speak() already produced sound.
function wSpeak(text,options){
  options=options||{};
  var cleanText=String(text||'').normalize('NFKC').trim().replace(/\s+/gu,' ').replace(/^to\s+/iu,'').toLocaleLowerCase('en');
  if(!cleanText||!playbackCurrent(options))return Promise.resolve(false);
  if(WORD_SPEECH_ACTIVE&&WORD_SPEECH_ACTIVE.word===cleanText&&WORD_SPEECH_ACTIVE.isCurrent())return WORD_SPEECH_ACTIVE.promise;
  stopTtsAudio();try{TTS_DEPS.lStopFallback()}catch(e){}
  var resolvePlayback;
  var request={word:cleanText,id:++TTS_SEQUENCE,promise:new Promise(function(resolve){resolvePlayback=resolve})};
  var settled=false,media=null,mediaUrl=null,system=null,utterance=null,timer=null,fallingBack=false,lastMediaTime=0;
  var audioKey=ttsAudioKey(cleanText,'en-GB-SoniaNeural',false);
  function clearTimer(){if(timer!=null){clearTimeout(timer);timer=null}}
  function clearMedia(){if(!media)return;media.onplaying=null;media.onended=null;media.onerror=null;media.ontimeupdate=null;
    try{media.pause()}catch(e){}if(TTS_CURRENT===media)TTS_CURRENT=null;media=null}
  function finish(result,error){if(settled)return;settled=true;clearTimer();clearMedia();
    if(utterance){utterance.onstart=null;utterance.onend=null;utterance.onerror=null;utterance.onboundary=null;utterance=null}
    if(system&&!result)try{system.cancel()}catch(e){}
    if(WORD_SPEECH_ACTIVE===request){WORD_SPEECH_ACTIVE=null;wordSpeechState(request,error?'error':'idle',null,error)}
    resolvePlayback(Boolean(result))}
  function current(){if(settled)return false;if(WORD_SPEECH_ACTIVE!==request||request.id!==TTS_SEQUENCE||!playbackCurrent(options)){finish(false);return false}return true}
  function startTimeout(){clearTimer();timer=setTimeout(function(){if(!current())return;
    TTS_PENDING.get(audioKey)?.cancel();
    if(fallingBack)finish(false,'start-timeout');else fallback()
  },Math.max(1,Number(TTS_DEPS.wordSpeechStartTimeoutMs)||15000));timer?.unref?.()}
  function watchPlayback(source){clearTimer();var duration=source==='media'?TTS_DEPS.wordSpeechStallTimeoutMs:TTS_DEPS.wordSpeechCompletionTimeoutMs;
    timer=setTimeout(function(){if(!current())return;
      if(source==='media'&&media&&Number(media.currentTime)>lastMediaTime){lastMediaTime=Number(media.currentTime);watchPlayback(source);return}
      if(source==='media')fallback();else finish(false,'playback-timeout')
    },Math.max(1,Number(duration)||(source==='media'?5000:60000)));timer?.unref?.()}
  function started(source){if(!current())return;watchPlayback(source);wordSpeechState(request,'playing',source,null)}
  function fallback(){if(!current()||fallingBack)return;fallingBack=true;clearMedia();
    wordSpeechState(request,'loading','system',null);startTimeout();
    try{system=TTS_DEPS.getSpeechSynthesis()}catch(e){system=null}
    if(system&&typeof system.speak==='function'){
      try{utterance=TTS_DEPS.createSpeechUtterance(cleanText);utterance.lang='en-GB';utterance.rate=.9;
        utterance.onstart=function(){started('system')};utterance.onend=function(){if(current())finish(true)};
        utterance.onboundary=function(){if(current()&&WORD_SPEECH_STATE.status==='playing')watchPlayback('system')};
        utterance.onerror=function(){if(current())finish(false,'speech-failed')};
        system.cancel();system.speak(utterance)}catch(e){finish(false,'speech-unavailable')}
      return}
    // Keep old injected fallbacks usable; a void return cannot confirm playback.
    // New adapters may accept these lifecycle callbacks and return completion.
    try{Promise.resolve(TTS_DEPS.wSpeakFallback(cleanText,{onStarted:function(){started('system')},isCurrent:current}))
      .then(function(result){if(current())finish(result===true,result===true?null:'speech-unavailable')},function(){if(current())finish(false,'speech-failed')})}
    catch(e){finish(false,'speech-unavailable')}}
  request.isCurrent=current;request.cancel=function(){finish(false)};WORD_SPEECH_ACTIVE=request;
  wordSpeechState(request,'loading',null,null);startTimeout();
  if(!TTS_DEPS.serverAvailable()){fallback();return request.promise}
  function playMedia(url){if(!current())return;
    try{mediaUrl=url;media=TTS_DEPS.createAudio(url);TTS_CURRENT=media;lastMediaTime=Number(media.currentTime)||0;
      media.onplaying=function(){started('media')};media.onended=function(){if(current())finish(true)};
      media.ontimeupdate=function(){if(!current()||!media||Number(media.currentTime)<=lastMediaTime)return;
        lastMediaTime=Number(media.currentTime);if(WORD_SPEECH_STATE.status==='playing')watchPlayback('media')};
      media.onerror=function(){if(!current())return;discardTtsAudio(audioKey,mediaUrl);fallback()};
      Promise.resolve(media.play()).catch(function(error){if(!current())return;
        if(error?.name==='NotSupportedError'||[3,4].includes(media?.error?.code))discardTtsAudio(audioKey,mediaUrl);
        fallback()
      })}catch(e){fallback()}}
  // A retry with ready audio can retain the click's media activation in Safari.
  if(TTS_CACHE[audioKey])playMedia(TTS_CACHE[audioKey]);
  else fetchTtsAudio(cleanText,'en-GB-SoniaNeural',false,Number(TTS_DEPS.ttsFetchTimeoutMs)||12000).then(playMedia,fallback);
  return request.promise}

export {configureTts,getWordSpeechState,lPause,lPlayListeningSet,lPlayRaw,lResume,lStop,stopWordSpeech,subscribeWordSpeech,wSpeak};
