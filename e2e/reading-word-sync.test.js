import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import { chromium } from 'playwright';
import {
  availablePort, chromeExecutable, createActiveSubscriptionPage, stopProcess, waitForReady,
} from './browser-server-harness.js';
import { createReleaseServerEnvironment, prepareReleaseBrowserBoundary } from './aisy-learner-release-safety.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const project = process.env.AISY_CARD11_SOURCE || root;
const jwtSecret = randomBytes(32).toString('hex');
const owners = ['r3-word-503', 'r3-word-200', 'r3-word-remove', 'r3-word-other', 'r3-word-cold-fresh', 'r3-word-cold-stale',
  'r4-word-confirmed', 'r4-word-removal', 'r4-word-other', 'r4-word-readd-rollback',
  'r14-word-known', 'r14-word-known-repeat', 'r14-word-known-local-retry', 'r14-word-known-network-retry'];
const viewport = { width: 375, height: 812 };
let temporary, browser, child, baseUrl;

before(async () => {
  temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-reading-word-sync-'));
  const data = path.join(temporary, 'data.json');
  await fs.writeFile(data, JSON.stringify({
    users: Object.fromEntries(owners.map((owner) => [owner, {
      created: Date.now(), sub_until: Date.now() + 86_400_000,
      privacy_consent: { text_processing: true, voice_processing: true, policy_version: '2026-08-26-vk-id-v1' },
    }])),
    progress: Object.fromEntries(owners.map((owner) => [owner, {}])),
  }));
  const port = await availablePort();
  baseUrl = 'http://127.0.0.1:' + port;
  child = spawn(process.execPath, ['server.js'], {
    cwd: project, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: createReleaseServerEnvironment({
      NODE_ENV: 'test', PORT: String(port), APP_URL: baseUrl, VK_ID_MODE: 'local',
      DATABASE_PROVIDER: 'file', DATA_FILE: data, JWT_SECRET: jwtSecret,
      WORKSHOP_ENABLED: 'true', ADAPTIVE_LEARNING_ENABLED: 'false',
    }),
  });
  const output = [];
  child.stdout.on('data', (chunk) => output.push(String(chunk)));
  child.stderr.on('data', (chunk) => output.push(String(chunk)));
  await waitForReady(baseUrl, child, output);
  browser = await chromium.launch({ executablePath: await chromeExecutable(), headless: true });
  console.log('Chromium ' + browser.version() + ', 375×812 CSS px, loopback Express file store');
});

after(async () => {
  await browser?.close();
  await stopProcess(child);
  if (!temporary) return;
  const resolved = await fs.realpath(temporary);
  assert.equal(path.dirname(resolved), await fs.realpath(os.tmpdir()));
  assert.ok(path.basename(resolved).startsWith('aisy-reading-word-sync-'));
  await fs.rm(resolved, { recursive: true, force: true });
});

const visible = (locator) => locator.waitFor({ timeout: 8_000, state: 'visible' });

async function open(owner, exercise) {
  const { page, context } = await createActiveSubscriptionPage(browser, {
    baseUrl, username: owner, jwtSecret,
    contextOptions: { viewport, hasTouch: true, isMobile: true, reducedMotion: 'reduce', serviceWorkers: 'block' },
  });
  const guard = await prepareReleaseBrowserBoundary(context, { applicationOrigin: baseUrl });
  try {
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await visible(page.locator('#scr1.on'));
    await exercise(page, context);
    assert.deepEqual(guard.browserFailures, []);
    assert.deepEqual(guard.paidBoundaryCalls, []);
  } finally {
    await context.close();
  }
}

async function reading(page) {
  await page.locator('#today-open-workshop').tap();
  await page.locator('#aisy-workshop.on [data-workshop-action=enter]').tap();
  await page.locator('#aisy-workshop.on [data-workshop-action=map]').tap();
  await page.locator('#aisy-workshop.on [data-workshop-stage=map]')
    .getByRole('button', { name: 'Эдинбург — Чтение' }).locator('.atlas-interactive-label').tap();
  await page.getByRole('button', { name: 'Начать Task 10' }).tap();
  await visible(page.locator('#scr7.on .reading-practice'));
}

