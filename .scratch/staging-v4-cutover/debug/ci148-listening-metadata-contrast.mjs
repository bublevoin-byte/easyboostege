// Issue53 scratch diagnostics only. Executes the complete original scenario with
// its sole approved metadata insertion; overflow mode changes only its disposable
// browser DOM and expects the original height assertion to remain RED.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { verifyReleaseArtifact } from '../../../scripts/verify-release-artifact.js';
import { createReleaseServerEnvironment } from '../../../e2e/aisy-learner-release-safety.js';

const expectedSha = 'e3d4ac64f2474622e42197364c8f5aba87f3ef51';
const candidateSha256 = '590a2ed4912db85a6fb73e7d6d219b0694d1f9ebcab132d153b7b5929e19f61b';
const mode = process.argv[2] || 'scenario';
assert.ok(['scenario', 'overflow'].includes(mode), 'fixed diagnostic mode');
const sourcePath = 'e2e/reading-listening-paper.test.js';
const source = await fs.readFile(sourcePath, 'utf8');
assert.equal(createHash('sha256').update(source).digest('hex'), candidateSha256,
  'run only the independently reviewable frozen diagnostic candidate');
const normalize = (value) => value.replace(/\r\n/gu, '\n');
const candidate = normalize(source);
const published = normalize(execFileSync('git', ['show', `${expectedSha}:${sourcePath}`], { encoding: 'utf8' }));
const insertionStart = candidate.indexOf('      // Temporary CI148 geometry evidence,');
const insertionEnd = candidate.indexOf('    };\n  },{screenId,prefix});', insertionStart);
assert.ok(insertionStart > 0 && insertionEnd > insertionStart);
assert.equal(candidate.slice(0, insertionStart) + candidate.slice(insertionEnd), published,
  'all published scenario bytes outside the diagnostic return property remain unchanged');
assert.equal(execFileSync('git', ['diff', '--name-only', expectedSha, '--', 'public'],
  { encoding: 'utf8' }).trim(), '', 'published product sources remain unchanged');
const artifact = await verifyReleaseArtifact();
const manifest = JSON.parse(await fs.readFile('dist/public/asset-manifest.json', 'utf8'));
console.log(JSON.stringify({ event: 'provenance', expectedSha, candidateSha256, mode,
  aggregateSha256: artifact.aggregateSha256, releaseVersion: manifest.releaseVersion,
  assets: artifact.assets, entry: manifest.entry }));

// The imported scenario owns its existing temp fixture. Validate canonical
// containment before allowing that exact scenario's recursive cleanup.
const tempRoot = await fs.realpath(path.resolve(os.tmpdir()));
const fixturePrefix = 'reading-listening-paper-';
const ownedFixtures = new Set();
const originalMkdtemp = fs.mkdtemp.bind(fs), originalRm = fs.rm.bind(fs);
fs.mkdtemp = async (prefix, ...args) => {
  const resolvedPrefix = path.resolve(prefix);
  if (path.basename(resolvedPrefix) !== fixturePrefix) return originalMkdtemp(prefix, ...args);
  assert.equal(await fs.realpath(path.dirname(resolvedPrefix)), tempRoot);
  const created = await originalMkdtemp(prefix, ...args);
  const canonical = await fs.realpath(created);
  assert.equal(path.dirname(canonical), tempRoot);
  assert.ok(path.basename(canonical).startsWith(fixturePrefix)
    && path.basename(canonical).length > fixturePrefix.length);
  ownedFixtures.add(canonical);
  return canonical;
};
fs.rm = async (target, options) => {
  const resolved = path.resolve(target);
  if (!ownedFixtures.has(resolved)) return originalRm(target, options);
  const canonical = await fs.realpath(resolved);
  assert.equal(canonical, resolved, 'cleanup refuses a linked fixture');
  assert.equal(path.dirname(canonical), tempRoot);
  assert.ok(ownedFixtures.has(canonical), 'cleanup only names this scenario-created fixture');
  await originalRm(canonical, options);
  ownedFixtures.delete(canonical);
};

