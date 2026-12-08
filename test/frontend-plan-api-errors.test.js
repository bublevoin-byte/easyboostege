import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import vm from 'node:vm';

const source = await fs.readFile(new URL('../public/api.js', import.meta.url), 'utf8');
function apiWithError(error) {
  const window = {
    location: { origin: 'http://localhost', protocol: 'http:' },
    fetch: async () => new Response(JSON.stringify({ error }), { status: 409 }),
  };
  vm.runInNewContext(source, { window });
  return window.EasyBoostApi;
}
test('first plan prerequisite errors give a concrete next step through the real API adapter', async () => {
  for (const [code, copy] of [
    ['ADAPTIVE_INITIAL_DIAGNOSTIC_REQUIRED', /пройдите короткую диагностику/u],
    ['ADAPTIVE_GOAL_REQUIRED', /сохраните цель и дату/u],
  ]) {
    const api = apiWithError({ code });
    await assert.rejects(api.post('/api/v1/adaptive-learning/sessions/preview', { durationMinutes: 30 }), error => {
      assert.equal(error.code, code);
      assert.match(api.messageFor(error), copy);
      assert.doesNotMatch(error.message, /object Object/u);
      return true;
    });
  }
});
test('structured API errors without a message never stringify an object into learner copy', async () => {
  const api = apiWithError({ code: 'UNKNOWN_CONFLICT', message: { internal: 'not learner text' } });
  await assert.rejects(api.get('/example'), error => {
    assert.equal(error.message, 'Ошибка 409');
    assert.equal(error.code, 'UNKNOWN_CONFLICT');
    return true;
  });
});