async function practiceTab(context) {
  const page = await context.newPage();
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await visible(page.locator('#scr1.on'));
  await page.locator('#aisy-shell-nav [data-destination=practice]').tap();
  await page.locator('#aisy-practice.on .practice-row[data-skill=reading] button').tap();
  await visible(page.locator('#scr7.on .reading-practice'));
  return page;
}

async function switchOwner(context, owner) {
  await context.clearCookies();
  await context.addCookies([{
    url: baseUrl, name: 'eb_token', value: jwt.sign({ u: owner }, jwtSecret, { expiresIn: '1h' }),
    httpOnly: true, sameSite: 'Lax',
  }]);
  const other = await context.newPage();
  await other.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  const retry = other.locator('#access_gate_retry'), ready = other.locator('#scr1.on');
  await visible(ready.or(retry).first());
  if (await retry.isVisible()) await retry.tap();
  await visible(ready);
  await other.waitForFunction((name) => window.EasyBoostSync.currentOwnerBinding()?.username === name, owner);
  return other;
}

const readingWord = (page, index) => page.locator('#r_area .reading-field-card').nth(3).locator('.reading-word').nth(index);

async function lookUp(page, index) {
  const word = readingWord(page, index);
  const value = await word.getAttribute('data-w');
  await word.tap();
  await visible(page.locator('#r_pop[open][data-lookup-state=online]'));
  return value;
}

async function addWord(page, index) {
  const word = await lookUp(page, index);
  await page.getByRole('button', { name: '+ Учить', exact: true }).tap();
  return word;
}

async function progress(page, owner) {
  const response = await page.request.get(baseUrl + '/api/v1/progress',
    { headers: { 'X-EasyBoost-Expected-Owner': owner } });
  assert.equal(response.status(), 200);
  return response.json();
}

async function wordProgress(page, owner) {
  const response = await page.request.get(baseUrl + '/api/v1/word-progress',
    { headers: { 'X-EasyBoost-Expected-Owner': owner } });
  assert.equal(response.status(), 200);
  return (await response.json()).words;
}

const wordsOf = (state) => (state.personalWords || []).map((card) => card.word).sort();

async function eventually(get, matches) {
  const deadline = Date.now() + 8_000;
  let actual;
  while (Date.now() < deadline) {
    actual = await get();
    if (matches(actual)) return actual;
    await new Promise((resolve) => setTimeout(resolve, 65));
  }
  assert.fail('Unexpected final state: ' + JSON.stringify(actual));
}

async function holdFirstWordPost(page, status) {
  const requested = Promise.withResolvers(), delayed = Promise.withResolvers();
  const writes = [];
  await page.route('**/api/v1/progress/modules', async (route) => {
    const snapshot = route.request().postDataJSON()?.modules;
    if (!Array.isArray(snapshot?.personalWords)) return route.fallback();
    writes.push(snapshot);
    if (writes.length !== 1) return route.fallback();
    const response = status === 200 ? await route.fetch() : null;
    requested.resolve();
    await delayed.promise;
    if (response) return route.fulfill({ response });
    return route.fulfill({ status: 503, json: { error: { code: 'NETWORK_ERROR' } } });
  });
  return { writes, firstRequest: requested.promise, release: delayed.resolve };
}

test('Reading “✓ Знаю” delivers the personal card and separate self-report without another action', async () => {
  const owner = 'r14-word-known';
  await open(owner, async (page) => {
    await reading(page);
    const text = decodeURIComponent(await readingWord(page, 2).getAttribute('data-context'));
    const word = await lookUp(page, 2);
    await page.getByRole('button', { name: '✓ Знаю', exact: true }).tap();
    const review = await eventually(
      async () => (await wordProgress(page, owner)).find((candidate) => candidate.word === word),
      (candidate) => candidate?.lastOutcome === 'knew');
    assert.equal(review.lastMode, 'russian_reveal');
    assert.equal(review.reviewCount, 1);
    assert.equal(review.dimensions.meaning.evidence, 'self_reported');
    assert.equal(review.dimensions.meaning.independentSuccesses, 0);
    const state = await eventually(() => progress(page, owner),
      (candidate) => candidate.wstatus?.[word] === 'know' && wordsOf(candidate).includes(word));
    assert.deepEqual(wordsOf(state), [word]);
    assert.equal(state.personalWords[0].id, 'personal:' + word);
    assert.deepEqual(state.personalWords[0].contexts.map(({ source, readingProvenance, text }) =>
      ({ source, readingProvenance, text })), [{ source: 'reading', readingProvenance: 'canonical', text }]);
    assert.ok(await page.locator('#scr7.on .reading-practice').isVisible());
  });
});

