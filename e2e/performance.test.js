// Section 19: measures the Core Web Vitals the specification names on an active server session.
// Kept apart from the functional E2E suite because timing is noisy: a slow machine must not fail the
// functional suite, and this run reports numbers even when it passes.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createReleaseServerEnvironment } from './aisy-learner-release-safety.js';
import { createActiveSubscriptionPage } from './browser-server-harness.js';

const projectDirectory = fileURLToPath(new URL('..', import.meta.url));
const serverPath = fileURLToPath(new URL('../server.js', import.meta.url));

// Thresholds straight from section 19; the first-load weight comes from the performance spec.
const BUDGET = {
  lcpMs: 2500, cls: 0.1, inpMs: 200, firstLoadKb: 150,
  adaptiveOverviewMs: 1500, adaptivePreviewMs: 1500,
};
const FIRST_LOAD_ONLY = process.argv.includes('--first-load-only');

// Раздел 4.2 спеки: код этих экранов приезжает по требованию, при первом переходе на него, и не
// имеет права участвовать в первой загрузке — на этом держится её вес.
const LAZY_SCREENS = [
  'screens/words-runtime.js', 'screens/listening.js', 'screens/reading.js',
  'screens/writing.js', 'screens/speaking.js', 'screens/ege-mock.js',
];
// Эти небольшие общие модули обязаны приехать сразу. Тяжёлый Grammar renderer/catalog остаётся
// доступным на первом offline-переходе через install-cache service worker, но не разбирается на
// каждой первой загрузке. Проверяются оба списка, чтобы offline closure и initial graph не
// подменяли друг друга.
const SHELL_SCREENS = ['screens/words.js', 'modules/grammar.js', 'modules/exam.js', 'modules/listening.js'];
const SMALL_SHELL_SCRIPT = 'grammar-mission-review-policy.js';
const COMPRESSION_THRESHOLD_BYTES = 1024;
// These capabilities remain reachable and offline-honest, but their implementation is below the
// first learner screen. Keeping this list executable prevents a later static import from silently
// making Practice, EGE, Asya or the heavy subject domains part of every session.
const LAZY_FIRST_LOAD_MODULES = [
  'asya-assistant.js', 'voice-tutor.js', 'realtime-transport.js',
  'screens/grammar.js', 'grammar-catalog.js', 'grammar-catalog-content.js',
  'screens/practice.js', 'modules/practice.js',
  'screens/ege-hub.js', 'modules/ege-hub.js',
  'modules/reading.js', 'listening-pilot-v1.js', 'modules/writing.js',
  'modules/speaking.js',
  'screens/progress.js', 'modules/progress.js',
  'screens/profile.js', 'privacy.js',
  'adaptive-session-runtime.js',
];

/*
 * Сервер отдаёт `dist/public`, если сборка есть, и `public/` иначе — замер должен идти по тому же
 * правилу. В сборке имя файла больше ничего не говорит: Vite переименовывает чанки в хешированные
 * имена, а четыре статических экрана вовсе растворяются в точке входа. Поэтому экран сопоставляется с
 * файлом по манифесту сборки, а на исходниках соответствие тождественно.
 *
 * Правило от этого не слабеет, а становится точнее: ленивый экран уезжает в отдельный чанк, и его
 * появление при старте видно; статический попадает в точку входа, и его исчезновение оттуда —
 * тоже. Оба списка проверяются, чтобы ни один не съехал молча в свою сторону.
 */
