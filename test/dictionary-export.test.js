import test from 'node:test';
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import express from 'express';
import {createDictionaryRoutes} from '../routes/dictionary.js';

test('the attributed CC BY-SA subset is publicly exportable without learner data', async () => {
  const app=express();app.use(createDictionaryRoutes());
  const server=app.listen(0,'127.0.0.1');
  await new Promise((resolve)=>server.once('listening',resolve));
  try {
    const response=await fetch(`http://127.0.0.1:${server.address().port}/api/v1/dictionary/export`);
    assert.equal(response.status,200);
    assert.match(response.headers.get('content-disposition'),/aisy-wikdict-en-ru-v1\.json\.gz/u);
    const data=JSON.parse(gunzipSync(Buffer.from(await response.arrayBuffer())).toString('utf8'));
    assert.equal(data.license,'CC-BY-SA-4.0');
    assert.ok(Object.keys(data.words).length>=60_000);
    assert.ok(data.words.bank.includes('банк'));
    assert.ok(data.words.bank.includes('берег'));
    assert.equal(data.formatVersion,2);
    assert.ok(data.senses.bank.some(entry=>entry.values.includes('берег')));
    assert.equal(Object.hasOwn(data,'users'),false);
  } finally {await new Promise((resolve)=>server.close(resolve))}
});
