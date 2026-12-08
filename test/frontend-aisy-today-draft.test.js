import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import { launchTodayWritingDraft, projectToday } from '../public/modules/today.js';
import { writingDraftRows } from '../public/writing-history-view.js';

const banks = { 37: [{ id: 'builtin:writing_37:emily-new-flat' }], 38: [] };
const state = { drafts: { d37_0: 'Dear Emily,\n\nMy saved answer.' } };
const draft = writingDraftRows(state, banks)[0];

test('Today respects Next letter and does not resurrect an older checked draft', async () => {
  const source = await fs.readFile(new URL('../public/screens/today.js', import.meta.url), 'utf8');
  const selector = source.slice(source.indexOf('function currentWritingDraft(){'), source.indexOf('function renderState('));
  const learner = { ...state, writingTaskType: 37, wIdx37: 0 };
  const context = vm.createContext({ S: learner, W37: banks[37], W38: [], writingDraftRows });
  vm.runInContext(selector, context);
  assert.equal(context.currentWritingDraft().taskId, draft.taskId);
  learner.wIdx37 = 1; // The learner explicitly moved to a new, still blank letter.
  assert.equal(context.currentWritingDraft(), null);
  assert.equal(learner.drafts.d37_0, state.drafts.d37_0);
  assert.equal(writingDraftRows(learner, banks).length, 1); // The saved answer stays in My works.
});

function readyInput(overrides = {}) {
  return {
    status: 'ready', source: 'online', now: Date.UTC(2026, 8, 13),
    selectedMinutes: 20, overview: { access: { capabilities: { adaptivePlan: false, shortDiagnostic: false } } },
    writingDraft: draft,
    ...overrides,
  };
}

test('Today offers the exact saved Writing37 answer when adaptive learning is disabled', () => {
  const view = projectToday(readyInput());
  assert.equal(view.recommendation.action.kind, 'continue-writing-draft');
  assert.equal(view.recommendation.action.taskId, 'builtin:writing_37:emily-new-flat');
  assert.equal(view.recommendation.action.taskType, 37);
  assert.equal(view.recommendation.title, 'Сохранённое письмо');
  assert.doesNotMatch(JSON.stringify(view.recommendation), /незаверш|непровер|балл|ошибк/iu);
  assert.equal(view.duration.visible, false);
  assert.equal(view.recommendation.estimatedMinutes, null);
  assert.equal(view.recommendation.action.adaptiveMinutes, null);
  assert.deepEqual(view.route.steps, []);
  assert.match(view.route.guidance, /том же задании/u);
});

test('saved Writing is available without an adaptive plan and offline without scoring claims', () => {
  for (const source of ['online', 'offline']) {
    const view = projectToday(readyInput({ source,
      overview: { goal: null, plan: null, profile: { needsDiagnostic: false } },
      localProgress: { writingPractice: { lastOutcome: 'reviewed' }, essays: 99 },
    }));
    assert.equal(view.status, 'ready');
    assert.equal(view.recommendation.action.kind, 'continue-writing-draft');
    assert.equal(view.recommendation.title, 'Сохранённое письмо');
    assert.doesNotMatch(JSON.stringify(view.recommendation), /непровер|незаверш|балл|99/u);
  }
});

test('empty, whitespace and unresolvable drafts never become Today continuation', () => {
  for (const drafts of [{}, { d37_0: '  \n' }, { d37_19: 'Unknown task' }, { d37_0: 12 }, { d37_01: 'Wrong key' }]) {
    const writingDraft = writingDraftRows({ drafts }, banks)[0];
    const view = projectToday(readyInput({ writingDraft }));
    assert.equal(view.recommendation.action.kind, 'quick-practice');
  }
  assert.equal(projectToday(readyInput({ writingDraft: { ...draft, key: 'd38_0' } })).recommendation.action.kind, 'quick-practice');
});

