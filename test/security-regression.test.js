import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { analyzeInlineHandlers } from '../scripts/check-inline-handlers.js';

const frontendPath = new URL('../public/index.html', import.meta.url);
const frontendApiPath = new URL('../public/api.js', import.meta.url);
const frontendAuthPath = new URL('../public/auth.js', import.meta.url);
/*
 * Порядок повторяет порядок импортов в public/main.js — он же прежний порядок тегов <script>.
 * Чанки экранов идут следом: в точку входа они не подключены, но это тот же код приложения,
 * и требования к нему не меняются от того, что он приезжает позже.
 */
const frontendScriptNames = ['theme-prepaint.js', 'main.js', 'theme.js', 'globals.js', 'auth.js', 'access.js', 'commercial-copy.js', 'owner-incarnation.js', 'sync.js', 'store.js', 'components.js', 'router.js', 'aisy-shell.js', 'asya-launcher.js', 'asya-assistant.js', 'learning.js', 'vocabulary-domain.js', 'learning-activity-contract.js', 'learning-activity-recorder.js', 'grammar-domain-contract.js', 'reading-catalog-contract.js', 'listening-catalog-contract.js', 'listening-pilot-v1.js', 'listening-audio-contract.js', 'speaking-catalog-contract.js', 'content/speaking/task1-v1.js', 'content/speaking/task2-v1.js', 'speaking-local-recording.js', 'speaking-task1-runtime.js', 'speaking-task2-runtime.js', 'adaptive-session-loader.js', 'adaptive-session-runtime.js', 'modules/words.js', 'modules/grammar.js', 'modules/reading.js', 'modules/listening.js', 'modules/writing.js', 'modules/speaking.js', 'modules/exam.js', 'modules/progress.js', 'modules/profile.js', 'modules/today.js', 'modules/ege-hub.js', 'first-launch.js', 'app.js', 'voice-tutor-contract.js', 'voice-tutor-loader.js', 'voice-tutor.js', 'realtime-transport.js', 'screens.js', 'screens/words.js', 'screens/words-runtime.js', 'screens/grammar.js', 'screens/reading.js', 'screens/listening.js', 'screens/writing.js', 'screens/speaking.js', 'screens/today.js', 'screens/progress.js', 'screens/profile.js', 'screens/ege-hub.js', 'privacy-loader.js', 'privacy.js', 'tts.js', 'pwa.js'];
const frontendScriptPaths = frontendScriptNames.map((name) => new URL(`../public/${name}`, import.meta.url));
const serverPath = new URL('../server.js', import.meta.url);
const usersRoutePath = new URL('../routes/users.js', import.meta.url);
const progressRoutePath = new URL('../routes/progress.js', import.meta.url);
const aiRoutePath = new URL('../routes/ai.js', import.meta.url);
const mediaRoutePath = new URL('../routes/media.js', import.meta.url);

async function readFrontend() {
  const [html, api, scripts] = await Promise.all([
    fs.readFile(frontendPath, 'utf8'),
    fs.readFile(frontendApiPath, 'utf8'),
    Promise.all(frontendScriptPaths.map((path) => fs.readFile(path, 'utf8'))),
  ]);
  const script = scripts.join('\n');
  return { html, api, scripts, script, combined: `${html}\n${api}\n${script}` };
}

function attributeValue(openingTag, name) {
  const match = openingTag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'iu'));
  return match?.[1] ?? match?.[2] ?? null;
}

function associatedLabel(source, controlId) {
  return [...source.matchAll(/<label\b([^>]*)>([\s\S]*?)<\/label>/giu)]
    .find(([, attributes]) => attributeValue(attributes, 'for') === controlId);
}

