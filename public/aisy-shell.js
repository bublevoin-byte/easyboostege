const LEARNER_DESTINATIONS=Object.freeze([
  Object.freeze({id:'today',label:'Сегодня',screenId:'scr1'}),
  Object.freeze({id:'practice',label:'Практика',screenId:'aisy-practice'}),
  Object.freeze({id:'ege',label:'ЕГЭ',screenId:'aisy-ege'}),
  Object.freeze({id:'progress',label:'Прогресс',screenId:'scr10'}),
  Object.freeze({id:'profile',label:'Профиль',screenId:'scr11'}),
]);
const VISIBLE_DESTINATIONS=Object.freeze(LEARNER_DESTINATIONS.filter(destination=>
  ['today','practice','progress'].includes(destination.id)));

const TOP_LEVEL_BY_SCREEN=new Map(LEARNER_DESTINATIONS.map(destination=>[destination.screenId,destination]));
const DESTINATION_BY_ID=new Map(LEARNER_DESTINATIONS.map(destination=>[destination.id,destination]));
const DEEP_DESTINATION_BY_SCREEN=new Map([
  ['scr2','practice'],['scr3','practice'],['scr4','practice'],['scr7','practice'],
  ['scr8','practice'],['scr9','practice'],['scr12','practice'],['scr13','practice'],
  ['scr14','practice'],['scr15','practice'],['scr16','ege'],['scr17','progress'],['aisy-plan','today'],
]);
const CONTEXTUAL_LEARNING_SCREENS=new Set(['scr2','scr3','scr4','scr7','scr8','scr9','scr12','scr13','scr14','scr15']);
const EXAM_CHROME_SCREENS=new Set(['scr16']);
const ICON_PATHS={
  back:['M19 12H5','m11 7-5 5 5 5'],
};

function projectLearnerShell(screenId,{entryDestination=null}={}){
  const destination=TOP_LEVEL_BY_SCREEN.get(screenId);
  if(destination)return{activeDestination:destination.id,backTarget:null,topLevel:true};
  const contextual=CONTEXTUAL_LEARNING_SCREENS.has(screenId)&&DESTINATION_BY_ID.has(entryDestination)
    ?entryDestination:null;
  const activeDestination=contextual||DEEP_DESTINATION_BY_SCREEN.get(screenId)||null;
  const hub=DESTINATION_BY_ID.get(activeDestination);
  return{activeDestination,backTarget:hub?.screenId||null,topLevel:false};
}