test('exact exams, assigned sessions and required or active diagnostics keep priority over saved Writing', () => {
  const exam = { source: 'online', currentAttempt: { id: 'exam', state: 'written_in_progress' } };
  const session = { id: 'session', status: 'active', durationMinutes: 30 };
  assert.equal(projectToday(readyInput({ exam, session })).recommendation.action.kind, 'open-exam');
  for (const status of ['created', 'in_progress', 'planned', 'active', 'paused']) {
    assert.equal(projectToday(readyInput({ session: { ...session, status } })).recommendation.action.kind, 'continue-adaptive-session');
  }
  const overview = { goal: { examDate: '2027-06-01' }, plan: {},
    profile: { needsDiagnostic: true }, access: { capabilities: { adaptivePlan: true, shortDiagnostic: true } } };
  assert.equal(projectToday(readyInput({ overview })).recommendation.action.kind, 'open-diagnostic');
  assert.equal(projectToday(readyInput({ overview, diagnosticDeferred: true })).recommendation.action.kind, 'continue-writing-draft');
  assert.equal(projectToday(readyInput({ overview: { ...overview, profile: { needsDiagnostic: false } },
    diagnostic: { diagnostic: { id: 'started', status: 'active' } },
  })).recommendation.action.kind, 'open-diagnostic');
});

test('nonready Today states do not expose saved text metadata', () => {
  for (const status of ['loading', 'access', 'error']) {
    const view = projectToday(readyInput({ status }));
    assert.equal(view.recommendation, undefined);
    assert.doesNotMatch(JSON.stringify(view), /emily-new-flat|d37_0/u);
  }
});

function navigationHarness() {
  let resolveTarget;
  const pending = new Promise((resolve) => { resolveTarget = resolve; });
  const context = { current: true, ownerCurrent: true, drafts: [draft], active: null, navigation: null, launches: [] };
  const target = { active: () => context.active, launchWritingTask: (...args) => context.launches.push(args) };
  return {
    context, release: () => resolveTarget(target),
    launch: () => launchTodayWritingDraft(projectToday(readyInput()).recommendation.action, {
      isCurrent: () => context.current, isOwnerCurrent: () => context.ownerCurrent,
      readDrafts: () => context.drafts, loadTarget: () => pending,
      navigate: (route, after, options) => { context.navigation = { route, after, options }; },
    }),
  };
}

test('saved Writing navigation opens the exact task after the Today view is disposed', async () => {
  const { context, release, launch } = navigationHarness();
  const started = launch(); release(); assert.equal(await started, true);
  assert.equal(context.navigation.route, 'scr8');
  assert.equal(context.navigation.options.beforeCommit(), true);
  context.current = false; // The router enters Writing and Today resets its view token.
  context.navigation.after(() => context.navigation.options.beforeCommit());
  assert.deepEqual(context.launches, [[37, 'builtin:writing_37:emily-new-flat']]);
});

test('owner, view, draft and assigned-work changes during lazy loading cancel saved Writing launch', async () => {
  for (const change of [
    (context) => { context.ownerCurrent = false; },
    (context) => { context.current = false; },
    (context) => { context.drafts = []; },
    (context) => { context.drafts = [{ ...draft, taskId: 'another-task' }]; },
    (context) => { context.active = { module: 'grammar', activityId: 'assigned' }; },
    (context) => { context.active = { module: 'writing', activityId: 'writing_37', contentRef: 'another-task' }; },
  ]) {
    const { context, release, launch } = navigationHarness();
    const started = launch(); change(context); release();
    assert.equal(await started, false);
    assert.equal(context.navigation, null);
    assert.deepEqual(context.launches, []);
  }
});

test('router revision and fresh owner/task guards protect the final Writing commit', async () => {
  for (const change of [
    (context) => { context.ownerCurrent = false; },
    (context) => { context.drafts = []; },
    (context) => { context.active = { module: 'speaking', activityId: 'assigned' }; },
  ]) {
    const { context, release, launch } = navigationHarness();
    const started = launch(); release(); await started; change(context);
    assert.equal(context.navigation.options.beforeCommit(), false);
    context.navigation.after(() => true);
    assert.deepEqual(context.launches, []);
  }
  const { context, release, launch } = navigationHarness();
  const started = launch(); release(); await started;
  context.navigation.after(() => false); // A newer navigation already won.
  assert.deepEqual(context.launches, []);
});

test('the exact assigned Writing task can continue without replacing its assignment', async () => {
  const { context, release, launch } = navigationHarness();
  context.active = { module: 'writing', activityId: 'writing_37', contentRef: draft.taskId };
  const started = launch(); release(); assert.equal(await started, true);
  context.navigation.after(() => true);
  assert.deepEqual(context.launches, [[37, draft.taskId]]);
});