const environment = createReleaseServerEnvironment({});
for (const name of Object.keys(process.env)) delete process.env[name];
Object.assign(process.env, environment);
const canary = 'ISSUE53_PRIVATE_CANARY_DO_NOT_EMIT';
let overflowInjected = false, browserVersion;
let externalRequests = 0;
const launch = chromium.launch.bind(chromium);
chromium.launch = async (...args) => {
  const browser = await launch(...args);
  browserVersion = browser.version();
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...options) => {
    const context = await newContext(...options);
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.hostname === '127.0.0.1') return route.continue();
      externalRequests += 1;
      return route.abort('blockedbyclient');
    });
    if (mode === 'overflow') {
      const newPage = context.newPage.bind(context);
      context.newPage = async (...pageOptions) => {
        const page = await newPage(...pageOptions);
        const evaluate = page.evaluate.bind(page);
        page.evaluate = async (expression, argument) => {
          if (!overflowInjected && argument?.screenId === 'scr4' && argument?.prefix === 'l'
            && expression.toString().includes('viewportGeometry:')
            && page.viewportSize()?.width === 1920 && page.viewportSize()?.height === 1440) {
            const matching = await evaluate(() => Boolean(document.querySelector('#scr4 .listening-audio')
              && document.querySelector('#scr4 .listening-choice-list[role="radiogroup"] [role="radio"]:not(:disabled)')));
            if (matching) {
              await evaluate((privateCanary) => {
                document.documentElement.style.setProperty('min-height', '1920px', 'important');
                const privateNode = document.createElement('div');
                privateNode.hidden = true;
                privateNode.textContent = privateCanary;
                privateNode.setAttribute('data-private-diagnostic-canary', privateCanary);
                document.body.append(privateNode);
                localStorage.setItem('issue53.private-diagnostic-canary', privateCanary);
              }, canary);
              overflowInjected = true;
            }
          }
          return evaluate(expression, argument);
        };
        return page;
      };
    }
    return context;
  };
  return browser;
};

function verifyGeometry(geometry) {
  const sameKeys = (value, expected) => assert.deepEqual(Object.keys(value).sort(), expected.split(' ').sort());
  sameKeys(geometry, 'root body visualViewport scrollX scrollY');
  sameKeys(geometry.root, 'top right bottom left width height clientWidth clientHeight offsetWidth offsetHeight');
  sameKeys(geometry.body, 'top right bottom left width height clientWidth clientHeight offsetWidth offsetHeight scrollWidth scrollHeight minHeightPx minBlockSizePx');
  sameKeys(geometry.visualViewport, 'width height offsetLeft offsetTop pageLeft pageTop scale');
  const numericLeaves = (value) => {
    if (value === null) return;
    if (typeof value === 'object') { Object.values(value).forEach(numericLeaves); return; }
    assert.equal(typeof value, 'number');
    assert.ok(Number.isFinite(value));
  };
  numericLeaves(geometry);
  const serialized = JSON.stringify(geometry);
  assert.ok(Buffer.byteLength(serialized) < 2048, 'fixed metadata remains below 2 KiB');
  assert.ok(!serialized.includes(canary), 'new metadata excludes DOM/storage privacy canary');
  return Buffer.byteLength(serialized);
}

const started = performance.now();
let originalFailure;
try {
  await import('../../../e2e/reading-listening-paper.test.js');
} catch (error) {
  originalFailure = error;
} finally {
  fs.mkdtemp = originalMkdtemp;
  fs.rm = originalRm;
}
assert.equal(ownedFixtures.size, 0, 'owned temporary fixture cleaned up');
assert.equal(externalRequests, 0, 'no external browser request was attempted');
if (mode === 'scenario') {
  if (originalFailure) throw originalFailure;
  console.log(JSON.stringify({ event: 'exact-scenario', verdict: 'GREEN', mode,
    browser: browserVersion, candidateSha256, elapsedMs: performance.now() - started }));
} else {
  assert.equal(overflowInjected, true, 'contrast reached real Listening matching/audio landscape UI');
  assert.equal(originalFailure?.code, 'ERR_ASSERTION');
  const prefix = 'Listening matching task with audio · 1440 landscape: document is taller than the viewport ';
  assert.ok(originalFailure.message.startsWith(prefix),
    `the original height assertion stays RED; observed ${originalFailure.message.split(' {', 1)[0]}`);
  const metrics = JSON.parse(originalFailure.message.slice(prefix.length));
  assert.deepEqual(metrics.viewport, { width: 1920, height: 1440 });
  assert.ok(metrics.documentHeight > metrics.viewport.height, 'actual document overflow, no fabricated metrics');
  assert.equal(metrics.viewportGeometry.root.height, 1920);
  const metadataBytes = verifyGeometry(metrics.viewportGeometry);
  console.log(JSON.stringify({ event: 'actual-overflow-contrast', verdict: 'EXPECTED_RED', mode,
    browser: browserVersion, candidateSha256, elapsedMs: performance.now() - started,
    assertion: prefix.trim(), originalCode: originalFailure.code,
    viewport: metrics.viewport, documentHeight: metrics.documentHeight,
    frame: metrics.frame, viewportGeometry: metrics.viewportGeometry,
    metadataBytes, privateCanaryExcluded: true, externalRequests }));
}