async function servedScreenFiles() {
  const screens = [...LAZY_SCREENS, ...SHELL_SCREENS, ...LAZY_FIRST_LOAD_MODULES];
  let modules = null;
  try {
    const manifest = await fs.readFile(new URL('../dist/public/asset-manifest.json', import.meta.url), 'utf8');
    await fs.access(new URL('../dist/public/index.html', import.meta.url));
    modules = JSON.parse(manifest).modules;
  } catch {
    // Сборки нет — сервер отдаёт исходники, и каждый экран остаётся отдельным файлом.
  }
  const files = new Map();
  for (const screen of screens) {
    const file = modules ? modules[screen] : screen;
    if (!file) throw new Error(`Манифест сборки не знает, в какой файл попал ${screen}`);
    files.set(screen, `/${file}`);
  }
  const smallScript = modules ? modules[SMALL_SHELL_SCRIPT] : SMALL_SHELL_SCRIPT;
  if (!smallScript) throw new Error('Missing built Grammar Missions policy');
  return { files, built: Boolean(modules), smallScript: `/${smallScript}` };
}

async function findAvailablePort() {
  const listener = net.createServer();
  await new Promise((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', resolve);
  });
  const { port } = listener.address();
  await new Promise((resolve, reject) => listener.close((error) => (error ? reject(error) : resolve())));
  return port;
}

async function waitForReady(baseUrl, child, output) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Server exited early.\n${output.join('')}`);
    try {
      if ((await fetch(`${baseUrl}/health/ready`)).ok) return;
    } catch {
      // Connection failures are expected while the child process starts.
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Server did not become ready.\n${output.join('')}`);
}

async function stopProcess(child) {
  if (child.exitCode !== null) return;
  child.kill('SIGTERM');
  await Promise.race([
    new Promise((resolve) => child.once('exit', resolve)),
    new Promise((resolve) => setTimeout(resolve, 3_000)),
  ]);
  if (child.exitCode === null) child.kill('SIGKILL');
}

async function gzipTransfer(url) {
  return new Promise((resolve, reject) => {
    const request = http.get(url, { headers: { 'Accept-Encoding': 'gzip' } }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => resolve({
        status: response.statusCode,
        encoding: String(response.headers['content-encoding'] || 'identity').toLowerCase(),
        bytes: Buffer.concat(chunks).length,
      }));
    });
    request.on('error', reject);
  });
}

async function chromeExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].filter(Boolean);
  for (const candidate of candidates) {
    try { await fs.access(candidate); return candidate; } catch { /* try the next one */ }
  }
  return undefined;
}

// Collectors are installed before navigation so the very first paint is observed.
// Each observer is isolated: an entry type this browser build does not support must not stop the
// others from registering, and must never break the page under measurement.
const COLLECTOR = `
  window.__vitals = { lcp: 0, cls: 0, interactions: new Map(), unsupported: [] };
  function watch(type, options, handle) {
    try {
      new PerformanceObserver((list) => { for (const entry of list.getEntries()) handle(entry); })
        .observe({ type, buffered: true, ...options });
    } catch (error) {
      window.__vitals.unsupported.push(type);
    }
  }
  watch('largest-contentful-paint', {}, (entry) => { window.__vitals.lcp = entry.startTime; });
  // Only shifts the user did not cause count against CLS.
  watch('layout-shift', {}, (entry) => { if (!entry.hadRecentInput) window.__vitals.cls += entry.value; });
  // INP is measured per interaction, not per event: one tap fires pointerdown, pointerup and
  // click, and they share an interactionId. Only the slowest event of a group counts.
  watch('event', { durationThreshold: 16 }, (entry) => {
    if (!entry.interactionId) return;
    const worst = window.__vitals.interactions.get(entry.interactionId) || 0;
    window.__vitals.interactions.set(entry.interactionId, Math.max(worst, entry.duration));
  });
`;

