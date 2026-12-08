import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import test from 'node:test';

const source = await fs.readFile(new URL('../public/screens/profile.js', import.meta.url), 'utf8');

test('the first Profile render exposes its own capability-gated plan entry through the existing lazy route', () => {
  const entry = { hidden: true, disabled: true, dataset: {}, addEventListener(type, callback) { this[type] = callback; } };
  const authority = { owner: 'alice', ownerGeneration: 1 };
  let current = authority;
  const navigations = [];
  const context = {
    document: { getElementById: id => id === 'profile_adaptive_plan' ? entry : null },
    window: { __sub: { features: { adaptive_learning: true } } },
    currentProfileAuthority: () => current,
    profileAuthorityCurrent: value => value && value === current,
    nav: (...args) => navigations.push(args),
  };
  const functionSource = source.slice(source.indexOf('function syncProfilePlanEntry()'), source.indexOf('function normalizeProfileActionDialog()'));
  vm.runInNewContext(functionSource + '\nthis.syncEntry=syncProfilePlanEntry;', context);
  context.syncEntry();
  assert.equal(entry.hidden, false);
  assert.equal(entry.disabled, false);
  entry.click();
  assert.equal(navigations[0][0], 'aisy-plan');
  assert.equal(navigations[0][2].beforeCommit(), true);
  current = { owner: 'bob', ownerGeneration: 2 };
  assert.equal(navigations[0][2].beforeCommit(), false, 'an account switch during lazy loading must cancel the navigation');
  context.window.__sub.features.adaptive_learning = false;
  context.syncEntry();
  assert.equal(entry.hidden, true);
  assert.equal(entry.disabled, true);
  entry.click();
  assert.equal(navigations.length, 1, 'a stale click cannot bypass a disabled capability');
  assert.match(source, /function renderProfile\(\)[\s\S]*?syncProfilePlanEntry\(\)/u);
});