test('a repeated Reading “✓ Знаю” before publication adds just one self-report', async () => {
  const owner = 'r14-word-known-repeat';
  await open(owner, async (page) => {
    await reading(page);
    const word = await addWord(page, 2);
    await eventually(() => progress(page, owner), (state) => state.wstatus?.[word] === 'learn');
    await page.waitForFunction(() => !window.EasyBoostSync.pendingModules().personalWords);
    const text = decodeURIComponent(await readingWord(page, 2).getAttribute('data-context'));
    const post = await holdFirstWordPost(page, 200);
    const releaseLock = await page.evaluateHandle(async () => {
      const { username, generation } = window.EasyBoostSync.currentOwnerBinding();
      const acquired = Promise.withResolvers(), held = Promise.withResolvers();
      void window.EasyBoostSync.withOwnerIncarnationLock({ owner: username, ownerGeneration: generation }, () => {
        acquired.resolve();
        return held.promise;
      });
      await acquired.promise;
      return held.resolve;
    });
    try {
      const know = page.getByRole('button', { name: '✓ Знаю', exact: true });
      for (let attempt = 0; attempt < 2; attempt += 1) {
        assert.equal(await lookUp(page, 2), word);
        await know.tap();
      }
      assert.equal((await progress(page, owner)).wstatus?.[word], 'learn');
      await releaseLock.evaluate((release) => release());
      await eventually(() => post.writes, (writes) => writes.length > 0);
      assert.equal(post.writes[0].wstatus[word], 'know');
      post.release();
      const state = await eventually(() => progress(page, owner), (candidate) => candidate.wstatus?.[word] === 'know');
      assert.deepEqual(wordsOf(state), [word]);
      assert.deepEqual(state.personalWords[0].contexts.map((context) => context.text), [text]);
      const review = await eventually(
        async () => (await wordProgress(page, owner)).find((candidate) => candidate.word === word), Boolean);
      assert.equal(review.reviewCount, 1);
      assert.equal(review.dimensions.meaning.attempts, 1);
    } finally {
      await releaseLock.evaluate((release) => release());
      await releaseLock.dispose();
      post.release();
    }
  });
});

test('one Reading “✓ Знаю” recovers its self-report after a local outbox write fails', async () => {
  const owner = 'r14-word-known-local-retry';
  await open(owner, async (page) => {
    await reading(page);
    const word = await lookUp(page, 2);
    const attempts = await page.evaluateHandle(() => {
      const set = Storage.prototype.setItem;
      const failures = { count: 0 };
      Storage.prototype.setItem = function(key, value) {
        if (this === localStorage && key.startsWith('easyboost.word-progress-journal.v1:')
          && key.includes(':entry:') && !failures.count) {
          failures.count += 1;
          throw new DOMException('Simulated SRS journal write failure', 'QuotaExceededError');
        }
        return set.call(this, key, value);
      };
      return failures;
    });
    const know = page.getByRole('button', { name: '✓ Знаю', exact: true });
    await know.tap();
    const first = await eventually(() => progress(page, owner), (candidate) => candidate.wstatus?.[word] === 'know');
    assert.deepEqual(wordsOf(first), [word]);
    assert.equal(await attempts.evaluate(({ count }) => count), 1);
    const reviews = await eventually(() => wordProgress(page, owner), (rows) => rows.length > 0);
    assert.equal(reviews.length, 1);
    assert.equal(reviews[0].word, word);
    assert.equal(reviews[0].reviewCount, 1);
    assert.equal(reviews[0].dimensions.meaning.evidence, 'self_reported');
    assert.equal(reviews[0].dimensions.meaning.independentSuccesses, 0);
    await attempts.dispose();
  });
});