// Вес первой загрузки снимается на отдельном контексте и до любой навигации по экранам: суммировать
// ресурсы после обхода экранов нельзя — в сумму попадут чанки, которые ученик как раз и не платит
// при старте.
//
// Service worker выключен намеренно, и это не осторожность, а условие измеримости: он забирает
// себе все запросы страницы, и тогда `transferSize` равен нулю, `deliveryType` — `cache`, а
// `encodedBodySize` показывает несжатый размер. Байт по сети в таком замере нет вообще, а запрос
// чанка в нём не отличить от попадания в кэш.
async function measureFirstLoad(browser, baseUrl, smallScript) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    const requestedScripts = new Set();
    page.on('request', (request) => {
      const url = request.url();
      if (!url.startsWith(baseUrl)) return;
      const { pathname } = new URL(url);
      if (pathname.endsWith('.js')) requestedScripts.add(pathname);
    });
    const sessionProbe = page.waitForResponse((response) => response.url().endsWith('/api/v1/me'), { timeout: 15_000 })
      .catch(() => null);
    await page.goto(baseUrl, { waitUntil: 'load' });
    await sessionProbe;
    // Оболочка ставит подготовку главного экрана после первого кадра; ждём дольше этого, чтобы
    // запоздавший запрос чанка попал в замер, а не остался за его границей.
    await page.waitForTimeout(1_000);

    // Resource Timing нужен для точного состава и decoded size. Вес бюджета снимается отдельными
    // запросами каждого реально загруженного JS с Accept-Encoding: gzip: Chromium по умолчанию
    // предпочитает Brotli, поэтому encodedBodySize нельзя называть gzip.
    const scripts = await page.evaluate((origin) => performance.getEntriesByType('resource')
      .filter((entry) => entry.name.startsWith(origin) && entry.name.endsWith('.js'))
      .map((entry) => ({ pathname: new URL(entry.name).pathname, decoded: entry.decodedBodySize || 0 })), baseUrl);
    const transfers = await Promise.all([...requestedScripts].sort().map(async (pathname) => ({
      pathname, ...(await gzipTransfer(`${baseUrl}${pathname}`)),
    })));
    assert.deepEqual(transfers.filter((transfer) => transfer.status !== 200), [],
      `gzip first-load probe received a non-success response: ${JSON.stringify(transfers)}`);
    assert.deepEqual(transfers.filter((transfer) => !['gzip', 'identity'].includes(transfer.encoding)), [],
      `gzip first-load probe received another encoding: ${JSON.stringify(transfers)}`);
    // The tiny shared Grammar Missions policy is preloaded by the receipt outbox and album.
    // Express serves scripts smaller than 1 KiB without compression. Count those bytes too.
    const uncompressedPaths = ['/theme-prepaint.js', smallScript];
    const uncompressed = transfers.filter(({ encoding }) => encoding === 'identity');
    assert.deepEqual(uncompressed.filter(({ pathname, bytes }) => (
      !uncompressedPaths.includes(pathname) || bytes >= COMPRESSION_THRESHOLD_BYTES
    )), [], 'only the identified shell scripts may remain identity encoded below the compression threshold');
    assert.ok(uncompressed.some(({ pathname }) => pathname === '/theme-prepaint.js'),
      'the classic prepaint script must be delivered at startup');
    assert.ok(transfers.some((transfer) => transfer.encoding === 'gzip'),
      'the initial module entry was not served with the requested gzip encoding');
    return {
      bytes: transfers.reduce((total, transfer) => total + transfer.bytes, 0),
      unpackedBytes: scripts.reduce((total, script) => total + script.decoded, 0),
      files: scripts.length,
      requestedScripts,
      transfers,
    };
  } finally {
    await context.close();
  }
}