function navigationIcon(document,id){
  if(id!=='back'){
    // The CSS masks use the unchanged, licensed SVG files in assets/aisy/.
    const icon=document.createElement('span');icon.className=`aisy-shell-icon aisy-shell-icon--${id}`;
    icon.setAttribute('aria-hidden','true');return icon;
  }
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('width','24');svg.setAttribute('height','24');
  svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','2');
  svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');svg.setAttribute('aria-hidden','true');
  ICON_PATHS[id].forEach(data=>{const path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d',data);svg.appendChild(path)});
  return svg;
}

function installLearnerShell({document,navigateTopLevel,navigateBackToHub,navigateProfile,navigateBack=navigateBackToHub,backToPreviousLabel=()=>null,currentScreen,registerRouteHook,registerBackAdapter}){
  const frame=document.getElementById('frame');
  if(!frame)throw new Error('Learner shell requires #frame');
  LEARNER_DESTINATIONS.forEach(destination=>{
    const screen=document.getElementById(destination.screenId);
    if(screen&&!screen.querySelector('main[tabindex], [data-aisy-shell-focus]')){
      screen.tabIndex=-1;screen.dataset.aisyShellFocus='';
    }
  });
  let navigation=document.getElementById('aisy-shell-nav');
  if(!navigation){
    navigation=document.createElement('nav');navigation.id='aisy-shell-nav';navigation.className='aisy-shell-nav';
    navigation.setAttribute('aria-label','Основные разделы');navigation.hidden=true;
    const list=document.createElement('div');list.className='aisy-shell-nav__list';
    VISIBLE_DESTINATIONS.forEach(destination=>{
      const button=document.createElement('button');button.type='button';button.className='aisy-shell-nav__item';
      button.dataset.destination=destination.id;button.setAttribute('aria-label',destination.label);
      const label=document.createElement('span');label.className='aisy-shell-nav__label';label.textContent=destination.label;
      button.append(navigationIcon(document,destination.id),label);
      button.addEventListener('click',()=>{if(!navigation.hidden&&!navigation.inert)navigateTopLevel(destination.screenId)});list.appendChild(button);
    });
    navigation.appendChild(list);frame.appendChild(navigation);
  }
  let header=document.getElementById('aisy-shell-header');
  if(!header){
    header=document.createElement('header');header.id='aisy-shell-header';header.className='aisy-shell-header';header.hidden=true;
    const profileBack=document.createElement('button');profileBack.id='aisy-shell-profile-back';profileBack.type='button';
    profileBack.className='aisy-shell-header__button';profileBack.hidden=true;profileBack.setAttribute('aria-label','Назад');
    profileBack.appendChild(navigationIcon(document,'back'));
    profileBack.addEventListener('click',()=>{if(!header.hidden&&!header.inert&&!profileBack.hidden)navigateBack()});
    const brand=document.createElement('div');brand.className='aisy-shell-header__brand';
    const logo=document.createElement('img');logo.src='/assets/aisy/logo-color.png';logo.alt='Aisy';logo.width=48;logo.height=48;
    const copy=document.createElement('span');copy.className='aisy-shell-header__copy';
    const exam=document.createElement('strong');exam.textContent='Aisy';
    const subject=document.createElement('span');subject.textContent='ЕГЭ · английский';copy.append(exam,subject);brand.append(logo,copy);
    const profile=document.createElement('button');profile.id='aisy-shell-profile';profile.type='button';
    profile.className='aisy-shell-header__button';profile.setAttribute('aria-label','Профиль');
    profile.appendChild(navigationIcon(document,'profile'));
    profile.addEventListener('click',()=>{if(!header.hidden&&!header.inert&&!profile.hidden)navigateProfile('scr11')});
    header.append(profileBack,brand,profile);frame.appendChild(header);
  }
  let backControl=document.getElementById('aisy-shell-back');
  if(!backControl){
    backControl=document.createElement('button');backControl.id='aisy-shell-back';backControl.className='aisy-shell-back';
    backControl.type='button';backControl.hidden=true;backControl.appendChild(navigationIcon(document,'back'));
    const backLabel=document.createElement('span');backLabel.className='aisy-shell-back__label';backControl.appendChild(backLabel);
    backControl.addEventListener('click',()=>{if(!backControl.hidden&&!backControl.inert)navigateBackToHub()});frame.appendChild(backControl);
  }

  let entryDestination=null;
  let currentProjection=projectLearnerShell(currentScreen());
  function sync(screenId,previousScreenId=null){
    const previousTop=projectLearnerShell(previousScreenId);
    const direct=projectLearnerShell(screenId);
    if(direct.topLevel)entryDestination=direct.activeDestination;
    else if(screenId==='aisy-plan')entryDestination='today';
    else if(previousTop.topLevel)entryDestination=previousTop.activeDestination;
    currentProjection=projectLearnerShell(screenId,{entryDestination});
    const authorized=document.body?.dataset.learningAccess==='active';
    const ownsDeepChrome=EXAM_CHROME_SCREENS.has(screenId);
    const hasRootChrome=authorized&&currentProjection.topLevel;
    navigation.hidden=!hasRootChrome;navigation.inert=!hasRootChrome;
    header.hidden=!hasRootChrome;header.inert=!hasRootChrome;
    const profile=header.querySelector('#aisy-shell-profile');
    const profileBack=header.querySelector('#aisy-shell-profile-back');
    profile.hidden=screenId==='scr11';profile.inert=!hasRootChrome||profile.hidden;
    profileBack.hidden=screenId!=='scr11';profileBack.inert=!hasRootChrome||profileBack.hidden;
    profileBack.setAttribute('aria-label','Назад');
    const backDestination=DESTINATION_BY_ID.get(currentProjection.activeDestination);
    backControl.hidden=!authorized||!currentProjection.backTarget||ownsDeepChrome;
    backControl.inert=!authorized||!currentProjection.backTarget||ownsDeepChrome;
    if(backDestination){
      const backLabel=backToPreviousLabel(screenId)||`Назад в раздел ${backDestination.label}`;
      backControl.setAttribute('aria-label',backLabel);
      backControl.querySelector('.aisy-shell-back__label').textContent=backLabel;
    }
    const visibleDestination=currentProjection.activeDestination==='ege'?'practice'
      :currentProjection.activeDestination==='profile'?null:currentProjection.activeDestination;
    navigation.dataset.activeDestination=visibleDestination||'';
    frame.dataset.aisyShellTopLevel=String(currentProjection.topLevel);
    frame.dataset.aisyExamChrome=String(ownsDeepChrome);
    document.body.classList.toggle('aisy-shell-top-level',hasRootChrome);
    document.body.classList.toggle('aisy-shell-deep',authorized&&Boolean(currentProjection.backTarget)&&!ownsDeepChrome);
    navigation.querySelectorAll('[data-destination]').forEach(button=>{
      if(button.dataset.destination===visibleDestination)button.setAttribute('aria-current','page');
      else button.removeAttribute('aria-current');
    });
    if(currentProjection.topLevel&&previousScreenId){
      const screen=document.getElementById(screenId);
      const content=screen?.querySelector('main[tabindex], [data-aisy-shell-focus]')||screen;
      if(content)queueMicrotask(()=>{if(currentScreen()===screenId)content.focus({preventScroll:true})});
    }
    return currentProjection;
  }
  registerBackAdapter(screenId=>projectLearnerShell(screenId,{entryDestination}).backTarget);
  registerRouteHook(sync);sync(currentScreen());
  return Object.freeze({navigation,header,projection:()=>currentProjection,sync});
}

export {LEARNER_DESTINATIONS,VISIBLE_DESTINATIONS,installLearnerShell,projectLearnerShell};
