import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

async function diagnosticScreen({ status = 'in_progress', due = false, deepAccess = true } = {}) {
  const elements = {};
  const element = () => ({ hidden: false, disabled: false, dataset: {}, textContent: '',
    querySelector: () => null, querySelectorAll: () => [], setAttribute() {}, appendChild() {},
    replaceChildren() {}, scrollIntoView() {}, focus() { this.focused = true; },
    addEventListener(type, handler) { this[type] = handler; },
  });
  for (const id of ['adaptive_plan', 'adaptive_goal_form', 'adaptive_goal_notice', 'adaptive_goal_errors',
    'adaptive_diagnostic', 'adaptive_diagnostic_title', 'adaptive_diagnostic_start', 'adaptive_deep_diagnostic_start',
    'adaptive_diagnostic_form', 'adaptive_diagnostic_question', 'adaptive_diagnostic_prompt', 'adaptive_diagnostic_choices',
    'adaptive_diagnostic_audio', 'adaptive_diagnostic_complete', 'adaptive_diagnostic_notice',
    'adaptive_diagnostic_progress', 'adaptive_diagnostic_progress_label', 'adaptive_diagnostic_timing']) elements[id] = element();
  const starts = [];
  const current = { owner: 'learner', diagnostic: { id: 'existing-deep', depth: 'deep', status,
    estimatedMinutes: 40, deadlineMinutes: 60, answeredItems: 1, maxItems: 28, canComplete: false },
    item: status === 'in_progress' ? { id: 'question', prompt: 'Choose', choices: [{ id: 'a', label: 'A' }] } : null };
  const payload = { owner: 'learner', goal: null, profile: { needsDiagnostic: due, evidenceCount: 12 },
    access: { tier: deepAccess ? 'premium' : 'base', capabilities: { shortDiagnostic: true, deepDiagnostic: deepAccess } },
    retention: { rediagnostic: { due: false } } };
  const context = vm.createContext({ window: { addEventListener() {}, __sub: { features: { adaptive_learning: true } },
    EasyBoostSync: { ownerBoundGeneration: () => 3 } },
    document: { getElementById: (id) => elements[id] || null, querySelector: () => null, querySelectorAll: () => [],
      createElement: element, createTextNode: (value) => ({ textContent: value }) },
    localStorage: { getItem: () => null }, currentUser: 'learner', S: null,
    requestAnimationFrame: (callback) => callback(), registerRouteHook() {}, registerAuthorityReset() {}, registerStartHook() {},
    apiGet: async (url) => url.endsWith('/overview') ? payload : current,
    apiPostIdempotent: async (url, body) => { starts.push(body); return current; },
    apiResponseOwner: (value) => value.owner, apiIsAuthorityFailure: () => false,
    apiCanUseOfflineFallback: () => false, apiMessage: (error) => error.message,
    console,
  });
  for (const name of ['profile', 'progress']) {
    vm.runInContext(await fs.readFile(new URL(`../public/modules/${name}.js`, import.meta.url), 'utf8'), context);
  }
  context.profileModule = context.window.EasyBoostProfile;
  context.progressModule = context.window.EasyBoostProgress;
  const cache = await fs.readFile(new URL('../public/adaptive-overview-cache.js', import.meta.url), 'utf8');
  vm.runInContext(cache.replace(/^import[\s\S]*?from '[^']+';\r?\n/gmu, '').replace(/^export /gmu, ''), context);
  const source = await fs.readFile(new URL('../public/screens/progress.js', import.meta.url), 'utf8');
  vm.runInContext(source.replace(/^import .*;\r?\n/gmu, '').replace(/^export \{.*\};\r?$/gmu, ''), context);
  context.renderProgress();
  await context.openAdaptiveDiagnostic({ owner: 'learner', ownerGeneration: 3 });
  return { elements, starts };
}

test('Today resumes an authoritative existing deep diagnostic even when no initial or retention diagnostic is due', async () => {
  const { elements, starts } = await diagnosticScreen();
  assert.equal(elements.adaptive_diagnostic_form.hidden, false);
  assert.equal(elements.adaptive_diagnostic.dataset.diagnosticId, 'existing-deep');
  assert.equal(elements.adaptive_diagnostic_title.textContent, 'Глубокая диагностика');
  assert.equal(starts.length, 0, 'resume does not create another diagnostic');
});

test('Today restarts an expired deep diagnostic at its authoritative depth', async () => {
  const { starts } = await diagnosticScreen({ status: 'expired', due: true });
  assert.equal(starts.length, 1);
  assert.equal(starts[0].depth, 'deep');
});

test('Today never substitutes a short restart when access to the expired deep diagnostic is unavailable', async () => {
  const { starts } = await diagnosticScreen({ status: 'expired', due: true, deepAccess: false });
  assert.equal(starts.length, 0);
});