test('frontend never persists or sends the session JWT', async () => {
  const { combined: frontend } = await readFrontend();
  assert.doesNotMatch(frontend, /localStorage\.setItem\(['"]eb_token/);
  assert.doesNotMatch(frontend, /Bearer ['"]?\s*\+\s*TOKEN/);
  assert.doesNotMatch(frontend, /c\s*&&\s*c\.token/);
});

test('session endpoints do not expose JWT in JSON', async () => {
  const [server, authentication] = await Promise.all([
    fs.readFile(serverPath, 'utf8'),
    fs.readFile(new URL('../middleware/authentication.js', import.meta.url), 'utf8'),
  ]);
  const users = await fs.readFile(usersRoutePath, 'utf8');
  assert.doesNotMatch(users, /res\.json\(\{\s*token\s*[,}]/);
  assert.match(users, /authenticated: true/u);
  assert.doesNotMatch(server, /req\.query\.t(?:\W|$)/u);
  assert.match(authentication, /const user = await getUser\(username\);[\s\S]{0,80}if \(!user\)/u);
  assert.match(authentication, /isSessionActive\(claims\.sid, username\)/u);
  assert.match(authentication, /req\.user = authenticated\.username/u);
  // The session cookie stays HttpOnly and the token never reaches a response body.
  assert.match(authentication, /HttpOnly; SameSite=Lax/u);
  assert.doesNotMatch(authentication, /res\.json\([^)]*token/u);
});

test('startup logs do not expose the Telegram admin identifier', async () => {
  const [server, telegram] = await Promise.all([
    fs.readFile(serverPath, 'utf8'),
    fs.readFile(new URL('../services/telegram.js', import.meta.url), 'utf8'),
  ]);
  assert.doesNotMatch(server, /console\.log\(['"]Telegram admin id:/u);
  assert.doesNotMatch(telegram, /Telegram admin id:/u);
  assert.match(telegram, /Telegram admin notifications:/u);
  assert.match(server, /config\.vkId\.applicationOrigin/u,
    'startup URL must use the configured public origin, not the lower-level bind socket');
});

test('frontend contains no embedded or browser-managed AI credentials', async () => {
  const { combined: frontend } = await readFrontend();
  assert.doesNotMatch(frontend, /EMBEDDED_KEY/);
  assert.doesNotMatch(frontend, /localStorage\.(?:getItem|setItem)\(['"]eb_(?:key|groq|model|groq_model)/);
  assert.doesNotMatch(frontend, /x-goog-api-key/i);
  assert.doesNotMatch(frontend, /generativelanguage\.googleapis\.com|api\.groq\.com|api\.x\.ai/i);
  assert.doesNotMatch(frontend, /\/api\/ai|legacyAi|callGemini/u);
  assert.match(frontend, /post\('\/api\/v1\/ai\/generate-content'/);
});

test('frontend prepaints theme through one classic CSP-safe asset and keeps a single module entry point', async () => {
  const { html } = await readFrontend();

  /* Одна точка входа: всё остальное подключается импортами, а не тегами. */
  const tags = [...html.matchAll(/<script[^>]*>(?:[\s\S]*?<\/script>)?/giu)].map((match) => match[0]);
  assert.deepEqual(tags, [
    '<script src="/theme-prepaint.js"></script>',
    '<script type="module" src="/main.js"></script>',
  ]);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc\s*=)(?:\s[^>]*)?>/iu);
  assert.ok(html.indexOf('/theme-prepaint.js') < html.indexOf('/aisy-theme.css'),
    'stored theme must be applied before the first stylesheet can paint');

  /*
   * Порядок выполнения оболочки — часть контракта. Тяжёлые экранные реализации остаются за
   * маленькими loader-seams, а общие Words/Grammar/Exam/Profile domains готовы до app.js.
   */
  const entry = await fs.readFile(new URL('../public/main.js', import.meta.url), 'utf8');
  const imported = [...entry.matchAll(/^import\s+(?:[^;']*from\s*)?'\.\/([^']+)'/gmu)].map((match) => match[1]);
  assert.deepEqual(imported, [
    'theme.js', 'globals.js', 'android-runtime.js', 'api.js', 'auth.js', 'owner-incarnation.js', 'sync.js',
    'grammar-mission-outbox.js', 'android-runtime.js',
    'store.js', 'components.js', 'router.js', 'aisy-shell.js', 'asya-launcher.js', 'aisy-illustrations.js', 'aisy-motion.js',
    'learning.js', 'modules/words.js', 'modules/grammar.js', 'modules/exam.js', 'modules/listening.js',
    'modules/profile.js', 'learning-activity-recorder.js', 'app.js', 'workshop-entry.js',
    'voice-tutor-loader.js', 'screens/words.js', 'screens/today.js',
    'privacy-loader.js', 'tts.js', 'pwa.js',
  ]);

  /*
   * Разделение экранов на статические и ленивые — требование, а не вкус. Раздел 6.1 ТЗ обещает без
   * сети словарные карточки и встроенные грамматические тесты. Grammar и остальные top-level routes
   * лежат в измеряемом service-worker install closure, но не входят в initial JS.
   *
   * Practice, ЕГЭ hub и остальные пять экранов обязаны остаться ленивыми: на них держится бюджет раздела 19. Уже открытый
   * пробник продолжает работу из runtime-cache, который его exact preflight успел заполнить до старта.
   * Ни один список не должен молча съехать в другую сторону, поэтому проверяются оба.
   */
  const eagerScreens = imported.filter((name) => name.startsWith('screens/'));
  assert.deepEqual(eagerScreens, [
    'screens/words.js', 'screens/today.js',
  ]);
  const loader = await fs.readFile(new URL('../public/screens.js', import.meta.url), 'utf8');
  const lazy = [...loader.matchAll(/import\(\s*'\.\/(screens\/[^']+)'\s*\)/gu)].map((match) => match[1]);
  assert.deepEqual(lazy, [
    'screens/words-runtime.js', 'screens/grammar.js', 'screens/practice.js', 'screens/ege-hub.js', 'screens/progress.js', 'screens/progress.js', 'screens/profile.js',
    'screens/listening.js', 'screens/reading.js', 'screens/writing.js', 'screens/speaking.js',
    'screens/ege-mock.js',
  ]);
  assert.match(loader, /scr2:loadWords,[\s\S]*scr17:loadWords/u, 'Words and its album share one lazy renderer');
  assert.match(loader, /'aisy-plan':function\(\)\{return import\('\.\/screens\/progress\.js'\)\}/u,
    'the separate plan route reuses the lazy Progress module without entering the initial graph');
  for (const heavy of ['asya-assistant.js', 'voice-tutor.js', 'privacy.js']) {
    assert.ok(!imported.includes(heavy), `${heavy} must stay out of initial JavaScript`);
  }
  for (const screen of eagerScreens) {
    assert.ok(!lazy.includes(screen), `${screen} не может быть одновременно в оболочке и чанком`);
  }
});

test('every frontend module is syntactically valid as an ES module', async () => {
  /*
   * new Function() здесь больше не годится: он разбирает текст как классический скрипт и споткнётся
   * о первый же import. Node разбирает эти файлы ровно так же, как их разберёт браузер.
   */
  for (const path of [frontendApiPath, ...frontendScriptPaths]) {
    assert.doesNotThrow(
      () => execFileSync(process.execPath, ['--check', fileURLToPath(path)], { stdio: 'pipe' }),
      `${path.pathname} должен оставаться корректным ES-модулем`,
    );
  }
});

test('no frontend module relies on a declaration becoming a global name', async () => {
  /*
   * Инлайновый обработчик ищет имя на window. В классическом скрипте оно попадало туда само,
   * в модуле — нет, и клик молча ломается. Разбор обработчиков — единственная проверка,
   * которая это ловит без браузера.
   */
  const report = await analyzeInlineHandlers();
  assert.deepEqual(report.missing, []);
  assert.ok(report.handlers.length > 100, 'разбор обработчиков не должен схлопнуться до пустого списка');
  assert.ok(report.bound.has('tab'), 'window.tab нужен разметке и e2e-сценарию производительности');
  assert.ok(report.bound.has('startApp'), 'window.startApp вызывает e2e-сценарий demo');
});

test('legacy application code delegates network access to the API layer', async () => {
  const { api, script } = await readFrontend();
  assert.doesNotMatch(script, /\bfetch\s*\(/u);
  assert.match(script, /const apiPost=EasyBoostApi\.post/u);
  assert.match(script, /const apiPostBinary=EasyBoostApi\.postBinary/u);
  assert.match(api, /credentials:\s*'same-origin'/u);
  assert.match(api, /requestId/u);
});

test('legacy application script has no duplicate top-level function declarations', async () => {
  const { script } = await readFrontend();
  const guardedNames = [
    'startApp', 'tab', 'checkWriting', 'trWord', 'initReading', 'initGrammar', 'renderG',
    'pickG', 'nextG', 'initListening',
    'logout', 'renderProfile', 'save',
    'genWords', 'initSpeaking', 'r_add', 'setTask', 'lStop',
    'lPlayRaw', 'wSpeak',
  ];
  for (const name of guardedNames) {
    const declarations = script.match(new RegExp(`(?:async\\s+)?function\\s+${name}\\s*\\(`, 'gu')) || [];
    assert.equal(declarations.length, 1, `${name} must have one declaration`);
  }
  assert.doesNotMatch(script, /\bstartApp\s*=\s*(?:async\s+)?function/u);
  assert.match(script, /const START_HOOKS=\[\]/u);
  assert.doesNotMatch(script, /\btab\s*=\s*function/u);
  assert.match(script, /const ROUTE_HOOKS=\[\]/u);
  for (const name of ['logout', 'renderProfile', 'save', 'checkWriting', 'initWords', 'genWords', 'initGrammar', 'initReading', 'r_add', 'initListening', 'setTask', 'initSpeaking', 'lStop', 'lPlayRaw', 'wSpeak']) {
    assert.doesNotMatch(script, new RegExp(`\\b${name}\\s*=\\s*(?:async\\s+)?function`, 'u'));
  }
  for (const removed of ['doLogin', 'doRegister', 'tgInit', 'tgPoll', 'tgClick']) {
    assert.doesNotMatch(script, new RegExp(`(?:async\\s+)?function\\s+${removed}\\s*\\(`, 'u'), `${removed} is removed learner auth UI`);
  }
  assert.doesNotMatch(script, /auth\.(?:startTelegramLogin|checkTelegramLogin)\(/u);
  assert.doesNotMatch(script, /eb_tg_code[^\n]*(?:setInterval|setTimeout)/u);
  assert.match(script, /const PROFILE_HOOKS=\[\]/u);
});

test('legacy prototype screens stay out of the production bundle', async () => {
  const { script } = await readFrontend();
  const removedNames = [
    'showCard', 'flipWord', 'rateCard', 'lOpt', 'resetSpeaking', 'toggleRec', 'playRec',
    'playListen', 'toggleScript',
  ];
  for (const name of removedNames) {
    assert.doesNotMatch(script, new RegExp(`function\\s+${name}\\s*\\(`, 'u'), `${name} is a removed prototype`);
  }
  // These prototypes called a helper that no longer exists and would have thrown if reached.
  assert.doesNotMatch(script, /\bbump\s*\(/u);
  assert.doesNotMatch(script, /\bconst WORDS\s*=/u);
  assert.doesNotMatch(script, /\bconst SPK_Q\s*=/u);
});

test('learner authentication exposes only the cookie session and VK ID first-launch seams', async () => {
  const [auth, app, firstLaunch] = await Promise.all([
    fs.readFile(frontendAuthPath, 'utf8'),
    fs.readFile(new URL('../public/app.js', import.meta.url), 'utf8'),
    fs.readFile(new URL('../public/first-launch.js', import.meta.url), 'utf8'),
  ]);
  for (const endpoint of ['/api/v1/logout', '/api/v1/me']) {
    assert.match(auth, new RegExp(endpoint.replaceAll('/', '\\/'), 'u'));
    assert.doesNotMatch(app, new RegExp(`(?:apiGet|apiPost)\\(['"]${endpoint.replaceAll('/', '\\/')}`, 'u'));
  }
  for (const endpoint of ['/api/v1/login', '/api/v1/register', '/api/v1/tg/start', '/api/v1/tg/check']) {
    const pattern = new RegExp(endpoint.replaceAll('/', '\\/'), 'u');
    assert.doesNotMatch(auth, pattern);
    assert.doesNotMatch(app, pattern);
    assert.doesNotMatch(firstLaunch, pattern);
  }
  assert.match(firstLaunch, /fetchImpl\('\/api\/v1\/auth\/providers',[\s\S]*credentials:\s*'same-origin',[\s\S]*cache:\s*'no-store'/u);
  assert.match(firstLaunch, /VK_LOGIN_START_PATH\s*=\s*'\/api\/v1\/auth\/vk\/start\?response=json'/u);
  assert.match(firstLaunch, /fetchImpl\(VK_LOGIN_START_PATH,[\s\S]*credentials:\s*'same-origin',[\s\S]*cache:\s*'no-store'/u);
  assert.match(firstLaunch, /location\.assign\(authorizationUrl\)/u);
  assert.match(firstLaunch, /target\.origin === VK_AUTHORIZE_ORIGIN && target\.pathname === VK_AUTHORIZE_PATH/u,
    'the server-provided handoff remains constrained to the exact VK authorize endpoint');
  assert.match(auth, /global\.EasyBoostAuth = Object\.freeze/u);
  assert.match(app, /auth\.currentSession\((?:\)|options\))/u);
  assert.doesNotMatch(app, /auth\.(?:login|register|startTelegramLogin|checkTelegramLogin)\(/u);
});

test('VK ID deployment guidance removes callback query secrets from every proxy access log', async () => {
  const deploy = await fs.readFile(new URL('../README_DEPLOY.md', import.meta.url), 'utf8');
  assert.match(deploy, /VK callback и access logs/u);
  assert.match(deploy, /\$request_method \$uri \$server_protocol/u);
  assert.match(deploy, /CDN\/LB\/proxy[\s\S]*без `\?`, `code`, `state` и `device_id`/u);
  assert.match(deploy, /не используйте стандартный `\$request`\/`\$request_uri`/u);
});

test('frontend fonts have system fallbacks and PWA images stay optimized', async () => {
  const html = await fs.readFile(frontendPath, 'utf8');
  assert.match(html, /font-family:Manrope,system-ui,sans-serif/u);
  assert.match(html, /font-family:Nunito,Manrope,sans-serif/u);
  for (const name of ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png']) {
    const image = await fs.stat(new URL(`../public/${name}`, import.meta.url));
    assert.ok(image.size < 50_000, `${name} exceeds the 50 KB PWA image budget`);
  }
});

test('request logs use a pseudonymous internal user identifier', async () => {
  const server = await fs.readFile(serverPath, 'utf8');
  assert.match(server, /createHmac\('sha256', SECRET\)/u);
  assert.equal((server.match(/userId:\s*logUserId\(req\.user\)/gu) || []).length, 2);
});

test('PWA shell is installable and never caches API responses', async () => {
  const { html } = await readFrontend();
  const [manifestText, worker, offline] = await Promise.all([
    fs.readFile(new URL('../public/manifest.json', import.meta.url), 'utf8'),
    fs.readFile(new URL('../public/service-worker.js', import.meta.url), 'utf8'),
    fs.readFile(new URL('../public/offline.html', import.meta.url), 'utf8'),
  ]);
  const manifest = JSON.parse(manifestText);
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
  assert.ok(manifest.icons.some((icon) => icon.sizes === '192x192' && icon.type === 'image/png'));
  assert.ok(manifest.icons.some((icon) => icon.sizes === '512x512' && icon.type === 'image/png'));
  assert.ok(manifest.icons.some((icon) => icon.purpose === 'maskable'));
  assert.match(html, /<link rel="manifest" href="\/manifest\.json">/u);
  assert.equal(worker.includes("function privateControlPath(pathname){return /^\\/(?:api|internal|health)(?:\\/|$)/iu.test(pathname)}"), true,
    'API, internal and health bypass must use one case-insensitive, segment-bounded policy');
  assert.match(worker,
    /function privateControlRequest\(url\)\{return privateControlPath\(url\.pathname\)[\s\S]*?url\.pathname==='\/'&&url\.searchParams\.has\('login_code'\)/u,
    'the exact legacy root callback must bypass the worker before any navigation fallback');
  assert.match(worker, /function responseHasNoStore[\s\S]*?async function putRuntimeResponse/u,
    'generic Cache API writes must reject no-store responses');
  assert.match(worker, /async function refreshVerifiedRootShell/u);
  assert.match(worker, /requestUrl\.pathname!==['"]\/['"]/u);
  assert.match(worker, /data-aisy-app-shell=["']v1["']/u);
  assert.match(worker, /async function offlineNavigation/u);
  // Offline navigation prefers the exact cached document and falls back to the verified root shell.
  assert.match(worker, /const cache=await caches\.open\(CACHE_NAME\);[\s\S]*?cache\.match\(request,\{ignoreSearch:true\}\)/u);
  assert.match(worker, /cache\.match\('\/'\)\|\|cache\.match\('\/offline\.html'\)/u);
  assert.match(worker, /async function currentRuntimeFallback\(request\)\{return \(await caches\.open\(CACHE_NAME\)\)\.match\(request\)\}/u,
    'candidate-owned stable assets must bypass the browser HTTP cache before runtime caching');
  assert.doesNotMatch(worker, /catch\(\(\)=>caches\.match\(request\)\)/u,
    'offline fallback must not search obsolete or foreign caches globally');
  assert.match(worker, /if\(!HAD_ACTIVE_PREDECESSOR\)await self\.skipWaiting\(\)/u);
  assert.match(worker, /const PWA_PARTICIPANT_PREFIX='\/__easyboost\/pwa-learner-shell-v1\/';[\s\S]*?function legacyLearnerShellClient\(client\)\{\s*const url=new URL\(client\.url,self\.location\.origin\);\s*return url\.origin===self\.location\.origin&&\(url\.pathname==='\/'\|\|url\.pathname==='\/index\.html'\)\s*\}[\s\S]*?async function participatingWindowClients\(\)\{\s*const windows=await self\.clients\.matchAll\(\{type:'window',includeUncontrolled:true\}\);\s*const registered=await markedClientIds\(PWA_PARTICIPANT_PREFIX\);\s*return windows\.filter\(client=>legacyLearnerShellClient\(client\)\|\|registered\.has\(client\.id\)\)\s*\}/u,
    'only legacy shell roots and explicitly registered learner-shell clients may join update quorum');
  assert.match(worker, /async function updateConsentQuorumReached\(\)\{\s*const windows=await participatingWindowClients\(\);\s*const consenting=await markedClientIds\(PWA_CONSENT_PREFIX\);\s*return windows\.every\(client=>consenting\.has\(client\.id\)\)\s*\}/u,
    'a shared-scope worker must wait until every live same-origin tab explicitly consents');
  assert.match(worker, /async function consentToUpdate[\s\S]*?if\(await releaseIsActivated\(\)\)\{await client\.navigate\(client\.url\);return\}[\s\S]*?if\(!await requestActivationWhenQuorum\(\)\)[\s\S]*?WAITING_FOR_OTHER_TABS[\s\S]*?recheckUpdateConsentQuorum/u,
    'consent must preserve predecessor tabs until quorum, then activate once without duplicate navigation');
  assert.match(worker, /function recheckUpdateConsentQuorum[\s\S]*?UPDATE_QUORUM_RECHECK_ATTEMPTS[\s\S]*?requestActivationWhenQuorum/u,
    'closing the final nonconsenting task tab must be noticed without another user click');
  assert.match(worker, /markClient\(prefix,client\)[\s\S]*?new Response\(RELEASE_VERSION\)/u,
    'client state markers may store only a release token, never the private client URL');
  assert.doesNotMatch(worker, /cache\.put\('\/'\s*,\s*response\.clone\(\)\)/u,
    'a non-root navigation must never overwrite the verified root app shell');
  assert.match(worker, /self\.clients\.claim\(\)/u);
  assert.equal((offline.match(/<script\b/giu) || []).length, 1);
  assert.match(offline, /<script src="\/theme-prepaint\.js"><\/script>/u);
  assert.doesNotMatch(offline.replace('<script src="/theme-prepaint.js"></script>', ''), /<script|onclick=/iu);
});

test('progress is snapshotted locally so an offline start is not a blank slate', async () => {
  const [app, store] = await Promise.all([
    fs.readFile(new URL('../public/app.js', import.meta.url), 'utf8'),
    fs.readFile(new URL('../public/store.js', import.meta.url), 'utf8'),
  ]);
  // Every save writes the snapshot, in server mode too — not only the sync queue.
  assert.match(app, /store\.saveLocal\(currentUser,S,ADOPTED_OWNER_GENERATION,\{wordWorkflowWrite:options\.wordWorkflowWrite===true\}\);\s*if\(SRV\)\{\s*clearTimeout/u);
  // The journal must be durable before its edit becomes visible. Deletion also publishes the new revision first.
  assert.match(app, /if\(SRV&&!store\.appendReadingWordEdit\(owner,edit\)\)return false;\s*(?:\/\/[^\r\n]*\r?\n\s*)?const projection=SRV&&publishDeletion\?storeReadingWordProjection\(owner,latest,projected\):projected;\s*if\(projection\)projectReadingWords\(state,projection\);/u);
  // A failed /api/v1/progress must never reset the visible state to defaults.
  assert.doesNotMatch(app, /catch\(e\)\{S=fillDefaults\(\{\}\)\}/u);
  assert.match(app, /apiResponseOwner\(served\)!==startOwner/u);
  assert.doesNotMatch(app, /delete progressState\.owner/u);
  assert.match(app, /let currentlyQueued=store\.sync\.pendingModules\(\),refreshed=false;[\s\S]*S=store\.restore\(currentUser,served,currentlyQueued,ADOPTED_OWNER_GENERATION\)/u);
  assert.match(store, /function restore\(username, serverState, pendingModules, ownerGeneration\)/u);
});

test('frontend keeps zoom, keyboard focus and assistive announcements accessible', async () => {
  const { html, script } = await readFrontend();
  assert.doesNotMatch(html, /user-scalable\s*=\s*no|maximum-scale\s*=\s*1/iu);
  assert.match(html, /viewport-fit=cover/u);
  assert.match(html, /:focus-visible/u);
  assert.match(html, /prefers-reduced-motion/u);
  const editor = [...html.matchAll(/<textarea\b[^>]*>/giu)]
    .map((match) => match[0])
    .find((openingTag) => attributeValue(openingTag, 'id') === 'w_editor');
  assert.ok(editor, 'Writing editor must remain a semantic textarea');
  const editorLabel = associatedLabel(html, 'w_editor');
  assert.ok(editorLabel, 'Writing editor must retain an associated visible label');
  assert.equal(editorLabel[2].trim(), 'Письменный ответ');
  assert.match(script, /setAttribute\('aria-live',\s*'polite'\)/u);
});

test('new production users start with zero real progress', async () => {
  const { script } = await readFrontend();
  assert.doesNotMatch(script, /learned==null\?320|streak\|\|7|dayMin\|\|18/u);
  assert.match(script, /state\.learned = state\.learned == null \? 0 : state\.learned/u);
  assert.match(script, /state\.prog = state\.prog \|\| \{ words: 0, gram: 0, read: 0, listen: 0, write: 0, speak: 0 \}/u);
});

test('progress sync queues the latest state and retries when connectivity returns', async () => {
  const sync = await fs.readFile(new URL('../public/sync.js', import.meta.url), 'utf8');
  assert.match(sync, /easyboost_pending_modules_v3/u);
  assert.match(sync, /LEGACY_STORAGE_KEY='easyboost_pending_modules_v2'/u);
  assert.match(sync, /store\.owners\[ownerKey\]=\{modules:merged,queuedAt:Date\.now\(\),ownerGeneration:ownerAuthGeneration\}/u);
  assert.match(sync, /navigator\.onLine===false/u);
  assert.match(sync, /window\.addEventListener\('online',flush\)/u);
  assert.match(sync, /EasyBoostApi\.post\('\/api\/v1\/progress\/modules',\{owner:ownerKey,modules:modules\},true\)/u);
  const delivery = sync.slice(sync.indexOf('async function sendModules('), sync.indexOf('function moduleAttemptQueueEntry('));
  assert.match(delivery, /locks\.request\('easyboost-progress-send:'[\s\S]*const queued=readPending\(ownerKey\);[\s\S]*const original=\(pendingMatchesOwner\(queued,ownerKey\)&&queued\.modules\)\|\|\{\};[\s\S]*await EasyBoostApi\.post/u);
  assert.match(delivery, /const modules=projectListeningModules\(synchronizedModules\(original\),ownerKey,expectedGeneration\);/u);
  assert.match(delivery, /await EasyBoostApi\.post[\s\S]*withGrammarQueueLock\(function\(\)\{[\s\S]*clearPending\(ownerKey,original\)[\s\S]*applyBaseline\(modules\)/u);
  assert.doesNotMatch(delivery, /queueModules\(/u, 'a failed delivery leaves the newer durable queue alone');
  assert.match(sync, /sendModules\(ownerKey,expectedGeneration\)\.catch\(function\(\)\{return false\}\)/u);
  assert.match(sync, /pendingMatchesOwner\(pending,ownerKey\)&&pending\.modules/u);
  assert.match(sync, /easyboost_pending_module_attempts_v1/u);
  assert.match(sync, /candidate=\{\.\.\.clone\(attempt\),_ownerGeneration:expectedGeneration\}/u);
  assert.match(sync, /availableModuleAttemptSlots\(ownerKey\)<1.*status:'queue_full'/u);
  assert.match(sync, /MAX_PENDING_ATTEMPTS[\s\S]*-ownerAttempts\(readAttemptStore\(\),ownerKey\)\.length-2\*ownerAttempts\(readAttemptStore\(READING_FULL_STORAGE_KEY\),ownerKey\)\.length/u);
  assert.doesNotMatch(sync, /attempts\.slice\(-MAX_PENDING_ATTEMPTS\)/u);
  assert.match(sync, /setOwner/u);
  assert.match(sync, /MAX_ATTEMPT_BYTES=20_000/u);
  const profile = await fs.readFile(new URL('../public/screens/profile.js', import.meta.url), 'utf8');
  assert.match(profile, /EasyBoostSync\?\.deleteOwner\(/u);
});

test('module progress endpoint merges validated keys instead of replacing the document', async () => {
  const [progress, postgres] = await Promise.all([
    fs.readFile(progressRoutePath, 'utf8'),
    fs.readFile(new URL('../storage/postgres-repository.js', import.meta.url), 'utf8'),
  ]);
  assert.match(progress, /router\.post\('\/api\/v1\/progress\/modules', auth/u);
  assert.match(progress, /validateProgress\(modules\)/u);
  assert.match(postgres, /\(COALESCE\(user_progress\.data, '\{\}'::jsonb\) - 'grammarRunner'\) \|\| EXCLUDED\.data/u);
});

test('frontend maps network, auth, subscription, limit and provider errors separately', async () => {
  const { api, script } = await readFrontend();
  assert.match(api, /code === 'NETWORK_ERROR'/u);
  assert.match(api, /status === 401/u);
  assert.match(api, /status === 402 \|\| status === 403/u);
  assert.match(api, /status === 429/u);
  assert.match(api, /context === 'telegram'/u);
  assert.match(api, /context === 'ai'/u);
  assert.doesNotMatch(script, /Сервер недоступен/u);
});

test('AI, TTS and STT endpoints return stable public error codes', async () => {
  const [ai, media, subscriptionMiddleware] = await Promise.all([
    fs.readFile(aiRoutePath, 'utf8'),
    fs.readFile(mediaRoutePath, 'utf8'),
    fs.readFile(new URL('../middleware/subscription.js', import.meta.url), 'utf8'),
  ]);
  const routes = `${ai}
${media}`;
  for (const code of ['AI_NOT_CONFIGURED', 'TTS_UNAVAILABLE', 'STT_NOT_CONFIGURED', 'STT_PROVIDER_UNAVAILABLE', 'STT_UNAVAILABLE']) {
    assert.match(routes, new RegExp(`code: '${code}'`, 'u'));
  }
  assert.match(routes, /'AI_PROVIDER_UNAVAILABLE'/u);
  assert.match(subscriptionMiddleware, /code: 'AI_BUDGET_EXHAUSTED'/u);
  assert.doesNotMatch(routes, /res\.status\((?:502|503)\)\.json\(\{ error: '(?:ИИ|Озвучка|STT)[^']*' \+ /u);
});

test('validated generated content is cached before external AI budget checks', async () => {
  const ai = await fs.readFile(aiRoutePath, 'utf8');
  const cacheLookup = ai.indexOf('const stored = await getGeneratedTask(username, requestHash)');
  const budgetCheck = ai.indexOf('if (!await hasAiBudget())', cacheLookup);
  const providerCall = ai.indexOf('const response = await askProvider(provider', cacheLookup);
  assert.ok(cacheLookup > 0 && budgetCheck > cacheLookup && providerCall > budgetCheck);
  assert.match(ai, /saveGeneratedTask\(username/u);
  assert.match(ai, /promptVersion: CONTENT_PROMPT_VERSION, input/u);
});

test('audio endpoints enforce upload controls, timeouts and no-store browser responses', async () => {
  const [media, frontend, transcription] = await Promise.all([
    fs.readFile(mediaRoutePath, 'utf8'),
    /* Запись голоса живёт в чанке экрана говорения. */
    fs.readFile(new URL('../public/screens/speaking.js', import.meta.url), 'utf8'),
    fs.readFile(new URL('../audio/xai-transcription.js', import.meta.url), 'utf8'),
  ]);
  assert.match(media, /validateAudioUpload\(req\.headers\['content-type'\], buf, config\.ai\.sttMaxBytes\)/u);
  assert.match(media, /transcribeXaiAudio\([\s\S]*timeoutMs: config\.ai\.sttTimeoutMs/u);
  assert.match(transcription, /controller\.abort\(\)/u);
  assert.match(transcription, /Promise\.race\(\[request\(\), deadline\]\)/u,
    'the shared transcription deadline must include response-body reading');
  assert.match(media, /pruneAudioCache\(TTS_DIR/u);
  assert.match(media, /Cache-Control', 'no-store, max-age=0'/u);
  assert.match(media, /Pragma', 'no-cache'/u);
  assert.match(media, /Expires', '0'/u);
  assert.doesNotMatch(media, /Cache-Control', '(?:public|private), max-age=/u);
  assert.match(frontend, /function spDeleteRecording\(/u);
  assert.match(frontend, /function spFlagTranscript\(/u);
  assert.match(frontend, /полноту чтения, беглость распознавания/u);
  assert.match(frontend, /Интонация и отдельные фонемы в балл не входили/u);
});

test('production documentation covers local setup, API, database and operations', async () => {
  const paths = ['../README.md', '../docs/openapi.yaml', '../docs/DATABASE_SCHEMA.md', '../docs/AI_OPERATIONS.md', '../docs/KEY_ROTATION.md', '../docs/SUPPORT.md', '../docs/KNOWN_LIMITATIONS.md', '../docs/TELEGRAM_ADMIN.md', '../docs/AI_QUALITY.md'];
  const documents = await Promise.all(paths.map((path) => fs.readFile(new URL(path, import.meta.url), 'utf8')));
  assert.match(documents[0], /npm ci[\s\S]*npm run check[\s\S]*npm test/u);
  for (const route of ['/health/live', '/health/ready', '/api/v1/tg/start', '/api/v1/me', '/api/v1/account/export', '/api/v1/account', '/api/v1/privacy/consent', '/api/v1/progress/modules', '/api/v1/module-attempts', '/api/v1/word-progress', '/api/v1/error-bank', '/api/v1/ai/generate-content', '/api/v1/ai/evaluate-writing', '/api/v1/ai/evaluate-speaking', '/api/v1/ai/generate-speaking-sample', '/api/v1/tts', '/api/v1/stt']) {
    assert.match(documents[1], new RegExp(route.replaceAll('/', '\\/'), 'u'));
  }
  assert.match(documents[1], /\/api\/v1\/account:[\s\S]*?delete:[\s\S]*?required: \[confirmation, owner\][\s\S]*?OWNER_CHANGED/u);
  assert.match(documents[2], /user_progress/u);
  assert.match(documents[2], /журнал пользовательских прогонов/u);
  assert.match(documents[2], /provider, model, prompt_version/u);
  assert.match(documents[3], /WRITING_PROMPT_VERSION/u);
  assert.match(documents[4], /JWT_SECRET/u);
  assert.match(documents[5], /requestId/u);
  assert.match(documents[6], /Известные ограничения/u);
  assert.match(documents[7], /TELEGRAM_BOT_TOKEN/u);
  assert.match(documents[8], /quality:release/u);
  assert.match(documents[8], /не импортируется автоматически в золотой набор/u);
});

test('privacy UI separates text and voice consent and explains external processing', async () => {
  const [script, policy, retention, server, users] = await Promise.all([
    fs.readFile(new URL('../public/privacy.js', import.meta.url), 'utf8'),
    fs.readFile(new URL('../public/privacy.html', import.meta.url), 'utf8'),
    fs.readFile(new URL('../docs/DATA_RETENTION.md', import.meta.url), 'utf8'),
    fs.readFile(serverPath, 'utf8'),
    fs.readFile(usersRoutePath, 'utf8'),
  ]);
  assert.match(script, /id="privacyText" type="checkbox"/u);
  assert.match(script, /id="privacyVoice" type="checkbox"/u);
  assert.match(script, /xAI[\s\S]*Groq/u);
  assert.match(script, /\/api\/v1\/privacy\/consent/u);
  assert.match(policy, /экспериментальном режиме/u);
  assert.match(policy, /не является экспертным заключением/u);
  assert.match(policy, /не является официальн/u);
  assert.match(policy, /Сроки хранения/u);
  assert.match(policy, /не считаются анонимными/u);
  assert.match(policy, /не попадают автоматически в золотой набор/u);
  assert.match(policy, /Версия раскрытия: 2026-08-26-vk-id-v1/u);
  const pagePolicyVersion = policy.match(/Версия раскрытия: ([\w-]+)/u)?.[1];
  const serverPolicyVersion = server.match(/const PRIVACY_POLICY_VERSION = '([^']+)'/u)?.[1];
  assert.equal(pagePolicyVersion, serverPolicyVersion,
    'published disclosure and consent API authority must use the same current policy version');
  assert.match(users, /current_policy_version: privacyPolicyVersion/u);
  assert.match(policy, /Проект документа[^<]*требуется юридическая проверка/u);
  assert.match(policy, /голоса несовершеннолетних[^<]*профильным юристом/u);
  assert.match(policy, /VK ID — внешний поставщик входа/u);
  assert.match(policy, /стабильный идентификатор пользователя VK ID[\s\S]*отображаемое имя/u);
  assert.match(policy, /не сохраняет access token или refresh token/u);
  assert.match(policy, /данные идентификации VK ID[\s\S]*экспортировать/u);
  assert.match(policy, /записью внешней идентификации[\s\S]*можно удалить/u);
  assert.match(policy, /ранее созданных или связанных ученических аккаунтов[\s\S]*Telegram/u);
  assert.match(policy, /отдельный Telegram-контур[\s\S]*администрирования/u);
  assert.match(retention, /Идентификация VK ID[\s\S]*identity_subject[\s\S]*display_name/u);
  assert.match(retention, /access token и refresh token не сохраняются/u);
  assert.match(retention, /Одноразовые PKCE-транзакции VK ID/u);
  assert.match(retention, /псевдонимизац/u);
  assert.match(retention, /очистк[аи] свободного текста/u);
  assert.match(retention, /отдельн.*человеческ.*размет/u);
});

test('frontend has no learning demo entry point or demo-only persistence and AI branches', async () => {
  const { combined } = await readFrontend();
  assert.doesNotMatch(combined, /\bDEMO_MODE\b/u);
  assert.doesNotMatch(combined, /\bstartDemo\b/u);
  assert.doesNotMatch(combined, /\bdemo_btn\b/u);
  assert.doesNotMatch(combined, /\bdemo_banner\b/u);
  assert.doesNotMatch(combined, /Попробовать демо|Демо · войти|демо-режим/iu);
});

test('public startApp cannot accept a caller-supplied access decision', async () => {
  const app = await fs.readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /async function startApp\(\)\{\s*return runAuthTransition\(async function\(\)\{\s*const access=await checkLearningAccess\(\)/u);
  assert.doesNotMatch(app, /function startApp\([^)]*(?:session|access|profile)/iu);
});
