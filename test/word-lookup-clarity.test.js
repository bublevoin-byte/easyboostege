import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import {lookupWikdict,lookupWikdictForm} from '../services/wikdict-lookup.js';
import {mergeWordLookupHistory} from '../public/word-lookup-history.js';
import {mergePersonalVocabularyCard,normalizePersonalVocabularyCards,
  normalizeVocabularyWord,personalVocabularyCardId} from '../public/vocabulary-domain.js';

const app=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
const controller=app.slice(app.indexOf('function readingDictionaryRequestCurrent('),app.indexOf('function dictionaryLookupMessage('));
const saving=app.slice(app.indexOf('function rememberWordLookup('),app.indexOf('/* ===== PROGRESS / PROFILE'));
const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
const css=await readFile(new URL('../public/reading-listening.css',import.meta.url),'utf8');

function element(id='') {
  return {id,textContent:'',hidden:false,disabled:false,open:false,dataset:{},children:[],events:{},
    append(child){this.children.push(child)},replaceChildren(){this.children=[]},
    addEventListener(name,listener){this.events[name]=listener},click(){this.events.click?.()},
    close(){this.open=false},focus(){},getClientRects(){return this.hidden?[]:[{}]},
    getAttribute(){return null}};
}

function setup(origin='vocabulary') {
  const ids=['r_pop','r_word','r_ipa','r_tr','r_pos','r_source','r_meanings','r_meanings_label','r_meaning_list','r_meaning_hint','r_pop_save'];
  const elements=Object.fromEntries(ids.map(id=>[id,element(id)]));
  const actions=[element('learn'),element('known'),elements.r_pop_save];
  elements.r_pop.querySelectorAll=()=>actions;
  const state={personalWords:[],personalWordTombstones:[],wordLookups:[]},events=[],toasts=[];
  let owner={username:'alice',generation:1},currentOrigin=origin,sequence=0;
  const context=vm.createContext({document:{getElementById:id=>elements[id]||null,createElement:()=>element(),
    dispatchEvent(event){events.push(event);return true}},
  CustomEvent:class{constructor(type,options){this.type=type;this.detail=options?.detail}},
  currentOwnerBinding:()=>owner,captureNavigation:()=>()=>true,S:state,toast:message=>toasts.push(message),
  save:({readingWordEdit}={})=>{
    if(readingWordEdit)state.personalWords=normalizePersonalVocabularyCards([...state.personalWords,readingWordEdit.card]);
    return true;
  },
  mergeWordLookupHistory,mergePersonalVocabularyCard,normalizePersonalVocabularyCards,
  normalizeVocabularyWord,personalVocabularyCardId,
  readingWordPopoverTrigger:null,readingDictionaryRequestSequence:0,readingDictionaryRequest:null});
  vm.runInContext(controller+saving,context);
  const start=(word='local')=>{
    const request={word,context:'Repair videos and a local workshop helped me.',origin:currentOrigin,
      sequence:++sequence,authority:{...owner}};
    context.readingDictionaryRequest=request;elements.r_pop.open=true;return request;
  };
  const show=(request,result=lookupWikdict(request.word),status='online')=>context.setReadingDictionaryState(
    request,status,result.ipa||'',result.tr,result.source,result.meanings);
  return {context,elements,actions,state,events,toasts,start,show,
    choose(value,label){const row=elements.r_meaning_list.children.find(group=>group.children[0].textContent===label);
      const button=row?.children.find(child=>child.textContent===value&&child.events.click);assert.ok(button);button.click();return button},
    switchOwner(value){owner=value},setOrigin(value){currentOrigin=value}};
}

test('actual local dictionary response displays adjective translations and keeps noun alternatives optional',async()=>{
  const ui=setup(),request=ui.start();ui.show(request);
  assert.equal(ui.elements.r_tr.textContent,'локальный; местный');
  assert.equal(ui.elements.r_pos.textContent,'Прилагательное');
  assert.doesNotMatch(ui.elements.r_tr.textContent,/туземец/u);
  assert.equal(ui.elements.r_meanings.open,false);
  assert.equal(ui.elements.r_meanings.hidden,false);
  assert.equal(ui.elements.r_meanings_label.textContent,'Другие переводы');
  assert.deepEqual(ui.elements.r_meaning_list.children.map(group=>group.children.map(child=>child.textContent)),
    [['Прилагательное','локальный','местный'],['Существительное','местный','туземец']]);
  assert.equal(ui.elements.r_pop_save.hidden,false);
  assert.equal(ui.elements.r_pop_save.disabled,false);
  assert.ok(ui.actions.slice(0,2).every(action=>action.hidden));
  assert.equal(ui.events.filter(event=>event.type==='aisy:word-help').length,1);
  assert.equal(ui.state.wordLookups[0].tr,'локальный; местный');
  await ui.context.wAddLookedUpWord();
  assert.deepEqual(ui.state.personalWords[0].meanings,['локальный; местный']);
  assert.equal(ui.elements.r_pop.open,false);
});

