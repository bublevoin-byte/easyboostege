/*
 * Реестр экранов, код которых приезжает по требованию.
 *
 * Первая загрузка тянет только оболочку: маршрутизацию, хранилище, общие компоненты, авторизацию,
 * синхронизацию и главный экран. Код предметного экрана приезжает динамическим import() при первом
 * переходе на него — и только тогда его имена появляются на window, потому что обработчики,
 * которые их зовут, существуют лишь в разметке, отрисованной этим же экраном.
 *
 * Точка входа «Слов» и экран «Сегодня» остаются в initial graph. Представление «Слов», Грамматика,
 * top-level Practice, ЕГЭ, Прогресс и Профиль загружаются по маршруту. Их зависимости заранее
 * кладёт в install-cache service worker.
 * Остальные глубокие предметные экраны приезжают только после явного открытия.
 *
 * Путь чанка написан литералом внутри import() намеренно: так его видит и сборщик, и
 * scripts/check-inline-handlers.js, который разбирает экспорты экранов статически.
 */
import {exposeGlobals} from './globals.js';
import {registerScreenSource} from './router.js';

const loadWords=()=>import('./screens/words-runtime.js');
const SCREEN_SOURCES={
  scr2:loadWords,
  scr17:loadWords,
  scr3:function(){return import('./screens/grammar.js')},
  'aisy-practice':function(){return import('./screens/practice.js')},
  'aisy-ege':function(){return import('./screens/ege-hub.js')},
  scr10:function(){return import('./screens/progress.js')},
  'aisy-plan':function(){return import('./screens/progress.js')},
  scr11:function(){return import('./screens/profile.js')},
  scr4:function(){return import('./screens/listening.js')},
  scr7:function(){return import('./screens/reading.js')},
  scr8:function(){return import('./screens/writing.js')},
  scr9:function(){return import('./screens/speaking.js')},
  scr16:function(){return import('./screens/ege-mock.js')},
};

/* Загруженный экран больше не ждёт ничего: маршрутизатор получает null и переключается сразу. */
const LOADED=new Set();
const PENDING=new Map();

function loadScreen(id){
  if(LOADED.has(id))return null;
  const source=SCREEN_SOURCES[id];
  if(!source)return null;
  let request=PENDING.get(id);
  if(request)return request;
  request=source().then(function(screen){
    LOADED.add(id);
    PENDING.delete(id);
    exposeGlobals(screen);
    return screen;
  },function(error){
    /* Неудачная попытка не запоминается: «Повторить» должно значить именно повтор запроса. */
    PENDING.delete(id);
    throw error;
  });
  PENDING.set(id,request);
  return request;
}

registerScreenSource(loadScreen);

export {loadScreen};
