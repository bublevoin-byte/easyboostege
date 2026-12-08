/* Ticket 43 diagnostics, never platform acceptance.
 * Default mode only observes the current original demo without changing its actions,
 * assertions, readiness or cache. --no-prior-contexts minimizes the demo fixture.
 * --tiny-port uses a separate explicit SW precache to isolate native transport behavior;
 * it does not establish application acceptance or preload the application.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { devices, firefox, webkit } from 'playwright';
import { createReleaseServerEnvironment } from '../../../e2e/aisy-learner-release-safety.js';

const directory = fileURLToPath(new URL('../../..', import.meta.url));
if (!process.argv.includes('--child')) {
  const started = Date.now();
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--child', ...process.argv.slice(2)], {
    cwd: directory,
    env: createReleaseServerEnvironment({ E2E_BROWSER: 'webkit', E2E_PROFILE: 'iphone' }),
    stdio: 'inherit', windowsHide: true,
  });
  child.once('error', error => { console.error(error); process.exitCode = 1; });
  child.once('close', code => {
    console.log(`[webkit43] closed=${code} elapsedMs=${Date.now() - started}`);
    process.exitCode = code ?? 1;
  });
} else if (process.argv.includes('--tiny-port')) {
  // A standalone platform counterexample: no application code, authentication, routes,
  // compression or prior contexts. Its verdict never replaces the original platform test.
  const workerSource = `
    const cacheName = 'ticket43-native-port';
    self.addEventListener('install', event => event.waitUntil(
      caches.open(cacheName).then(cache => cache.addAll(['/online.js', '/offline.js', '/offline.json']))
        .then(() => self.skipWaiting())
    ));
    self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
    self.addEventListener('fetch', event => {
      const pathname = new URL(event.request.url).pathname;
      event.waitUntil(self.clients.matchAll({ type: 'window' }).then(clients =>
        clients.forEach(client => client.postMessage({ kind: 'ticket43-native-port', pathname }))));
      event.respondWith(fetch(event.request).catch(() => caches.open(cacheName)
        .then(cache => cache.match(event.request))));
    });
  `;
  const resources = new Map([
    ['/', ['text/html', '<!doctype html><title>Native offline module counterexample</title>']],
    ['/service-worker.js', ['application/javascript', workerSource]],
    ['/online.js', ['application/javascript', 'export const value = 7;']],
    ['/offline.js', ['application/javascript', 'export const value = 42;']],
    ['/offline.json', ['application/json', '{"value":43}']],
  ]);
  const serverRequests = [];
  const server = http.createServer((request, response) => {
    const pathname = new URL(request.url, 'http://127.0.0.1').pathname;
    serverRequests.push(pathname);
    const resource = resources.get(pathname);
    if (!resource) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'Content-Type': resource[0], 'Cache-Control': 'no-cache' });
    response.end(resource[1]);
  });
  let browser;
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const useFirefox = process.argv.includes('--firefox');
    browser = await (useFirefox ? firefox : webkit).launch({ headless: true,
      ...(useFirefox && process.platform === 'win32'
        ? { env: { ...process.env, MOZ_DISABLE_CONTENT_SANDBOX: '1' } } : {}) });
    const context = await browser.newContext(useFirefox ? {} : devices['iPhone 15']);
    const page = await context.newPage();
    const failures = [];
    page.on('requestfailed', request => failures.push({ pathname: new URL(request.url()).pathname,
      failure: request.failure()?.errorText }));
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.evaluate(async () => {
      window.workerEvents = [];
      navigator.serviceWorker.addEventListener('message', event => {
        if (event.data?.kind === 'ticket43-native-port') window.workerEvents.push(event.data.pathname);
      });
      await navigator.serviceWorker.register('/service-worker.js');
      await navigator.serviceWorker.ready;
    });
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, { timeout: 15_000 });
    assert.equal(await page.evaluate(async () => (await import('/online.js')).value), 7);
    await page.waitForFunction(() => window.workerEvents.includes('/online.js'), null, { timeout: 5_000 });
    // --transport-down-only isolates the native emulation switch in this diagnostic;
    // it does not change or replace any application's real offline acceptance assertion.
    const emulatedOffline = !process.argv.includes('--transport-down-only');
    if (emulatedOffline) await context.setOffline(true);
    // Firefox's worker can still fetch under page-level offline emulation. Closing this
    // owned listener makes both engines prove cache fallback with an unreachable backend.
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    const offline = await page.evaluate(async () => {
      const imported = await import('/offline.js').then(module => ({ value: module.value }),
        error => ({ error: error.name, message: error.message }));
      const fetched = await fetch('/offline.json').then(response => response.json(),
        error => ({ error: error.name, message: error.message }));
      const cache = await caches.open('ticket43-native-port');
      return { online: navigator.onLine, controller: Boolean(navigator.serviceWorker.controller),
        imported, fetched, workerEvents: window.workerEvents,
        cached: await Promise.all(['/offline.js', '/offline.json'].map(async pathname => ({
          pathname, status: (await cache.match(pathname))?.status ?? null,
        }))) };
    });
    console.log('[webkit43] tiny-native-port', JSON.stringify({
      engine: useFirefox ? 'firefox' : 'webkit', platform: process.platform,
      serverListening: server.listening, emulatedOffline, offline, failures, serverRequests,
    }));
    assert.equal(offline.online, !emulatedOffline, 'the browser must retain the selected native emulation state');
    assert.equal(offline.imported.value, 42, 'a fresh native module import must reach its installed service-worker cache');
    assert.equal(offline.fetched.value, 43, 'a native fetch must reach its installed service-worker cache');
  } finally {
    await browser?.close();
    if (server.listening) {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  }
} else {
  const launch = webkit.launch.bind(webkit);
  webkit.launch = async (...args) => {
    const browser = await launch(...args);
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async options => {
      const context = await newContext(options);
      await context.addInitScript(() => {
        const observations = [];
        navigator.serviceWorker?.addEventListener('message', event => {
          if (event.data?.kind !== '[DEBUG-webkit43]') return;
          observations.push(event.data);
          if (observations.length > 20) observations.shift();
        });
        Object.defineProperty(window, '__webkitOffline43Worker', { value: observations });
      });
      context.on('page', page => {
        const observations = [];
        const javascriptRequests = new Map();
        const record = value => { observations.push(value); if (observations.length > 60) observations.shift(); };
        const safeHeaders = headers => ({
          accept: headers.accept ?? null,
          'accept-encoding': headers['accept-encoding'] ?? null,
          'cache-control': headers['cache-control'] ?? null,
          pragma: headers.pragma ?? null,
        });
        page.on('console', message => {
          if (message.type() !== 'error') return;
          const text = message.text();
          if (text.startsWith('Screen chunk failed')) record({ event: 'console', category: 'Screen chunk failed' });
          else if (text.startsWith('Route hook failed')) record({ event: 'console', category: 'Route hook failed' });
        });
        page.on('pageerror', error => record({ event: 'pageerror', name: error.name }));
        page.on('request', request => {
          const url = new URL(request.url());
          if (!url.pathname.endsWith('.js')) return;
          const observed = { pathname: url.pathname, hasQuery: Boolean(url.search),
            resourceType: request.resourceType(), headers: safeHeaders(request.headers()) };
          javascriptRequests.set(url.pathname, observed);
          record({ event: 'request', ...observed });
        });
        page.on('requestfailed', request => {
          const url = new URL(request.url());
          if (!url.pathname.endsWith('.js')) return;
          record({ event: 'requestfailed', pathname: url.pathname, hasQuery: Boolean(url.search),
            resourceType: request.resourceType(), failure: request.failure()?.errorText,
            headers: safeHeaders(request.headers()) });
        });
        page.on('response', response => {
          const url = new URL(response.url());
          if (!url.pathname.endsWith('.js')) return;
          record({ event: 'response', pathname: url.pathname, status: response.status(),
            fromServiceWorker: response.fromServiceWorker(),
            vary: response.headers().vary ?? null,
            encoding: response.headers()['content-encoding'] ?? null,
            contentType: response.headers()['content-type'] ?? null });
        });
        const locator = page.locator.bind(page);
        page.locator = (...locatorArgs) => {
          const result = locator(...locatorArgs);
          if (locatorArgs[0] !== '#scr3.on') return result;
          const waitFor = result.waitFor.bind(result);
          result.waitFor = async (...waitArgs) => {
            try { return await waitFor(...waitArgs); }
            catch (error) {
              // The original assertion has already failed. These reads cannot make it pass.
              // Browser-created Requests can strip Accept-Encoding; record effective headers
              // and never treat reconstructed matches as the actual FetchEvent.request.
              const state = await page.evaluate(async observedRequests => {
                const headerNames = ['accept', 'accept-encoding', 'cache-control', 'pragma'];
                const headers = request => Object.fromEntries(headerNames.map(name => [name, request.headers.get(name)]));
                const requested = new Map(observedRequests.map(request => [request.pathname, request]));
                const relevant = pathname => /grammar[^/]*\.js$/u.test(pathname)
                  || observedRequests.some(request => request.pathname === pathname);
                const cacheNames = await caches.keys();
                return {
                  online: navigator.onLine,
                  active: document.querySelector('.screen.on')?.id ?? null,
                  access: document.body.dataset.learningAccess ?? null,
                  controller: navigator.serviceWorker?.controller?.scriptURL ?? null,
                  grammarGlobalAvailable: typeof window.initGrammar === 'function',
                  workerObservations: window.__webkitOffline43Worker ?? [],
                  errorVisible: [...document.querySelectorAll('[role="alert"],.screenState')]
                    .some(element => element.getBoundingClientRect().width > 0),
                  cacheNames,
                  staticCaches: await Promise.all(cacheNames.filter(name => name.startsWith('easyboost-static-'))
                    .map(async name => {
                      const cache = await caches.open(name);
                      const keys = await cache.keys();
                      const assets = await Promise.all(keys.filter(request => relevant(new URL(request.url).pathname))
                        .map(async request => {
                          const pathname = new URL(request.url).pathname;
                          const response = await cache.match(request);
                          const observed = requested.get(pathname);
                          const reconstructed = observed ? new Request(request.url, {
                            headers: Object.fromEntries(Object.entries(observed.headers).filter(([, value]) => value !== null)),
                          }) : null;
                          return {
                            pathname, cacheRequestHeaders: headers(request), status: response?.status ?? null,
                            vary: response?.headers.get('vary') ?? null,
                            encoding: response?.headers.get('content-encoding') ?? null,
                            contentType: response?.headers.get('content-type') ?? null,
                            urlOnlyMatch: Boolean(await cache.match(request.url)),
                            urlOnlyIgnoreVaryMatch: Boolean(await cache.match(request.url, { ignoreVary: true })),
                            pageObservedRequest: observed ?? null,
                            reconstructedEffectiveHeaders: reconstructed ? headers(reconstructed) : null,
                            reconstructedMatch: reconstructed ? Boolean(await cache.match(reconstructed)) : null,
                            reconstructedIgnoreVaryMatch: reconstructed
                              ? Boolean(await cache.match(reconstructed, { ignoreVary: true })) : null,
                          };
                        }));
                      return { name, entryCount: keys.length, assets };
                    })),
                };
              }, [...javascriptRequests.values()].filter(request => /grammar[^/]*\.js$/u.test(request.pathname)
                || observations.some(item => item.event === 'requestfailed' && item.pathname === request.pathname)))
                .catch(diagnosticError => ({ diagnosticError: diagnosticError.name }));
              console.log('[webkit43] original-grammar-wait-failure', JSON.stringify({ observations, state }));
              throw error;
            }
          };
          return result;
        };
      });
      return context;
    };
    return browser;
  };
  const scenarioUrl = new URL('../../../e2e/demo.test.js', import.meta.url);
  if (process.argv.includes('--no-prior-contexts')) {
    let source = await fs.readFile(scenarioUrl, 'utf8');
    const start = '    await markOnboardingComplete(context);';
    const end = '    const authenticatedHarness=await createActiveSubscriptionPage(browser,{';
    assert.equal(source.split(start).length, 2, 'the prior-context starting boundary changed');
    assert.equal(source.split(end).length, 2, 'the authenticated context boundary changed');
    source = source.slice(0, source.indexOf(start)) + '    await context.close();\n'
      + source.slice(source.indexOf(end));
    source = source.replace(/from '([^']+)'/gu, (_match, specifier) => (
      `from '${specifier.startsWith('.') ? new URL(specifier, scenarioUrl).href
        : specifier.startsWith('node:') ? specifier : import.meta.resolve(specifier)}'`
    )).replaceAll('import.meta.url', JSON.stringify(scenarioUrl.href));
    source = source.replace('    console.error(error);', '    console.error(error.name + ": " + error.message);');
    await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
  } else await import(scenarioUrl.href);
}
