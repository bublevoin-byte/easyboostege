import './theme.js';

/*
 * Единственная точка входа frontend: index.html подключает только её.
 * Общая Aisy-тема подключена как обычный stylesheet в public documents и лежит в offline closure:
 * CSS import здесь нарушил бы прямой запуск нативных ES-модулей без Vite.
 *
 * Порядок общих domain-модулей менять нельзя: app.js читает Words, Grammar и Profile на верхнем
 * уровне. Тяжёлые предметные реализации получают тот же public contract через lazy proxy/loader.
 *
 * Исключение одно и оно безопасное: tts.js выполняется раньше своего места в списке, потому что
 * app.js импортирует из него озвучку. На верхнем уровне tts.js только объявляет функции и пустой
 * кэш, ничего ни у кого не спрашивая, поэтому от переноса вперёд ничего не зависит.
 *
 * globals.js стоит первым по той же причине: он ничего не спрашивает, только объявляет функцию.
 */
import {exposeGlobals} from './globals.js';
import './android-runtime.js';
import './api.js';
import './auth.js';
import './owner-incarnation.js';
import './sync.js';
import {createGrammarMissionOutbox,createGrammarMissionTransport} from './grammar-mission-outbox.js';
import {runtimeFetch} from './android-runtime.js';
import './store.js';
import './components.js';
import * as router from './router.js';
import {installLearnerShell} from './aisy-shell.js';
import {installAsyaLauncher} from './asya-launcher.js';
import {installIllustrationFallback} from './aisy-illustrations.js';
import {installAisyMotion} from './aisy-motion.js';
import './learning.js';
import './modules/words.js';
import './modules/grammar.js';
import './modules/exam.js';
import './modules/listening.js';
import './modules/profile.js';
import {handoffListeningEvidence} from './learning-activity-recorder.js';
import * as app from './app.js';
import {installWorkshopEntry} from './workshop-entry.js';
import * as voiceTutor from './voice-tutor-loader.js';
/*
 * Сегодня и точка входа «Слов» нужны до первого перехода. Представление «Слов», Grammar, Practice,
 * ЕГЭ, Прогресс и Профиль загружаются по маршруту и входят в проверяемый install-closure service worker: это сохраняет
 * первое офлайн-открытие после установки PWA, не заставляя каждую сессию разбирать их JavaScript.
 * Общий Grammar/Exam domain остаётся eager для синхронизации и старых exam hooks; тяжёлый каталог
 * и screen renderer живут в отдельном заранее закэшированном чанке. Остальные глубокие предметные
 * экраны и exact-пробник попадают в runtime-cache только после явного открытия.
 */
import * as wordsScreen from './screens/words.js';
import * as todayScreen from './screens/today.js';
import './privacy-loader.js';
import * as tts from './tts.js';
import './pwa.js';

window.EasyBoostGrammarMissionOutbox=createGrammarMissionOutbox({sync:window.EasyBoostSync,
  api:createGrammarMissionTransport({fetcher:runtimeFetch})});
window.addEventListener('online',()=>{void window.EasyBoostGrammarMissionOutbox.flushUntilIdle()});

/*
 * Имена оболочки попадают на window здесь и только здесь; механизм живёт в globals.js, потому что
 * им же пользуется загрузчик экранов — имена чанка появляются при первом переходе на его экран.
 */
exposeGlobals(router);
exposeGlobals(tts);
exposeGlobals(app);
exposeGlobals(voiceTutor);
exposeGlobals(wordsScreen);
exposeGlobals(todayScreen);
window.EasyBoostSync.configureListeningHandoff(handoffListeningEvidence);

installLearnerShell({
  document,
  navigateTopLevel:router.navigateTopLevel,
  navigateBackToHub:router.backToHub,
  backToPreviousLabel:router.backToPreviousLabel,
  navigateProfile:router.nav,
  navigateBack:router.back,
  currentScreen:router.cur,
  registerRouteHook:router.registerRouteHook,
  registerBackAdapter:router.registerBackAdapter,
});

installWorkshopEntry({ followTodayContinuation: todayScreen.followTodayContinuation });

installAsyaLauncher({
  document,
  currentScreen:router.cur,
  registerRouteHook:router.registerRouteHook,
  assistantOptions:{getOwner:()=>app.currentUser,registerAuthorityReset:app.registerAuthorityReset},
});

installIllustrationFallback(document);
installAisyMotion({document,registerRouteHook:router.registerRouteHook});