test('Reading self-report delivery retries a temporary HTTP 503 without another action', async () => {
  const owner = 'r14-word-known-network-retry';
  await open(owner, async (page) => {
    await reading(page);
    const writes = [];
    await page.route('**/api/v1/word-progress', (route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      writes.push(route.request().postDataJSON());
      if (writes.length === 1) return route.fulfill({ status: 503, json: { error: { code: 'TEMPORARY_FIXTURE' } } });
      return route.fallback();
    });
    const word = await lookUp(page, 2);
    await page.getByRole('button', { name: '✓ Знаю', exact: true }).tap();
    const state = await eventually(() => progress(page, owner), (candidate) => candidate.wstatus?.[word] === 'know');
    assert.deepEqual(wordsOf(state), [word]);
    const reviews = await eventually(
      async () => ({ attempts: writes.length, reviews: await wordProgress(page, owner) }),
      (result) => result.reviews.length > 0);
    assert.equal(reviews.attempts, 2);
    assert.deepEqual(writes[1], writes[0]);
    assert.equal(reviews.reviews[0].word, word);
    assert.equal(reviews.reviews[0].reviewCount, 1);
    assert.equal(reviews.reviews[0].dimensions.meaning.evidence, 'self_reported');
    assert.ok(await page.locator('#scr7.on .reading-practice').isVisible());
  });
});

for (const status of [503, 200]) test('two Reading words survive a delayed HTTP ' + status, async () => {
  const owner = 'r3-word-' + status;
  await open(owner, async (page) => {
    await reading(page);
    const post = await holdFirstWordPost(page, status);
    try {
      const first = await addWord(page, 2);
      await Promise.race([post.firstRequest, new Promise((_, reject) => {
        setTimeout(() => reject(new Error('First personal words POST was not observed')), 8_000).unref();
      })]);
      const second = await addWord(page, 4);
      assert.notEqual(first, second);
      const expected = [first, second].sort();
      await page.waitForFunction((wanted) => {
        const words = (value) => (value?.personalWords || []).map((card) => card.word).sort().join();
        return words(window.S) === wanted.join() && words(window.EasyBoostSync.pendingModules()) === wanted.join();
      }, expected);
      assert.deepEqual(wordsOf(await progress(page, owner)), status === 200 ? [first] : []);
      assert.deepEqual(post.writes.map(wordsOf), [[first]]);
      post.release();
      await eventually(() => progress(page, owner), (state) => wordsOf(state).join() === expected.join());
      assert.deepEqual(post.writes.map(wordsOf), [[first], expected]);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await visible(page.locator('#scr1.on'));
      assert.deepEqual(await page.evaluate(() => window.S.personalWords.map((card) => card.word).sort()), expected);
      assert.deepEqual(wordsOf(await progress(page, owner)), expected);
    } finally { post.release(); }
  });
});

test('a later personal-word deletion survives a failed earlier add and stays in its account', async () => {
  const owner = 'r3-word-remove';
  await open(owner, async (page, context) => {
    await reading(page);
    const post = await holdFirstWordPost(page, 503);
    try {
      const first = await addWord(page, 2);
      await Promise.race([post.firstRequest, new Promise((_, reject) => {
        setTimeout(() => reject(new Error('First personal words POST was not observed')), 8_000).unref();
      })]);
      await lookUp(page, 4);
      await page.locator('[data-reading-action=goto-dictionary]').tap();
      await visible(page.locator('#scr2.on'));
      await page.locator('.vocab-source-personal .vocab-word-open').tap();
      page.once('dialog', (dialog) => dialog.accept());
      await page.getByRole('button', { name: 'Удалить личную карточку', exact: true }).tap();
      const id = 'personal:' + first;
      await page.waitForFunction((removed) => {
        const modules = window.EasyBoostSync.pendingModules();
        return modules.personalWords?.length === 0 && modules.personalWordTombstones?.includes(removed);
      }, id);
      post.release();
      const accepted = await eventually(() => progress(page, owner),
        (state) => state.personalWordTombstones?.includes(id));
      assert.deepEqual(wordsOf(accepted), []);
      assert.deepEqual(post.writes.map(wordsOf), [[first], []]);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await visible(page.locator('#scr1.on'));
      assert.deepEqual(await page.evaluate(() => window.S.personalWords), []);
      assert.ok(await page.evaluate((removed) => window.S.personalWordTombstones.includes(removed), id));
      await page.close();
      const other = await switchOwner(context, 'r3-word-other');
      assert.deepEqual(await other.evaluate(() => window.S.personalWords), []);
      assert.deepEqual(await other.evaluate(() => window.S.personalWordTombstones), []);
      const otherProgress = await progress(other, 'r3-word-other');
      assert.deepEqual(wordsOf(otherProgress), []);
      assert.deepEqual(otherProgress.personalWordTombstones || [], []);
    } finally { post.release(); }
  });
});