test('chosen alternate meaning and POS are shown and saved exactly, without unrelated translations',async()=>{
  const ui=setup(),request=ui.start();ui.show(request);
  ui.elements.r_meanings.open=true;ui.choose('туземец','Существительное');
  assert.equal(ui.elements.r_tr.textContent,'туземец');
  assert.equal(ui.elements.r_pos.textContent,'Существительное');
  assert.equal(ui.elements.r_meanings.open,false);
  assert.equal(ui.state.wordLookups[0].tr,'туземец');
  await ui.context.wAddLookedUpWord();
  assert.deepEqual(ui.state.personalWords[0].meanings,['туземец']);
});

test('late alternative click cannot mutate a new lookup or another owner generation',async()=>{
  const ui=setup(),first=ui.start();ui.show(first);
  const stale=ui.elements.r_meaning_list.children[1].children.at(-1);
  const next=ui.start('repair');ui.show(next);const shown=ui.elements.r_tr.textContent;
  stale.click();assert.equal(ui.elements.r_tr.textContent,shown);
  const current=ui.elements.r_meaning_list.children[0].children[1];
  ui.switchOwner({username:'alice',generation:2});current.click();
  assert.equal(ui.elements.r_tr.textContent,shown);
  await ui.context.wAddLookedUpWord();assert.equal(ui.state.personalWords.length,0);
});

test('reading keeps its two existing save actions and other origins receive one add action',()=>{
  for(const origin of ['reading','vocabulary','listening','grammar','other']){
    const ui=setup(origin),request=ui.start();ui.show(request);
    assert.equal(ui.elements.r_pop_save.hidden,origin==='reading',origin);
    assert.ok(ui.actions.slice(0,2).every(action=>action.hidden===(origin!=='reading')),origin);
    assert.equal(ui.context.readingDictionarySelection()?.word,origin==='reading'?'local':undefined);
    assert.equal(ui.events.some(event=>event.type==='aisy:word-help'),origin==='vocabulary');
  }
});

test('loading, error, empty result and plain offline results never leave stale alternatives or metadata',()=>{
  const ui=setup(),request=ui.start();ui.show(request);
  for(const status of ['loading','error']){
    ui.show(request,{tr:status==='loading'?'перевод…':'Нет подключения'},status);
    assert.equal(ui.elements.r_pop_save.disabled,true);
    assert.equal(ui.elements.r_meanings.hidden,true);
    assert.equal(ui.elements.r_pos.hidden,true);
  }
  ui.show(request,{tr:''});assert.equal(ui.elements.r_pop_save.disabled,true);
  ui.show(request,{tr:'местный  · офлайн-словарь'},'builtin');
  assert.equal(ui.elements.r_pop_save.disabled,false);
  assert.equal(ui.elements.r_tr.textContent,'местный  · офлайн-словарь');
  assert.equal(ui.elements.r_meanings.hidden,true);
  assert.equal(ui.elements.r_source.hidden,true);
});

test('school meaning priority and uncertain word-form qualifier survive presentation',()=>{
  const ui=setup();
  for(const [word,expected] of [['kind','добрый'],['watch','смотреть'],['box','коробка']]){
    const value=lookupWikdict(word),view=ui.context.readingDictionaryPresentation(value.tr,value.source,value.meanings);
    assert.ok(view.translation.startsWith(expected),word);
  }
  const form=lookupWikdictForm('hoped');
  const view=ui.context.readingDictionaryPresentation(form.tr,form.source,form.meanings);
  assert.match(view.translation,/^Возможная форма слова hope: /u);
  const malformed=ui.context.readingDictionaryPresentation('перевод','wikdict',[null,{translations:[null,'']}]);
  assert.equal(malformed.translation,'перевод');
  assert.equal(malformed.groups.length,0);
});

test('one valid WikDict translation still exposes attribution inside the optional detail only',()=>{
  const ui=setup(),request=ui.start();
  ui.show(request,{tr:'местный',source:'wikdict',meanings:[{partOfSpeech:'Adjective',translations:['местный']}]});
  assert.equal(ui.elements.r_meanings_label.textContent,'О переводе');
  assert.equal(ui.elements.r_meanings.open,false);
  assert.equal(ui.elements.r_meaning_hint.hidden,true);
  assert.equal(ui.elements.r_source.hidden,false);
  assert.equal(ui.elements.r_meaning_list.children.length,0);
  const popover=html.slice(html.indexOf('<dialog id="r_pop"'),html.indexOf('</dialog>',html.indexOf('<dialog id="r_pop"')));
  assert.doesNotMatch(popover,/Выбрать значение|Возможные значения/u);
  assert.ok(popover.indexOf('id="r_pop_save"')<popover.indexOf('id="r_meanings"'));
  assert.match(popover,/<details id="r_meanings"[^>]*>[\s\S]*id="r_source"[^>]*href="\/dictionary-sources\.html"[\s\S]*WikDict · CC BY-SA 4\.0[\s\S]*<\/details>/u);
  assert.match(css,/\.reading-word-popover__action--save\s*\{[^}]*background:\s*var\(--aisy-color-primary\)[^}]*color:\s*var\(--aisy-color-on-primary\)/u);
  assert.match(css,/\.reading-word-popover :is\(button, a, summary\):focus-visible/u);
});