// Opens a real session, makes the review call take a second, and times how long the interface
// waits before telling the student that something is happening.
async function measureAiLoadingState(browser, baseUrl, jwtSecret) {
  // This probe measures live interaction latency, not cache behavior. Blocking the worker also
  // prevents the first-install controllerchange reload from destroying an in-flight measurement.
  const harness=await createActiveSubscriptionPage(browser,{
    baseUrl,username:'perfuser',jwtSecret,contextOptions:{serviceWorkers:'block'},
  });
  const context=harness.context;
  try {
    const page=harness.page;
    await page.route('**/api/v1/ai/evaluate-writing', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 'AI_UNAVAILABLE', message: 'stub' } }) });
    });
    const probe = page.waitForResponse((response) => response.url().endsWith('/api/v1/me'), { timeout: 15_000 }).catch(() => null);
    await page.goto(baseUrl, { waitUntil: 'load' });
    await probe;
    await page.locator('#scr1.on').waitFor({ state: 'visible', timeout: 15_000 });

    const goal = await page.evaluate(async () => {
      const response = await fetch('/api/v1/adaptive-learning/goal', {
        method: 'PUT', credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID(),
          'X-EasyBoost-Expected-Owner': 'perfuser',
        },
        body: JSON.stringify({
          targetExam: 'ege_english', targetScore: 85,
          examDate: '2027-06-01', weeklyMinutes: 300,
        }),
      });
      return { status: response.status, body: await response.json() };
    });
    assert.ok([200, 201].includes(goal.status), `adaptive performance goal failed: ${JSON.stringify(goal.body)}`);
    const diagnostic = await page.evaluate(async () => {
      const request = async (pathName, body, key) => {
        const response = await fetch(pathName, {
          method: 'POST', credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json', 'Idempotency-Key': key,
            'X-EasyBoost-Expected-Owner': 'perfuser',
          },
          body: JSON.stringify(body),
        });
        return { status: response.status, body: await response.json() };
      };
      let current = await request(
        '/api/v1/adaptive-learning/diagnostics/start',
        { depth: 'short' },
        crypto.randomUUID(),
      );
      let answer = 0;
      while (current.body.diagnostic.status === 'in_progress') {
        answer += 1;
        current = await request(
          `/api/v1/adaptive-learning/diagnostics/${current.body.diagnostic.id}/answers`,
          { itemId: current.body.item.id, choiceId: current.body.item.choices[0].id },
          crypto.randomUUID(),
        );
        if (current.status !== 201) return current;
      }
      return request(
        `/api/v1/adaptive-learning/diagnostics/${current.body.diagnostic.id}/complete`,
        {},
        crypto.randomUUID(),
      );
    });
    assert.equal(diagnostic.status, 201, `adaptive performance diagnostic failed: ${JSON.stringify(diagnostic.body)}`);
    await page.locator('#aisy-shell-profile').click();
    await page.locator('#scr11.on #profile_adaptive_plan').waitFor({ state: 'visible', timeout: 5_000 });
    const overviewStartedAt = Date.now();
    await page.locator('#profile_adaptive_plan').click();
    await page.locator('#adaptive_forecast:not([hidden])').waitFor({ state: 'visible', timeout: 5_000 });
    await page.waitForFunction(() => document.querySelectorAll('#adaptive_weekly_allocation > div').length === 6);
    const adaptiveOverviewMs = Date.now() - overviewStartedAt;
    await page.locator('input[name="adaptive_session_duration"][value="60"]').check({ force: true });
    const previewStartedAt = Date.now();
    const previewResponse = page.waitForResponse((response) => (
      response.request().method() === 'POST'
        && response.url().endsWith('/api/v1/adaptive-learning/sessions/preview')
    ));
    await page.locator('#adaptive_session_preview').click();
    const previewHttpResponse = await previewResponse;
    assert.equal(previewHttpResponse.status(), 200);
    const preview = (await previewHttpResponse.json()).preview;
    await page.locator('#adaptive_session_blocks li').first().waitFor({ state: 'visible', timeout: 5_000 });
    const adaptivePreviewMs = Date.now() - previewStartedAt;
    assert.equal(preview.blocks.reduce((sum, block) => sum + block.plannedMinutes, 0), 60);
    await page.evaluate(() => window.tab('scr1'));
    await page.locator('#scr1.on').waitFor({ state: 'visible', timeout: 5_000 });

    await page.getByRole('navigation', { name: 'Основные разделы' })
      .getByRole('button', { name: 'Практика', exact: true }).click();
    await page.locator('#aisy-practice.on').waitFor({ state: 'visible', timeout: 5_000 });
    await page.locator('.practice-row[data-skill="writing"] button').click();
    await page.locator('#scr8.on').waitFor({ state: 'visible', timeout: 5_000 });
    await page.getByRole('textbox', { name: 'Письменный ответ' })
      .fill(Array.from({ length: 105 }, (_, index) => `word${index + 1}`).join(' '));

    const evaluateButton = page.getByRole('button', { name: 'Проверить с ИИ' });
    await evaluateButton.evaluate((button) => {
      window.__writingLoadingTiming = { inputAt: null, observedFrameAt: null };
      button.addEventListener('click', (event) => {
        const timing = window.__writingLoadingTiming;
        timing.inputAt = event.timeStamp;
        const visible = () => {
          const waiting = document.querySelector('#scr13.on');
          if (!waiting?.getClientRects().length) return false;
          const style = getComputedStyle(waiting);
          return style.visibility !== 'hidden' && Number(style.opacity) > 0;
        };
        const observeFrame = () => {
          if (visible()) requestAnimationFrame(() => {
            if (visible()) timing.observedFrameAt = performance.now();
            else if (performance.now() - timing.inputAt < 3000) requestAnimationFrame(observeFrame);
          });
          else if (performance.now() - timing.inputAt < 3000) requestAnimationFrame(observeFrame);
        };
        requestAnimationFrame(observeFrame);
      }, { once: true, capture: true });
    });
    const driverStartedAt = Date.now();
    await evaluateButton.click();
    await page.locator('#scr13.on').waitFor({ state: 'visible', timeout: 3_000 });
    await page.waitForFunction(() => Number.isFinite(window.__writingLoadingTiming?.observedFrameAt), null, { timeout: 3_000 });
    const loadingDelayMs = await page.evaluate(() => window.__writingLoadingTiming.observedFrameAt - window.__writingLoadingTiming.inputAt);
    assert.ok(Number.isFinite(loadingDelayMs) && loadingDelayMs >= 0, 'the input timestamp and frame must share the browser clock');
    // Playwright may wait for the preceding route animation before dispatching a
    // click. event.timeStamp retains input-queue delay; two RAFs give the visible
    // state a rendering opportunity before the second-frame observation.
    console.log(`performance: вызов драйвера до наблюдения экрана ${Date.now() - driverStartedAt}ms; от input timestamp до второго видимого кадра ${loadingDelayMs.toFixed(1)}ms`);
    return {
      loadingDelayMs,
      adaptiveOverviewMs,
      adaptivePreviewMs,
    };
  } finally {
    await context.close();
  }
}

