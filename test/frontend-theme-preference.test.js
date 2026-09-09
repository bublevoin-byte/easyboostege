import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { installTheme } from '../public/theme.js';

const prepaint = await fs.readFile(new URL('../public/theme-prepaint.js', import.meta.url), 'utf8');

function environment(stored, unavailable = false) {
  const root = { dataset: {}, removeAttribute() { delete this.dataset.theme; } };
  const meta = { content: '' };
  const handlers = {};
  const media = { matches: true, addEventListener(type, handler) { handlers.media = handler; } };
  const storage = {
    getItem() { if (unavailable) throw new Error('Storage unavailable'); return stored; },
    setItem() {},
  };
  const document = { documentElement: root, querySelector() { return meta; } };
  const window = { localStorage: storage, matchMedia() { return media; } };
  const eventTarget = { addEventListener(type, handler) { handlers[type] = handler; } };
  return { root, meta, handlers, media, storage, document, window, eventTarget };
}

for (const [label, stored, unavailable, preference, color] of [
  ['fresh dark-OS visitor', null, false, 'light', '#fff9f3'],
  ['invalid saved preference', 'unexpected', false, 'light', '#fff9f3'],
  ['unavailable storage', null, true, 'light', '#fff9f3'],
  ['explicit system choice', 'system', false, 'system', '#171219'],
  ['explicit dark choice', 'dark', false, 'dark', '#171219'],
  ['explicit light choice', 'light', false, 'light', '#fff9f3'],
]) {
  test(`Paper A theme agrees before and after bootstrap: ${label}`, () => {
    const env = environment(stored, unavailable);
    vm.runInNewContext(prepaint, { window: env.window, document: env.document });
    assert.equal(env.root.dataset.themePreference, preference, 'prepaint preference');
    assert.equal(env.meta.content, color, 'prepaint browser chrome');
    const controller = installTheme({ ...env, matchMedia: env.window.matchMedia });
    assert.equal(controller.preference, preference);
    assert.equal(env.root.dataset.theme, preference === 'system' ? undefined : preference);
    assert.equal(env.meta.content, color);
  });
}

test('explicit system follows OS changes; clearing preference returns to light', () => {
  const env = environment('system');
  const controller = installTheme({ ...env, matchMedia: env.window.matchMedia });
  env.media.matches = false;
  env.handlers.media();
  assert.equal(controller.effective, 'light');
  env.handlers.storage({ key: 'aisy.theme.preference.v1', newValue: 'dark' });
  assert.equal(controller.effective, 'dark');
  env.handlers.storage({ key: 'aisy.theme.preference.v1', newValue: null });
  assert.equal(controller.preference, 'light');
  env.media.matches = true;
  env.handlers.media();
  assert.equal(controller.effective, 'light');
});
