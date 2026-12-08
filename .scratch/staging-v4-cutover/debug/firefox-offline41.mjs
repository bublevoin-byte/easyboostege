/* Local ticket 41 diagnostic, never release acceptance. --early-writing restores the old
 * fixture's interception timing in memory; all original actions, budgets and assertions remain. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { firefox } from 'playwright';
import { createReleaseServerEnvironment } from '../../../e2e/aisy-learner-release-safety.js';

const directory = fileURLToPath(new URL('../../..', import.meta.url));
if (!process.argv.includes('--child')) {
  const started = Date.now();
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--child', ...process.argv.slice(2)], {
    cwd: directory,
    env: createReleaseServerEnvironment({ E2E_BROWSER: 'firefox', E2E_PROFILE: 'desktop' }),
    stdio: 'inherit', windowsHide: true,
  });
  child.once('error', error => { console.error(error); process.exitCode = 1; });
  child.once('close', code => {
    console.log(`[firefox41] closed=${code} elapsedMs=${Date.now() - started}`);
    process.exitCode = code ?? 1;
  });
} else {
  const launch = firefox.launch.bind(firefox);
  firefox.launch = async (...args) => {
    const browser = await launch(...args);
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async options => {
      const context = await newContext(options);
      context.on('page', page => {
        const observations = [];
        const record = value => { observations.push(value); if (observations.length > 60) observations.shift(); };
        page.on('console', message => {
          if (message.type() === 'error') record({ event: 'console', text: message.text() });
        });
        page.on('pageerror', error => record({ event: 'pageerror', message: error.message }));
        page.on('requestfailed', request => record({ event: 'requestfailed',
          pathname: new URL(request.url()).pathname, failure: request.failure()?.errorText,
          resourceType: request.resourceType(), headers: {
            accept: request.headers().accept, 'accept-encoding': request.headers()['accept-encoding'],
          },
        }));
        page.on('response', response => {
          const pathname = new URL(response.url()).pathname;
          if (pathname.endsWith('.js')) record({ event: 'response', pathname,
            status: response.status(), fromServiceWorker: response.fromServiceWorker(),
            vary: response.headers().vary, encoding: response.headers()['content-encoding'],
          });
        });
        const locator = page.locator.bind(page);
        page.locator = (...locatorArgs) => {
          const result = locator(...locatorArgs);
          if (locatorArgs[0] === '#scr3.on') {
            const waitFor = result.waitFor.bind(result);
            result.waitFor = async (...waitArgs) => {
              try { return await waitFor(...waitArgs); }
              catch (error) {
                const state = await page.evaluate(async () => ({
                  online: navigator.onLine,
                  active: document.querySelector('.screen.on')?.id,
                  controller: navigator.serviceWorker?.controller?.scriptURL,
                  stateText: document.querySelector('.screenState')?.textContent,
                  caches: await Promise.all((await caches.keys()).map(async name => {
                    const cache = await caches.open(name);
                    return { name, assets: await Promise.all((await cache.keys()).filter(request => (
                      /grammar.*\.js$/u.test(new URL(request.url).pathname)
                    )).map(async request => {
                      const response = await cache.match(request);
                      return { pathname: new URL(request.url).pathname,
                        requestHeaders: { accept: request.headers.get('accept'),
                          'accept-encoding': request.headers.get('accept-encoding') },
                        status: response?.status, vary: response?.headers.get('vary'),
                        encoding: response?.headers.get('content-encoding'),
                      };
                    })) };
                  })),
                }));
                console.log('[firefox41] original-grammar-wait-failure', JSON.stringify({ observations, state }));
                throw error;
              }
            };
          }
          return result;
        };
      });
      return context;
    };
    return browser;
  };
  const scenarioUrl = new URL('../../../e2e/demo.test.js', import.meta.url);
  if (process.argv.includes('--early-writing')) {
    let source = (await fs.readFile(scenarioUrl, 'utf8')).replaceAll('\r\n', '\n');
    for (const [before, after] of [
      ["    const evaluateWriting = async (route) => {",
        "    await authenticatedPage.route('**/api/v1/ai/evaluate-writing', async (route) => {"],
      ['    };\n    await authenticatedPage.goto(baseUrl',
        '    });\n    await authenticatedPage.goto(baseUrl'],
      ["    await authenticatedPage.route('**/api/v1/ai/evaluate-writing', evaluateWriting);\n", ''],
      // Keep a failed imported scenario readable without printing its entire base64 module URL.
      ['    console.error(error);', "    console.error(error.name + ': ' + error.message);"],
    ]) {
      assert.equal(source.split(before).length, 2, 'the exact writing fixture boundary changed');
      source = source.replace(before, after);
    }
    source = source.replace(/from '([^']+)'/gu, (_match, specifier) => (
      `from '${specifier.startsWith('.') ? new URL(specifier, scenarioUrl).href
        : specifier.startsWith('node:') ? specifier : import.meta.resolve(specifier)}'`
    )).replaceAll('import.meta.url', JSON.stringify(scenarioUrl.href));
    await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
  } else await import(scenarioUrl.href);
}