test('adding a word from a second tab retains the first tab’s already acknowledged word', async () => {
  const owner = 'r4-word-confirmed';
  await open(owner, async (first, context) => {
    await reading(first);
    const second = await practiceTab(context);
    const firstWord = await addWord(first, 2);
    await eventually(() => progress(first, owner), (state) => wordsOf(state).join() === firstWord);
    await first.waitForFunction(() => !window.EasyBoostSync.pendingModules().personalWords);
    assert.deepEqual(await second.evaluate(() => window.S.personalWords), []);
    const secondWord = await addWord(second, 5);
    assert.notEqual(firstWord, secondWord);
    const expected = [firstWord, secondWord].sort();
    await eventually(() => progress(second, owner), (state) => wordsOf(state).join() === expected.join());
    await first.close();
    await second.reload({ waitUntil: 'domcontentloaded' });
    await visible(second.locator('#scr1.on'));
    assert.deepEqual(await second.evaluate(() => window.S.personalWords.map((card) => card.word).sort()), expected);
    assert.deepEqual(wordsOf(await progress(second, owner)), expected);
  });
});

test('an old vocabulary tab deletes one word without losing a newer word or allowing a stale re-add', async () => {
  const owner = 'r4-word-removal';
  await open(owner, async (first, context) => {
    await reading(first);
    const removedWord = await addWord(first, 2);
    await eventually(() => progress(first, owner), (state) => wordsOf(state).join() === removedWord);
    await first.waitForFunction(() => !window.EasyBoostSync.pendingModules().personalWords);
    const second = await practiceTab(context);
    const retainedWord = await addWord(first, 5);
    assert.notEqual(removedWord, retainedWord);
    await eventually(() => progress(first, owner), (state) => wordsOf(state).length === 2);
    await first.waitForFunction(() => !window.EasyBoostSync.pendingModules().personalWords);
    assert.deepEqual(await second.evaluate(() => window.S.personalWords.map((card) => card.word)), [removedWord]);
    await lookUp(first, 2);
    await lookUp(second, 4);
    await second.locator('[data-reading-action=goto-dictionary]').tap();
    await visible(second.locator('#scr2.on'));
    await second.locator('.vocab-source-personal .vocab-word-open').tap();
    second.once('dialog', (dialog) => dialog.accept());
    await second.getByRole('button', { name: 'Удалить личную карточку', exact: true }).tap();
    const removedId = 'personal:' + removedWord;
    const accepted = await eventually(() => progress(second, owner),
      (state) => state.personalWordTombstones?.includes(removedId));
    assert.deepEqual(wordsOf(accepted), [retainedWord]);
    await second.waitForFunction(() => !window.EasyBoostSync.pendingModules().personalWords);
    await first.getByRole('button', { name: '+ Учить', exact: true }).tap();
    await first.waitForFunction((word) => !window.S.personalWords.some((card) => card.word === word), removedWord);
    // The existing dialog is still based on the old observation even after state refresh.
    await first.getByRole('button', { name: '+ Учить', exact: true }).tap();
    assert.ok(await first.evaluate((word) => !window.S.personalWords.some((card) => card.word === word), removedWord));
    await first.reload({ waitUntil: 'domcontentloaded' });
    await visible(first.locator('#scr1.on'));
    assert.deepEqual(await first.evaluate(() => window.S.personalWords.map((card) => card.word)), [retainedWord]);
    assert.ok(await first.evaluate((id) => window.S.personalWordTombstones.includes(id), removedId));
    assert.deepEqual(wordsOf(await progress(first, owner)), [retainedWord]);
    await first.close();
    await second.close();
    const refreshed = await practiceTab(context);
    assert.equal(await addWord(refreshed, 2), removedWord);
    const readded = await eventually(() => progress(refreshed, owner), (state) => wordsOf(state).length === 2);
    assert.deepEqual(wordsOf(readded), [removedWord, retainedWord].sort());
    assert.ok(!readded.personalWordTombstones.includes(removedId));
    await refreshed.close();
    const other = await switchOwner(context, 'r4-word-other');
    assert.deepEqual(await other.evaluate(() => window.S.personalWords), []);
    assert.deepEqual(await other.evaluate(() => window.S.personalWordTombstones), []);
  });
});

