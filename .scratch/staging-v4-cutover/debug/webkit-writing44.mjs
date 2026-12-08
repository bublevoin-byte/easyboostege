/* Ticket 44 temporary diagnostics, not part of platform acceptance.
 * Default: observe the current original scenario without changing actions or responses.
 * --native: sanitized launcher only; import the current original scenario without observers.
 * --minimal: reduce the original failing fixture to Writing using guarded source anchors;
 * this intentionally omits unrelated scenarios and can fail closed after the source changes.
 * --late-route/--no-reload/--context-route/--block-worker: explicit single-variable contrasts
 * in that reduced fixture. These controls alter setup, never scoring values or deadlines.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { webkit } from 'playwright';
import { createReleaseServerEnvironment } from '../../../e2e/aisy-learner-release-safety.js';

const directory = fileURLToPath(new URL('../../..', import.meta.url));
if (!process.argv.includes('--child')) {
  const started = Date.now();
  const platform = process.argv.includes('--firefox')
    ? { E2E_BROWSER: 'firefox', E2E_PROFILE: 'desktop' }
    : process.argv.includes('--android')
      ? { E2E_BROWSER: 'chromium', E2E_PROFILE: 'android' }
      : { E2E_BROWSER: 'webkit', E2E_PROFILE: 'iphone' };
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--child', ...process.argv.slice(2)], {
    cwd: directory,
    env: createReleaseServerEnvironment(platform),
    stdio: 'inherit', windowsHide: true,
  });
  child.once('error', error => { console.error(error); process.exitCode = 1; });
  child.once('close', code => {
    console.log(`[DEBUG-writing44] closed=${code} elapsedMs=${Date.now() - started}`);
    process.exitCode = code ?? 1;
  });
} else if (process.argv.includes('--native')) {
  await import('../../../e2e/demo.test.js');
} else {
  const endpoint = '/api/v1/ai/evaluate-writing';
  const isWriting = request => new URL(request.url()).pathname === endpoint;
  const owner = value => value === 'e2euser' ? 'e2euser' : value ? 'other' : null;
  const shape = body => ({
    keys: body && typeof body === 'object' ? Object.keys(body) : [],
    contractVersion: body?.contractVersion ?? null,
    errorCode: body?.error?.code ?? null,
    attemptId: body?.attemptId ?? null,
    review: body?.review ? {
      words: body.review.words, inRange: body.review.in_range,
      got: body.review.overall_got, max: body.review.overall_max,
      criteria: body.review.criteria?.map(item => ({ name: item.name, got: item.got, max: item.max })),
      errors: body.review.errors?.length,
    } : null,
    evaluationScope: body?.evaluationScope ?? null,
    progress: body?.writingProgress ? {
      version: body.writingProgress.version, count: body.writingProgress.attemptCount,
      average: body.writingProgress.average, works: body.writingProgress.works?.length,
      confirmedAttempt: body.writingProgress.confirmedAttempt,
    } : null,
  });
  const launch = webkit.launch.bind(webkit);
  webkit.launch = async (...args) => {
    const browser = await launch(...args);
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async options => {
      const context = await newContext(options);
      context.on('page', page => {
        const events = [];
        const pendingResponses = [];
        page.on('request', request => {
          if (!isWriting(request)) return;
          const body = request.postDataJSON();
          events.push({ event: 'request', method: request.method(), taskType: body?.taskType,
            answerLength: body?.answer?.length, expectedOwner: owner(request.headers()['x-easyboost-expected-owner']),
            idempotencyPresent: Boolean(request.headers()['idempotency-key']) });
        });
        page.on('requestfailed', request => {
          if (isWriting(request)) events.push({ event: 'requestfailed', failure: request.failure()?.errorText });
        });
        page.on('response', response => {
          if (!isWriting(response.request())) return;
          const event = { event: 'response', status: response.status(),
            responseOwner: owner(response.headers()['x-easyboost-response-owner']) };
          events.push(event);
          pendingResponses.push(response.json().then(body => { event.body = shape(body); },
            error => { event.bodyError = error.name; }));
        });
        page.on('pageerror', error => events.push({ event: 'pageerror', name: error.name }));
        const registerRoute = process.argv.includes('--context-route')
          ? context.route.bind(context) : page.route.bind(page);
        page.route = async (pattern, handler, options) => {
          if (pattern !== '**' + endpoint) return registerRoute(pattern, handler, options);
          return registerRoute(pattern, async route => {
            events.push({ event: 'fixture-enter' });
            const fulfill = route.fulfill.bind(route);
            route.fulfill = async response => {
              events.push({ event: 'fixture-fulfill', status: response.status,
                responseOwner: owner(response.headers?.['X-EasyBoost-Response-Owner']),
                body: shape(JSON.parse(response.body)) });
              const result = await fulfill(response);
              events.push({ event: 'fixture-fulfilled' });
              return result;
            };
            return handler(route);
          }, options);
        };
        const waitForFunction = page.waitForFunction.bind(page);
        page.waitForFunction = async (expression, argument, options) => {
          try { return await waitForFunction(expression, argument, options); }
          catch (error) {
            if (!String(expression).includes('rv_score')) throw error;
            const visible = await page.evaluate(() => ({
              currentScreen: document.querySelector('.screen.on')?.id,
              score: document.getElementById('rv_score')?.textContent,
              verdict: document.getElementById('rv_verdict')?.textContent,
              resultHidden: document.getElementById('rv_result')?.hidden,
              errorHidden: document.getElementById('rv_error_state')?.hidden,
              errorTitle: document.getElementById('rv_error_title')?.textContent,
              errorCopy: document.getElementById('rv_error_copy')?.textContent,
              status: document.getElementById('rv_status')?.textContent,
              owner: window.EasyBoostStore.readCurrentOwner()?.owner === 'e2euser' ? 'e2euser' : 'other',
              ownerGeneration: window.EasyBoostStore.readCurrentOwner()?.ownerGeneration,
              locksAvailable: typeof navigator.locks?.request === 'function',
              serviceWorkerControlled: Boolean(navigator.serviceWorker?.controller), online: navigator.onLine,
            }));
            await Promise.allSettled(pendingResponses);
            console.log('[DEBUG-writing44] failure', JSON.stringify({ events, visible }));
            throw error;
          }
        };
      });
      return context;
    };
    return browser;
  };
  if (process.argv.includes('--minimal')) {
    const demoUrl = new URL('../../../e2e/demo.test.js', import.meta.url);
    let source = (await fs.readFile(demoUrl, 'utf8')).replaceAll('\r\n', '\n');
    const cut = (start, end, replacement = '') => {
      const from = source.indexOf(start);
      const to = source.indexOf(end, from);
      if (from < 0 || to < 0 || source.lastIndexOf(start) !== from || source.lastIndexOf(end) !== to) {
        throw new Error('Diagnostic minimization anchor missing or ambiguous');
      }
      source = source.slice(0, from) + replacement + source.slice(to);
    };
    const replaceOnce = (before, after) => {
      const offset = source.indexOf(before);
      if (offset < 0 || source.lastIndexOf(before) !== offset) {
        throw new Error('Diagnostic contrast anchor missing or ambiguous');
      }
      source = source.replace(before, after);
    };
    cut('    await markOnboardingComplete(context);', '    const authenticatedHarness=');
    const registration = "    await authenticatedPage.route('**/api/v1/ai/evaluate-writing', evaluateWriting);\n";
    const reload = process.argv.includes('--no-reload') ? ''
      : "    await authenticatedPage.reload({ waitUntil: 'networkidle' });\n"
        + "    await authenticatedPage.locator('#scr1.on').waitFor({ state: 'visible', timeout: 5_000 });\n";
    const marker = "    console.log('e2e: authenticated session restored');\n";
    cut(marker, "    await authenticatedPage.evaluate(() => window.tab('scr1'));\n\n    await authenticatedPage.evaluate(() => window.nav('scr8'));",
      marker + (process.argv.includes('--late-route') ? reload + registration : registration + reload));
    const writingDone = "    console.log('e2e: writing tasks 37 and 38 received structured reviews');\n";
    cut(writingDone, '  } finally {\n    try {\n      if (browser)', writingDone);
    if (process.argv.includes('--block-worker')) {
      replaceOnce("contextOptions:contextOptions({serviceWorkers:'allow'})",
        "contextOptions:contextOptions({serviceWorkers:'block'})");
      cut('    try {\n      await authenticatedPage.waitForFunction(\n        () => Boolean(navigator.serviceWorker?.controller)',
        "    assert.equal(await authenticatedPage.locator('#home_adaptive_plan').isHidden(), true);",
        "    assert.equal(await authenticatedPage.evaluate(() => Boolean(navigator.serviceWorker?.controller)), false);\n");
    }
    source = source.replaceAll('import.meta.url', JSON.stringify(demoUrl.href));
    source = source.replace(/(from\s+)(['"])([^'"]+)\2/gu, (_match, from, quote, specifier) => (
      from + quote + (specifier.startsWith('.') ? new URL(specifier, demoUrl).href : import.meta.resolve(specifier)) + quote
    ));
    replaceOnce('critical user flows passed', 'MINIMIZED Writing diagnostic passed, not platform acceptance');
    source += '\n//# sourceURL=writing44-minimized-demo.mjs\n';
    await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
  } else {
    await import('../../../e2e/demo.test.js');
  }
}
