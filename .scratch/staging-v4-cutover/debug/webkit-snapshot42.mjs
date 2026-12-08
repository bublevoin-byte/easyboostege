/* Ticket 42: default mode runs the complete native scenario with storage observation only.
 * --early-writing restores the pre-41 route position in memory as a controlled contrast.
 * --held-bootstrap controls actual response delivery; --ready-before-seed adds public readiness.
 * --snapshot-only (also implied by --held-bootstrap) stops after snapshot assertions.
 * These modified scenarios are partial diagnostics, never full platform acceptance.
 * No mode rewrites saved progress or changes the real offline/access-denial assertions.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { webkit } from 'playwright';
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
    console.log(`[webkit42] closed=${code} elapsedMs=${Date.now() - started}`);
    process.exitCode = code ?? 1;
  });
} else {
  const launch = webkit.launch.bind(webkit);
  webkit.launch = async (...args) => {
    const browser = await launch(...args);
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async options => {
      const context = await newContext(options);
      await context.addInitScript(() => {
        const getItem = Storage.prototype.getItem;
        const setItem = Storage.prototype.setItem;
        const removeItem = Storage.prototype.removeItem;
        const trace = [];
        let seeded = false;
        const integer = value => Number.isSafeInteger(value) ? value : null;
        const owner = value => typeof value === 'string' && value.length <= 64
          && !/[\u0000-\u001f\u007f]/u.test(value) ? value : null;
        const parse = raw => { try { return JSON.parse(raw); } catch { return null; } };
        const projectSnapshot = raw => {
          const value = parse(raw);
          return { present: raw !== null, validJson: value !== null,
            version: integer(value?.version), ownerGeneration: integer(value?.ownerGeneration),
            learned: integer(value?.version === 2 ? value.state?.learned : value?.learned) };
        };
        const state = () => {
          const marker = window.EasyBoostStore?.readCurrentOwner?.();
          const name = owner(marker?.owner);
          const generation = integer(marker?.ownerGeneration);
          const authority = name ? window.EasyBoostSync?.ownerAuthSnapshot?.(name) : null;
          const key = name && generation !== null ? `eb_data_${name}_g${generation}` : null;
          return {
            online: navigator.onLine,
            active: document.querySelector('.screen.on')?.id || null,
            access: document.body?.dataset.learningAccess || null,
            gate: document.querySelector('#access_gate')?.dataset.state || null,
            owner: name, ownerGeneration: generation,
            boundGeneration: name ? integer(window.EasyBoostSync?.ownerBoundGeneration?.(name)) : null,
            authority: authority ? { ownerGeneration: integer(authority.ownerGeneration),
              globalGeneration: integer(authority.globalGeneration), deleted: authority.deleted === true } : null,
            runningLearned: integer(window.S?.learned),
            key, snapshot: key ? projectSnapshot(getItem.call(localStorage, key)) : null,
          };
        };
        const record = (event, details = {}) => {
          try {
            trace.push({ event, time: performance.now(), ...details, state: state() });
            if (trace.length > 50) trace.shift();
          } catch { /* Observation must not alter the native storage result. */ }
        };
        const relevant = (storage, key) => storage === localStorage
          && typeof key === 'string' && (key === 'eb_current' || key.startsWith('eb_data_'));
        const stack = () => String(new Error().stack || '').split('\n').slice(1, 9)
          .map(line => line.replace(/([?#])[^\s)]+/gu, '$1<redacted>'));
        Storage.prototype.setItem = function (key, value) {
          if (!relevant(this, key)) return setItem.call(this, key, value);
          const previous = key.startsWith('eb_data_') ? projectSnapshot(getItem.call(this, key)) : null;
          const callStack = stack();
          try {
            const result = setItem.call(this, key, value);
            const next = key.startsWith('eb_data_') ? projectSnapshot(getItem.call(this, key)) : null;
            if (next?.learned === 42) seeded = true;
            record('storage-set', { key, previous, next, stack: callStack });
            return result;
          } catch (error) {
            record('storage-set-failed', { key, errorName: error.name, stack: callStack });
            throw error;
          }
        };
        Storage.prototype.removeItem = function (key) {
          if (!relevant(this, key)) return removeItem.call(this, key);
          const previous = key.startsWith('eb_data_') ? projectSnapshot(getItem.call(this, key)) : null;
          const callStack = stack();
          const result = removeItem.call(this, key);
          record('storage-remove', { key, previous, stack: callStack });
          return result;
        };
        window.addEventListener('online', () => record('online'));
        window.addEventListener('offline', () => record('offline'));
        document.addEventListener('DOMContentLoaded', () => record('DOMContentLoaded'));
        Object.defineProperty(window, '__webkitSnapshot42', {
          value: () => ({ seeded, trace, current: state() }), configurable: true,
        });
      });
      context.on('page', page => {
        const evaluate = page.evaluate.bind(page);
        page.evaluate = async (expression, argument) => {
          const result = await evaluate(expression, argument);
          const source = typeof expression === 'function' ? expression.toString() : '';
          // The original assertion has already read its value; observing afterwards cannot
          // make that value pass. Do not add browser round trips around the fixture write.
          if (source.includes('EasyBoostStore.loadLocal') && source.includes('.learned')
            && !source.includes('saveLocal')) {
            const observation = await evaluate(() => window.__webkitSnapshot42?.());
            if (observation?.seeded) {
              console.log('[webkit42] original-snapshot-read', JSON.stringify({
                learnedResult: Number.isSafeInteger(result) ? result : null, ...observation,
              }));
            }
          }
          return result;
        };
      });
      return context;
    };
    return browser;
  };
  const scenarioUrl = new URL('../../../e2e/demo.test.js', import.meta.url);
  const heldBootstrap = process.argv.includes('--held-bootstrap');
  const readyBeforeSeed = process.argv.includes('--ready-before-seed');
  const snapshotOnly = process.argv.includes('--snapshot-only') || heldBootstrap;
  if (readyBeforeSeed && !heldBootstrap) throw new Error('--ready-before-seed requires --held-bootstrap');
  if (process.argv.includes('--early-writing') || heldBootstrap || snapshotOnly) {
    let source = await fs.readFile(scenarioUrl, 'utf8');
    const registration = "    await authenticatedPage.route('**/api/v1/ai/evaluate-writing', evaluateWriting);";
    const navigation = "    await authenticatedPage.goto(baseUrl, { waitUntil: 'networkidle' });";
    if (source.split(registration).length !== 2 || source.split(navigation).length !== 2) {
      throw new Error('Ticket 42 early-writing contrast requires the exact frozen 41 fixture anchors');
    }
    if (process.argv.includes('--early-writing')) {
      // One controlled contrast: restore the pre-41 interception position in memory.
      // The response fixture and every original assertion remain unchanged.
      source = source.replace(registration, '').replace(navigation, `${registration}\n${navigation}`);
    }
    if (heldBootstrap) {
      const reload = "    await authenticatedPage.reload({ waitUntil: 'networkidle' });";
      const seed = '    const snapshot = await authenticatedPage.evaluate(() => {';
      const seeded = "    assert.equal(snapshot, 42, 'the running app keeps a local snapshot for offline continuity');";
      const preserved = "    console.log('e2e: saved progress is not treated as offline access permission');";
      if (!source.includes(reload) || source.split(seed).length !== 2
        || source.split(seeded).length !== 2 || source.split(preserved).length !== 2) {
        throw new Error('Ticket 42 held-bootstrap contrast requires exact snapshot scenario anchors');
      }
      // Replay the precondition race independently of the repaired fixture. The GREEN variant
      // places the same public readiness milestone after releasing the controlled response.
      const readiness = /    \/\/ Bootstrap restores progress after network activity settles; wait for Today before seeding a snapshot\.\r?\n    await authenticatedPage\.locator\('#scr1\.on'\)\.waitFor\(\{ state: 'visible', timeout: 5_000 \}\);\r?\n/gu;
      if ((source.match(readiness) || []).length !== 1) {
        throw new Error('Ticket 42 controlled pair requires exactly one repaired reload readiness anchor');
      }
      source = source.replace(readiness, '');
      source = source.replace(reload, `
    await authenticatedPage.addInitScript(() => {
      const nativeFetch = window.fetch.bind(window);
      const control = { captured: false, response: null, release: null };
      const released = new Promise(resolve => { control.release = resolve; });
      let holding = true;
      window.__heldBootstrap42 = control;
      window.fetch = async (input, options) => {
        const response = await nativeFetch(input, options);
        const pathname = new URL(typeof input === 'string' ? input : input.url, location.href).pathname;
        if (!holding || pathname !== '/api/v1/progress' || options?.cache !== 'no-store') return response;
        holding = false;
        const payload = await response.clone().json();
        control.response = { learned: Number.isSafeInteger(payload.learned) ? payload.learned : null,
          learnedPresent: Object.hasOwn(payload, 'learned'),
          owner: response.headers.get('x-easyboost-response-owner') };
        control.captured = true;
        await released;
        return response;
      };
    });
    // Gate the actual fetch response, preserving HTTP cache and the original response bytes.
    // The network completes normally; only delivery to its waiting caller is controlled.
    await authenticatedPage.reload({ waitUntil: 'networkidle' });
    await authenticatedPage.waitForFunction(() => window.__heldBootstrap42?.captured,
      null, { timeout: 5_000 });
    const capturedResponse42 = await authenticatedPage.evaluate(() => window.__heldBootstrap42.response);
    console.log('[webkit42] controlled-bootstrap-response', JSON.stringify(capturedResponse42));
    assert.ok(capturedResponse42.learned === 0 || !capturedResponse42.learnedPresent,
      'the real existing server state must contain zero learned words or omit the field');
    const releaseBootstrap42 = () => authenticatedPage.evaluate(() => window.__heldBootstrap42.release());
`);
      if (readyBeforeSeed) {
        source = source.replace(seed, `    await releaseBootstrap42();
    await authenticatedPage.locator('#scr1.on').waitFor({ state: 'visible', timeout: 5_000 });
${seed}`);
      } else {
        source = source.replace(seeded, `${seeded}\n    await releaseBootstrap42();`);
      }
    }
    if (snapshotOnly) {
      const preserved = "    console.log('e2e: saved progress is not treated as offline access permission');";
      if (source.split(preserved).length !== 2) throw new Error('Ticket 42 snapshot stop anchor changed');
      source = source.replace(preserved, `${preserved}
    console.log('[webkit42] isolated snapshot diagnostic passed; later platform assertions were not run');
    return;`);
      source = source.replace('critical user flows passed', 'isolated snapshot diagnostic passed (not full platform acceptance)');
    }
    source = source.replace(/from '([^']+)'/gu, (_match, specifier) => {
      const resolved = specifier.startsWith('.') ? new URL(specifier, scenarioUrl).href
        : specifier.startsWith('node:') ? specifier : import.meta.resolve(specifier);
      return `from '${resolved}'`;
    }).replaceAll('import.meta.url', JSON.stringify(scenarioUrl.href));
    source += '\n//# sourceURL=ticket42-controlled-demo.mjs\n';
    await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
  } else {
    await import(scenarioUrl.href);
  }
}
