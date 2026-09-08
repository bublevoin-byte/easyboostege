// These check failure evidence only, not a repair of the unreproduced CI146 transition.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  captureWrittenNavigationFailure, rethrowWrittenNavigationFailure,
} from '../e2e/ege-mock-written-navigation-diagnostics.js';

test('closed page diagnostics cannot replace the original written transition failure', async () => {
  const original = new Error('original missing heading 2');
  let observedDiagnostic;
  await assert.rejects(rethrowWrittenNavigationFailure(
    original, { evaluate() { throw new Error('closed'); } }, 2, [],
    (_prefix, body) => { observedDiagnostic = JSON.parse(body); },
  ), (error) => error === original);
  assert.equal(observedDiagnostic.unavailable, 'diagnostic-read-failed');
});

test('a failing diagnostic writer preserves the exact original written transition error', async () => {
  const original = new Error('original missing heading 2');
  await assert.rejects(rethrowWrittenNavigationFailure(
    original, { evaluate() { return Promise.resolve({ expectedPosition: 2 }); } }, 2, [],
    () => { throw new Error('diagnostic stderr failed'); },
  ), (error) => error === original);
});

test('an unexpected diagnostic helper failure preserves the original written transition error', async () => {
  const original = new Error('original missing heading 2');
  const unreadableErrors = { get length() { throw new Error('diagnostic collection failed'); } };
  await assert.rejects(rethrowWrittenNavigationFailure(
    original, { evaluate() { return Promise.resolve({ expectedPosition: 2 }); } }, 2, unreadableErrors,
    () => { throw new Error('writer must not run'); },
  ), (error) => error === original);
});

test('a nonresponsive page produces bounded written transition evidence', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let settled = false;
  const pending = captureWrittenNavigationFailure({ evaluate() { return new Promise(() => {}); } }, 2);
  void pending.then(() => { settled = true; });
  t.mock.timers.tick(749);
  await new Promise(setImmediate);
  assert.equal(settled, false);
  t.mock.timers.tick(1);
  const result = await pending;
  assert.equal(result.unavailable, 'diagnostic-deadline');
});