// Every budget is measured and printed before anything fails, so one exceeded metric never hides
// the state of the others.
const exceeded = [];

function report(name, value, budget, unit, digits = unit === 'ms' ? 0 : 3) {
  const within = value <= budget;
  const shown = `${value.toFixed(digits)}${unit}`;
  console.log(`performance: ${name} = ${shown} (бюджет ${budget}${unit}) — ${within ? 'ok' : 'ПРЕВЫШЕНО'}`);
  if (!within) exceeded.push(`${name}: ${shown} при бюджете ${budget}${unit}`);
}

async function run() {
  let temporaryDirectory;
  let child;
  let browser;
  try {
    const executablePath = await chromeExecutable();
    browser = await chromium.launch({ headless: true, executablePath });

    temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'easyboost-perf-'));
    const port = await findAvailablePort();
    const baseUrl = `http://127.0.0.1:${port}`;
    const dataFile = path.join(temporaryDirectory, 'data.json');
    await fs.writeFile(dataFile, JSON.stringify({
      users: {
        perfuser: {
          created: Date.now(),
          sub_until: Date.now() + 86_400_000,
          privacy_consent: { text_processing: true, voice_processing: true, policy_version: '2026-08-26-vk-id-v1', updated_at: Date.now() },
        },
      },
    }), 'utf8');
    const jwtSecret = 'e2e-test-secret-with-at-least-32-characters';
    const output = [];
    child = spawn(process.execPath, [serverPath], {
      cwd: projectDirectory,
      env: createReleaseServerEnvironment({
        NODE_ENV: 'test',
        PORT: String(port),
        APP_URL: baseUrl,
        DATABASE_PROVIDER: 'file',
        DATA_FILE: dataFile,
        JWT_SECRET: jwtSecret,
        ADAPTIVE_LEARNING_ENABLED: 'true',
      }),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', (chunk) => output.push(chunk.toString()));
    child.stderr.on('data', (chunk) => output.push(chunk.toString()));
    await waitForReady(baseUrl, child, output);

    const harness=await createActiveSubscriptionPage(browser,{baseUrl,username:'perfuser',jwtSecret});
    const context=harness.context;
    const page=harness.page;
    await page.addInitScript(COLLECTOR);

    // Первым делом — вес первой загрузки, на чистом контексте, пока ни один экран не открывали.
    const { files: screenFiles, built, smallScript } = await servedScreenFiles();
    const firstLoad = await measureFirstLoad(browser, baseUrl, smallScript);
    const screensAtStart = [...LAZY_SCREENS, ...SHELL_SCREENS, ...LAZY_FIRST_LOAD_MODULES]
      .filter((screen) => firstLoad.requestedScripts.has(screenFiles.get(screen)));

    report('JavaScript первой загрузки (gzip-request transfer)', firstLoad.bytes / 1024, BUDGET.firstLoadKb, ' КБ', 1);
    console.log(`performance: первая загрузка — ${firstLoad.files} файлов, ${(firstLoad.unpackedBytes / 1024).toFixed(0)} КБ без сжатия, gzip-request: ${firstLoad.transfers.map((item) => `${item.pathname}=${item.bytes}B ${item.encoding}`).join(', ')}, источник: ${built ? 'сборка dist/public' : 'исходники public'}, экраны/модули: ${screensAtStart.join(', ') || 'ни одного'}`);
    assert.deepEqual(
      [...LAZY_SCREENS, ...LAZY_FIRST_LOAD_MODULES].filter((screen) => screensAtStart.includes(screen)), [],
      'при первой загрузке запрошен ленивый экран/модуль',
    );
    assert.deepEqual(
      SHELL_SCREENS.filter((screen) => !screensAtStart.includes(screen)), [],
      'eager offline-экран не приехал при первой загрузке',
    );
    if (FIRST_LOAD_ONLY) {
      if (exceeded.length) throw new Error(`Бюджеты раздела 19 превышены:\n  - ${exceeded.join('\n  - ')}`);
      console.log('e2e: first-load JavaScript и граф ленивых модулей в бюджете');
      return;
    }

    await page.goto(baseUrl, { waitUntil: 'load' });
    await page.locator('#scr1.on').waitFor({ state: 'visible', timeout: 15_000 });
    // LCP collection ends on the first user input. Wait until Chromium has delivered the
    // initial paint entry before the scripted screen walk starts, otherwise a fast click can
    // close the reporting window while the observer callback is still queued.
    await page.waitForFunction(() => window.__vitals.lcp > 0, null, { timeout: 5_000 });

    // Walk the learner route students open first, so layout shifts and slow handlers show up.
    const practiceNavigation = page.getByRole('navigation', { name: 'Основные разделы' })
      .getByRole('button', { name: 'Практика', exact: true });
    await practiceNavigation.click();
    await page.locator('#aisy-practice.on').waitFor({ state: 'visible', timeout: 5_000 });
    for (const skill of ['vocabulary', 'grammar', 'reading', 'listening']) {
      await page.locator(`.practice-row[data-skill="${skill}"] button`).click();
      await page.waitForTimeout(400);
      await page.getByRole('button', { name: 'Назад в раздел Практика', exact: true }).click();
      await page.locator('#aisy-practice.on').waitFor({ state: 'visible', timeout: 5_000 });
    }
    // Give the observers a moment to flush the last entries.
    await page.waitForTimeout(500);

    const vitals = await page.evaluate(() => ({
      lcp: window.__vitals.lcp,
      cls: window.__vitals.cls,
      interactions: [...window.__vitals.interactions.values()].sort((first, second) => second - first),
      scriptBytes: performance.getEntriesByType('resource')
        .filter((entry) => entry.name.endsWith('.js'))
        .reduce((total, entry) => total + (entry.encodedBodySize || 0), 0),
    }));

    // Below fifty interactions the field definition of INP is the worst one; the 98th percentile
    // only kicks in for long sessions. This walk is short, so the worst interaction is the number.
    const inp = vitals.interactions.length ? vitals.interactions[0] : 0;
    report('LCP', vitals.lcp, BUDGET.lcpMs, 'ms');
    report('CLS', vitals.cls, BUDGET.cls, '');
    report('INP', inp, BUDGET.inpMs, 'ms');
    // Этот проход идёт с работающим service worker, поэтому число здесь — несжатый объём всего
    // разобранного JavaScript, а не байты по сети. Оно сравнимо с базовой линией, снятой так же.
    console.log(`performance: JavaScript разобрано к концу обхода ${(vitals.scriptBytes / 1024).toFixed(0)} КБ без сжатия, взаимодействий измерено ${vitals.interactions.length}`);

    console.log(`performance: взаимодействия по убыванию, мс: ${vitals.interactions.map((value) => value.toFixed(0)).join(', ')}`);

    // Section 19 also requires the loading state to appear within 200 ms of the action. This is
    // measured on a server-confirmed active session whose AI call is deliberately slow.
    const measuredInteraction = await measureAiLoadingState(browser, baseUrl, jwtSecret);
    report('индикатор проверки ИИ', measuredInteraction.loadingDelayMs, 200, 'ms');
    report('отрисовка персонального плана', measuredInteraction.adaptiveOverviewMs,
      BUDGET.adaptiveOverviewMs, 'ms');
    report('предпросмотр персонального занятия', measuredInteraction.adaptivePreviewMs,
      BUDGET.adaptivePreviewMs, 'ms');

    // A metric that was not collected is a broken measurement, not a pass.
    assert.ok(vitals.lcp > 0, 'LCP не измерен — наблюдатель не получил ни одной записи');
    assert.ok(vitals.interactions.length > 0, 'ни одного взаимодействия не измерено — проверьте сценарий');
    assert.ok(firstLoad.bytes > 0, 'первая загрузка не измерена — ни одного своего скрипта в записях');

    // Состав первой загрузки — правило, а не наблюдение. Лишний экран в ней возвращает вес,
    // пропавший — офлайн-обещание раздела 6.1.
    assert.deepEqual(
      [...LAZY_SCREENS, ...LAZY_FIRST_LOAD_MODULES].filter((screen) => screensAtStart.includes(screen)), [],
      'при первой загрузке запрошен ленивый экран: его код должен приезжать при первом переходе',
    );
    assert.deepEqual(
      SHELL_SCREENS.filter((screen) => !screensAtStart.includes(screen)), [],
      'eager offline-экран не приехал при первой загрузке: без сети он должен работать сразу',
    );
    // Иначе проверка выше стала бы бессодержательной: если бы ленивый экран лежал в том же файле,
    // что оболочка, «не запрошен при старте» было бы недостижимо, а не выполнено.
    for (const screen of LAZY_SCREENS) {
      assert.ok(
        SHELL_SCREENS.every((shell) => screenFiles.get(shell) !== screenFiles.get(screen)),
        `${screen} лежит в том же файле, что экран оболочки — ленивым он быть перестал`,
      );
    }

    if (exceeded.length) {
      throw new Error(`Бюджеты раздела 19 превышены:\n  - ${exceeded.join('\n  - ')}`);
    }
    console.log('e2e: показатели производительности в пределах бюджета раздела 19');
  } finally {
    if (browser) await browser.close();
    if (child) await stopProcess(child);
    if (temporaryDirectory) await fs.rm(temporaryDirectory, { recursive: true, force: true });
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
