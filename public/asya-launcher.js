/* Lightweight launcher; the conversation module stays out of the first learner screen. */
function installAsyaLauncher({document,currentScreen,registerRouteHook,assistantOptions={}}={}){
  const frame=document?.getElementById('frame');
  if(!frame||typeof currentScreen!=='function'||typeof registerRouteHook!=='function')throw new Error('Asya launcher requires the learner shell');
  let launcher=document.getElementById('asya-launcher');
  if(!launcher){
    launcher=document.createElement('button');launcher.id='asya-launcher';launcher.className='asya-launcher';launcher.type='button';
    launcher.setAttribute('aria-label','Открыть Асю');launcher.setAttribute('aria-haspopup','dialog');launcher.setAttribute('aria-expanded','false');
    launcher.innerHTML='<img src="/assets/asya/listen-portrait-320.webp" alt="" width="34" height="34" decoding="async"><span>Ася</span>';
    frame.append(launcher)
  }
  let assistant=null,pending=null;
  function available(){const id=currentScreen();const screen=document.getElementById(id);
    return Boolean(document.body?.dataset.learningAccess==='active'
      &&id&&screen&&!screen.matches('[data-first-launch-screen]')&&id!=='scr6'&&id!=='aisy-workshop')}
  function onLauncherClick(){void open()}
  function ensureAssistant(){
    if(assistant)return Promise.resolve(assistant);
    if(pending)return pending;
    launcher.setAttribute('aria-busy','true');
    pending=import('./asya-assistant.js').then(function(module){
      assistant=module.installAsyaAssistant({document,currentScreen,registerRouteHook,...assistantOptions});
      launcher.removeEventListener('click',onLauncherClick);
      pending=null;launcher.removeAttribute('aria-busy');return assistant
    },function(error){pending=null;launcher.removeAttribute('aria-busy');throw error});
    return pending
  }
  async function open(){
    if(!available())return null;
    const EventClass=document.defaultView?.CustomEvent||globalThis.CustomEvent;
    if(typeof document.dispatchEvent==='function'&&typeof EventClass==='function'
      &&!document.dispatchEvent(new EventClass('asya:before-open',{cancelable:true})))return null;
    if(document.body?.dataset.writingLearningControl==='true'&&document.body.dataset.writingLearningAssisted!=='true')return null;
    const installed=await ensureAssistant();installed?.open();return installed;
  }
  launcher.addEventListener('click',onLauncherClick);
  document.addEventListener('keydown',function(event){
    if(event.altKey&&!event.ctrlKey&&!event.metaKey&&event.key.toLocaleLowerCase('en-US')==='a'&&!assistant){event.preventDefault();void open()}
  });
  function sync(){const screenId=currentScreen();const screen=document.getElementById(screenId);const enabled=available();
    const headers={scr1:'.today__header','aisy-practice':'.practice__header','aisy-ege':'.ege-hub__header',scr10:'.paper-page-header',scr11:'.paper-page-header'};
    const paperHeader=headers[screenId]&&screen?.querySelector?.(headers[screenId]);
    if(paperHeader)paperHeader.dataset.asyaHeader='true';
    const host=paperHeader||frame;if(launcher.parentElement!==host)host.append(launcher);
    launcher.dataset.placement=paperHeader?'header':document.getElementById('aisy-shell-back')?.hidden===false?'backbar':'floating';
    launcher.dataset.screen=screenId||'';launcher.hidden=!enabled;launcher.inert=!enabled}
  registerRouteHook(sync);sync();
  return Object.freeze({launcher,open,loaded:()=>Boolean(assistant)})
}

export{installAsyaLauncher};
