/* Bounded local oral-image diagnostic for ticket 40; not release acceptance. */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createReleaseServerEnvironment } from '../../../e2e/aisy-learner-release-safety.js';

const directory = fileURLToPath(new URL('../../..', import.meta.url));
if (!process.argv.includes('--child')) {
  const started = Date.now();
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--child', ...process.argv.slice(2)], {
    cwd: directory, env: createReleaseServerEnvironment({}), stdio: 'inherit',
  });
  child.once('error', error => { console.error(error); process.exitCode = 1; });
  child.once('close', code => {
    console.log(`[oral40] closed=${code} elapsedMs=${Date.now() - started}`);
    process.exitCode = code ?? 1;
  });
} else {
  const launch = chromium.launch.bind(chromium);
  chromium.launch = async (...args) => {
    const browser = await launch(...args);
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async options => {
      const context = await newContext(options);
      let origin;
      await context.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1') return route.abort('blockedbyclient');
        origin ??= url.origin;
        return url.origin === origin ? route.continue() : route.abort('blockedbyclient');
      });
      if (process.argv.includes('--observe')) {
        await context.addInitScript(() => {
          let imageId = 0;
          const identities = new WeakMap();
          window.oral40Trace = [];
          const sample = reason => {
            const image = document.querySelector('.ege-mock__oral-photos img');
            const heading = document.querySelector('.ege-mock__task h2')?.textContent;
            if (!image && !window.oral40Trace.length) return;
            if (image && !identities.has(image)) identities.set(image, ++imageId);
            const box = image?.getBoundingClientRect();
            window.oral40Trace.push({
              reason, time: performance.now(), imageId: identities.get(image),
              heading, connected: image?.isConnected, width: box?.width, height: box?.height,
              complete: image?.complete, naturalWidth: image?.naturalWidth,
              visible: image ? getComputedStyle(image).visibility : null,
              active: document.querySelector('.screen.on')?.id,
            });
            if (window.oral40Trace.length > 40) window.oral40Trace.shift();
          };
          document.addEventListener('DOMContentLoaded', () => {
            new MutationObserver(() => {
              sample('mutation');
              requestAnimationFrame(() => sample('frame'));
            }).observe(document.querySelector('#ege_mock_area'), { childList: true, subtree: true });
          });
        });
        context.on('page', page => {
          const locator = page.locator.bind(page);
          page.locator = (...locatorArgs) => {
            const result = locator(...locatorArgs);
            if (locatorArgs[0] === '.ege-mock__oral-photos img') {
              const boundingBox = result.boundingBox.bind(result);
              result.boundingBox = async (...boxArgs) => {
                try {
                  const box = await boundingBox(...boxArgs);
                  console.log('[oral40] measurement', JSON.stringify({
                    box, trace: await page.evaluate(() => window.oral40Trace),
                  }));
                  return box;
                } catch (error) {
                  console.log('[oral40] measurement-failure', JSON.stringify(await page.evaluate(() => ({
                    trace: window.oral40Trace,
                    heading: document.querySelector('#ege_mock_area h2')?.textContent,
                    imagePresent: Boolean(document.querySelector('.ege-mock__oral-photos img')),
                  }))));
                  throw error;
                }
              };
            }
            return result;
          };
        });
      }
      return context;
    };
    return browser;
  };
  const scenarioUrl = new URL('../../../e2e/ege-mock-oral.test.js', import.meta.url);
  if (process.argv.includes('--minimal')) {
    let source = await fs.readFile(scenarioUrl, 'utf8');
    source = source.replace(/from '(\.\.?\/[^']+)'/gu, (_match, relative) => `from '${new URL(relative, scenarioUrl).href}'`)
      .replace("from 'playwright'", `from '${import.meta.resolve('playwright')}'`)
      .replaceAll('import.meta.url', JSON.stringify(scenarioUrl.href));
    const start = source.indexOf('  await context.setOffline(true);');
    const end = source.indexOf('  const currentResponse =', start);
    source = source.slice(0, start) + source.slice(end);
    source = source.replace("phase: 'preparing', stageStartedAt: new Date().toISOString(),\n    stageDeadlineAt: stageDeadline(), recordings:",
      "position: 42, responseNumber: 1, phase: 'ready', stageStartedAt: null,\n    stageDeadlineAt: null, recordings:");
    // Match CRLF source as well, without changing the fixture's other clocks.
    source = source.replace(/phase: 'preparing', stageStartedAt: new Date\(\)\.toISOString\(\),\r?\n    stageDeadlineAt: stageDeadline\(\), recordings:/u,
      "position: 42, responseNumber: 1, phase: 'ready', stageStartedAt: null,\n    stageDeadlineAt: null, recordings:");
    const loop = source.indexOf('  const visited = new Set();');
    source = source.slice(0, loop).replace(/name: \/Задание 39\/u \}\)\.waitFor\(\);\s*$/u,
      "name: /Задание 42/u }).waitFor();\n") + `
  await page.setViewportSize({ width: 1440, height: 900 });
  const image = page.locator('.ege-mock__oral-photos img');
  await image.waitFor({ state: 'visible', timeout: 5_000 });
  const resolvedImage = await image.elementHandle();
  const before = await resolvedImage.boundingBox();
  await page.getByRole('button', { name: 'Начать этап' }).press('Enter');
  await page.waitForFunction(oldImage => !oldImage.isConnected, resolvedImage, { timeout: 5_000 });
  if (process.argv.includes('--narrow')) {
    await image.evaluate(element => { element.style.width = '120px'; });
  }
  const current = await image.evaluate(element => ({
    width: element.getBoundingClientRect().width, height: element.getBoundingClientRect().height,
    connected: element.isConnected, naturalWidth: element.naturalWidth,
    heading: document.querySelector('.ege-mock__task h2')?.textContent,
  }));
  let measured;
  if (process.argv.includes('--atomic')) {
    const measuredHandle = await page.waitForFunction(() => {
      const currentImage = document.querySelector('.ege-mock__oral-photos img');
      if (!currentImage || getComputedStyle(currentImage).visibility !== 'visible') return null;
      const box = currentImage?.getBoundingClientRect();
      return box?.width > 0 && box.height > 0 ? box.width : null;
    }, null, { timeout: 5_000 });
    measured = await measuredHandle.jsonValue();
    await measuredHandle.dispose();
  } else {
    measured = (await resolvedImage.boundingBox())?.width || 0;
  }
  console.log('[oral40] contrast', JSON.stringify({ before, current, measured }));
  assert.ok(measured >= 240, 'the verified composite remains readable; width=' + measured);
} finally {
  if (context) await context.close().catch(() => {});
  if (browser) await browser.close().catch(() => {});
  if (child) await stopProcess(child).catch(() => {});
  if (temporaryDirectory) await fs.rm(temporaryDirectory, { recursive: true, force: true }).catch(() => {});
}
`;
    try {
      await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
    } catch (error) {
      console.error(`[oral40] ${error.name}: ${error.message}`);
      process.exitCode = 1;
    }
  } else {
    await import(scenarioUrl.href);
  }
}
