import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createAiRoutes } from '../routes/ai.js';

test('the shipped common-word dictionary matches the active learner bank', () => {
  const project = fileURLToPath(new URL('..', import.meta.url));
  const result = execFileSync(process.execPath, ['scripts/sync-core-dictionary.js', '--check'], {
    cwd: project, encoding: 'utf8', timeout: 5_000,
  });
  assert.match(result, /299 entries/u);
});

test('a known word is translated for an authenticated owner without an AI provider call', async () => {
  const pass = (_req, _res, next) => next();
  let providerCalls = 0;
  const app = express();
  app.use(express.json());
  app.use(createAiRoutes({
    authentication: { auth(req, res, next) {
      const owner = req.get('x-test-user');
      if (!owner) return res.status(401).json({ error: { code: 'UNAUTHORIZED' } });
      req.user = owner; return next();
    } },
    access: {
      privacyPolicyVersion: 'dictionary-test-v1', createOperationLimiter: () => pass,
      requireAiBudget: pass, requireActiveSubscription: pass,
      requirePrivacyConsent: () => pass, hasAiBudget: async () => true,
    },
    db: {},
    providerClient: {
      limitsFor: () => ({ requestsPerHour: 120 }),
      askProvider() { providerCalls += 1; throw new Error('Provider must not run'); },
      aiProviders: [], askWithFallback() { providerCalls += 1; throw new Error('Provider must not run'); },
    },
  }).router);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const lookup = (headers, word='RELIABLE') => fetch(`${base}/api/v1/ai/generate-content`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ operation: 'dictionary_lookup', word }),
  });
  try {
    assert.equal((await lookup({})).status, 401);
    assert.equal((await lookup({ 'x-test-user': 'owner-a', 'x-easyboost-expected-owner': 'owner-b' })).status, 409);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await lookup({ 'x-test-user': 'owner-a', 'x-easyboost-expected-owner': 'owner-a' });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('x-easyboost-response-owner'), 'owner-a');
      const body = await response.json();
      assert.equal(body.data.tr, 'надёжный');
      assert.equal(body.provider, 'aisy-core-dictionary');
    }
    const shortWord = await lookup({ 'x-test-user': 'owner-a', 'x-easyboost-expected-owner': 'owner-a' }, 'she');
    assert.equal(shortWord.status, 200);
    assert.deepEqual((await shortWord.json()).data, { ipa: '', tr: 'она' });
    const inflected = await lookup({ 'x-test-user': 'owner-a', 'x-easyboost-expected-owner': 'owner-a' }, 'achievements');
    assert.equal(inflected.status, 200);
    const inflectedBody = await inflected.json();
    assert.equal(inflectedBody.provider, 'aisy-core-forms');
    assert.match(inflectedBody.data.tr, /Форма слова achievement: достижение/u);
    const broad = await lookup({ 'x-test-user': 'owner-a', 'x-easyboost-expected-owner': 'owner-a' }, 'hedge');
    assert.equal(broad.status, 200);
    const broadBody = await broad.json();
    assert.equal(broadBody.provider, 'wikdict');
    assert.equal(broadBody.data.source, 'wikdict');
    assert.match(broadBody.data.tr, /живая изгородь/u);
    const inflectedBroad = await lookup({ 'x-test-user': 'owner-a', 'x-easyboost-expected-owner': 'owner-a' }, 'boils');
    assert.equal(inflectedBroad.status, 200);
    assert.equal((await inflectedBroad.json()).provider, 'wikdict-form');
    for(const [word,translation] of [['constructor','конструктор'],['box','коробка'],['mean','значить'],['kind','добрый'],['hoping','hope'],['windows','окно']]){
      const response=await lookup({'x-test-user':'owner-a','x-easyboost-expected-owner':'owner-a'},word);
      assert.equal(response.status,200,word);const value=await response.json();
      assert.equal(typeof value.data.tr,'string',word);assert.ok(value.data.tr.includes(translation),`${word}: ${value.data.tr}`);
    }
    for(const [word,lemma] of [['passed','pass'],['called','call'],['missed','miss'],['killed','kill'],['pulled','pull'],
      ['uses','use'],['lies','lie'],['hoped','hope'],['hoping','hope'],['hopped','hop'],['hopping','hop'],
      ['passes','pass'],['boxes','box'],['tries','try'],['takes','take']]){
      const response=await lookup({'x-test-user':'owner-a','x-easyboost-expected-owner':'owner-a'},word);
      assert.equal(response.status,200,word);const value=await response.json();
      assert.match(value.data.tr,new RegExp(`^(?:Возможная форма слова|Форма слова) ${lemma}:`,'u'),word);
    }
    assert.equal(providerCalls, 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