test('a journaled re-add survives restart after the progress queue write fails', async () => {
  const owner = 'r4-word-readd-rollback';
  await open(owner, async (page) => {
    await reading(page);
    const word = await addWord(page, 2);
    const id = 'personal:' + word;
    await eventually(() => progress(page, owner), (state) => wordsOf(state).join() === word);
    await page.waitForFunction(() => !window.EasyBoostSync.pendingModules().personalWords);
    await lookUp(page, 4);
    await page.locator('[data-reading-action=goto-dictionary]').tap();
    await visible(page.locator('#scr2.on'));
    await page.locator('.vocab-source-personal .vocab-word-open').tap();
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: 'Удалить личную карточку', exact: true }).tap();
    await eventually(() => progress(page, owner), (state) => state.personalWordTombstones?.includes(id));
    await page.waitForFunction(() => !window.EasyBoostSync.pendingModules().personalWords);
    await page.locator('#aisy-shell-back').tap();
    await visible(page.locator('#scr7.on .reading-practice'));
    await page.evaluate(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (this === localStorage && key === 'easyboost_pending_modules_v3') {
          throw new DOMException('Simulated progress queue quota failure', 'QuotaExceededError');
        }
        return set.call(this, key, value);
      };
    });
    assert.equal(await addWord(page, 2), word);
    await page.waitForFunction((wanted) => {
      const binding = window.EasyBoostSync.currentOwnerBinding();
      const projection = window.EasyBoostStore.readingWordProjection(binding);
      return projection?.personalWords.some((card) => card.word === wanted)
        && window.EasyBoostStore.readingWordEdits(binding).length > 0
        && !window.EasyBoostSync.pendingModules().personalWords;
    }, word);
    assert.deepEqual(wordsOf(await progress(page, owner)), []);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await visible(page.locator('#scr1.on'));
    assert.deepEqual(await page.evaluate(() => window.S.personalWords.map((card) => card.word)), [word]);
    const saved = await eventually(() => progress(page, owner), (state) => wordsOf(state).join() === word);
    assert.ok(!saved.personalWordTombstones.includes(id));
  });
});

for (const snapshot of ['fresh', 'stale']) test(`a cold tab keeps acknowledged words after a ${snapshot} first progress GET`, async () => {
  const owner = 'r3-word-cold-' + snapshot;
  await open(owner, async (page, context) => {
    await reading(page);
    const post = await holdFirstWordPost(page, 200);
    const incoming = Promise.withResolvers(), delayed = Promise.withResolvers();
    try {
      const first = await addWord(page, 2);
      await Promise.race([post.firstRequest, new Promise((_, reject) => {
        setTimeout(() => reject(new Error('First personal words POST was not observed')), 8_000).unref();
      })]);
      const cold = await context.newPage();
      let requests = 0;
      await cold.route('**/api/v1/progress', async (route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        requests += 1;
        if (requests !== 1) return route.fallback();
        const captured = snapshot === 'stale' ? await route.fetch() : null;
        incoming.resolve();
        await delayed.promise;
        if (captured) return route.fulfill({ response: captured });
        return route.fallback();
      });
      await cold.goto(baseUrl, { waitUntil: 'domcontentloaded' });
      await Promise.race([incoming.promise, new Promise((_, reject) => {
        setTimeout(() => reject(new Error('Cold progress read was not observed')), 8_000).unref();
      })]);
      const second = await addWord(page, 4);
      const expected = [first, second].sort();
      assert.notEqual(first, second);
      await page.waitForFunction(() => window.EasyBoostSync.pendingModules().personalWords?.length === 2);
      post.release();
      await eventually(() => progress(page, owner), (state) => wordsOf(state).join() === expected.join());
      await page.waitForFunction(() => !window.EasyBoostSync.pendingModules().personalWords);
      delayed.resolve();
      await visible(cold.locator('#scr1.on'));
      assert.deepEqual(await cold.evaluate(() => window.S.personalWords.map((card) => card.word).sort()), expected);
      assert.equal(requests, 2);
      assert.deepEqual(wordsOf(await progress(page, owner)), expected);
    } finally { post.release(); delayed.resolve(); }
  });
});
