import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { chromeExecutable } from './browser-server-harness.js';

const [assetRoot, evidence] = process.argv.slice(2);
assert.ok(assetRoot && evidence, 'pass public directory and evidence directory');
await fs.mkdir(evidence, { recursive: true });
const assets = JSON.parse(await fs.readFile(path.join(assetRoot, 'asset-manifest.json'), 'utf8')).assets;
const origin = 'https://localhost';
const media = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2' };
const report = {};
const browser = await chromium.launch({ headless: true, executablePath: await chromeExecutable() });
try {
  for (const offline of [false, true]) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const errors = [];
    const requested = new Set();
    const missing = new Set();
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(({ offline }) => {
      window.simulatedOffline = offline;
      window.startupReads = [];
      window.swRegistrations = [];
      navigator.serviceWorker.register = url => {
        window.swRegistrations.push(url);
        return Promise.reject(new Error('PWA register called in Android'));
      };
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {
        AisyStartup: { probe({ path }) {
          window.startupReads.push(path);
          if (window.simulatedOffline) return Promise.reject(new Error('API unavailable'));
          return Promise.resolve({ status: 200 });
        } },
      } };
    }, { offline });
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      const relative = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      if (url.origin !== origin || !Object.hasOwn(assets, relative)) {
        missing.add(url.origin + url.pathname);
        return route.abort();
      }
      requested.add(relative);
      return route.fulfill({ path: path.join(assetRoot, relative), contentType: media[path.extname(relative)] });
    });
    await page.goto(origin);
    await page.locator('[data-first-launch-skip]:visible').click();
    const state = offline ? 'network-unknown' : 'no-session';
    await page.locator(offline ? '#access_gate[data-state="network-unknown"]' : '#scr5[data-access-state="no-session"]')
      .waitFor({ state: 'visible', timeout: 10000 });
    assert.equal(await page.locator('#scr1.on').count(), 0, 'no learner screen from an unauthenticated probe');
    const reads = await page.evaluate(() => ({ paths: window.startupReads, workers: window.swRegistrations }));
    assert.deepEqual(reads.workers, []);
    assert.ok(reads.paths.includes('/api/v1/me'));
    assert.ok(reads.paths.includes('/api/v1/auth/providers'));
    assert.deepEqual([...missing], []);
    assert.deepEqual(errors, []);
    const name = offline ? 'offline' : 'online';
    await page.screenshot({path: path.join(evidence, 'browser-sim-' + name + '.png')});
    report[name] = { state, ...reads, requested: [...requested].sort() };
    if (offline) {
      await page.evaluate(() => { window.simulatedOffline = false; });
      await page.locator('#access_gate_retry').click();
      await page.locator('#scr5[data-access-state="no-session"]').waitFor({ state: 'visible' });
      await page.locator('#access_gate').waitFor({ state: 'hidden' });
      report[name].retriedTo = 'no-session';
    }
    await context.close();
  }
} finally {
  await browser.close();
}
await fs.writeFile(path.join(evidence, 'browser-sim.json'), JSON.stringify(report, null, 2) + '\n');
console.log('Chromium simulation of packaged client: online/no-session, offline/retry, no SW, no external asset/API requests');
