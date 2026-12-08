import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { setIllustration } from '../public/aisy-illustrations.js';

const rawSource = await fs.readFile(new URL('../public/voice-tutor.js', import.meta.url), 'utf8');
const executableSource = `${rawSource
  .replace(/^import[\s\S]*?from '[^']+';\r?\n/gmu, '')
  .replace(/^export \{[\s\S]*?\} from '[^']+';\r?\n/gmu, '')
  .replace(/^export /gmu, '')
  .replace(/if \(browser\.document\) ensureSheet\(\);\s*$/u, '')}
globalThis.__voiceTutorHarness={
  advanceTutorSession,
  closeSheet,
  discoverMissingRule,
  finishRevisionRequired,
  finishVoiceTutor,
  renderSession,
  retryVoiceTutor,
  requestClarification,
  submitClarification,
  submitTutorReport,
  submitTutorStep,
  showVoiceTutorError,
  switchToFallback,
  setSession(value){currentSession=value},
  setSessionOwner(value){currentSessionOwner=value},
  setSessionOperation(value){sessionOperation=value},
  setRecovery(value){currentSessionRecovery=value},
  setMedia(stream, connection){mediaStream=stream;realtimeConnection=connection},
};`;

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((accept, decline) => { resolve = accept; reject = decline; });
  return { promise, reject, resolve };
}

class FakeClassList {
  constructor(values = []) { this.values = new Set(values); }
  add(...values) { values.forEach((value) => this.values.add(value)); }
  contains(value) { return this.values.has(value); }
  remove(...values) { values.forEach((value) => this.values.delete(value)); }
  toggle(value, force) {
    const active = force ?? !this.values.has(value);
    if (active) this.values.add(value); else this.values.delete(value);
    return active;
  }
}

function fakeElement(id = '') {
  const attributes = new Map();
  const listeners = new Map();
  return {
    id,
    attributes,
    classList: new FakeClassList(),
    dataset: {},
    disabled: false,
    hidden: false,
    innerHTML: '',
    textContent: '',
    value: '',
    append() {},
    appendChild() {},
    addEventListener(type, listener) { listeners.set(type, listener); },
    focus() {},
    getAttribute(name) { return attributes.get(name) ?? null; },
    removeAttribute(name) { attributes.delete(name); },
    replaceChildren() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    setAttribute(name, value) { attributes.set(name, String(value)); },
  };
}

function harness() {
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) elements.set(id, fakeElement(id));
    return elements.get(id);
  };
  element('voiceTutorSheet').classList.add('open');
  const answer = element('voiceTutorAnswer');
  const input = element('voiceTutorInput');
  const submit = element('voiceTutorSubmit');
  answer.querySelector = (selector) => selector === 'button[type="submit"]' ? submit : null;
  answer.querySelectorAll = () => [input, submit];
  const quick = element('voiceTutorQuick');
  const clarify = element('voiceTutorClarify');
  const explain = element('voiceTutorExplainDifferently');
  quick.querySelectorAll = () => [clarify, explain];
  const status = element('voiceTutorStatus');
  const state = element('voiceTutorState');
  const calls = [];
  const dispatched = [];
  const owner = { username: 'learner-a', generation: 3 };
  const pending = deferred();
  const api = {
    messageFor(error) { return error?.message || 'request failed'; },
    post(path, body) {
      calls.push({ body, path });
      return pending.promise;
    },
  };
  const document = {
    activeElement: null,
    body: fakeElement('body'),
    createElement: (tag) => fakeElement(tag),
    getElementById: element,
    querySelector: (selector) => selector === '.vtQuick' ? quick : null,
    querySelectorAll: () => [],
    dispatchEvent(event) { dispatched.push(event); },
  };
  const context = {
    AbortController,
    CustomEvent: class CustomEvent { constructor(type, options) { this.type = type; this.detail = options.detail; } },
    EasyBoostSync: { currentOwnerBinding: () => ({ ...owner }) },
    Blob,
    browserRealtimeTransport: () => ({}),
    canStartVoiceTutor: () => true,
    clearInterval,
    clearTimeout,
    console,
    crypto: { randomUUID: () => 'test-operation-key' },
    document,
    eventForVoiceTutorState: () => ({ type: 'diagnosis_complete', answer: 'because' }),
    prepareVoiceTutorContextResult: () => null,
    setIllustration,
    setInterval,
    setTimeout,
    URL,
    voiceTutorButton: () => '',
    voiceTutorResultSlot: () => '',
    voiceTutorSlotId: () => '',
  };
  const sandbox = vm.createContext(context);
  vm.runInContext(executableSource, sandbox, { filename: 'voice-tutor.js' });
  sandbox.__voiceTutorHarness.setSession({
    mode: 'local',
    nonce: 'nonce-old',
    session: { id: 'session-old', state: 'diagnose' },
  });
  sandbox.__voiceTutorHarness.setSessionOperation(1);
  // Configure inside the module context after evaluation so the production api() seam is exercised.
  sandbox.__api = api;
  vm.runInContext('configureVoiceTutor({api:globalThis.__api})', sandbox);
  return { answer, api, calls, clarify, context: sandbox, dispatched, element, explain, input, owner, pending, quick, state, status, submit };
}

function setRevisionSession(context, source = 'writing') {
  context.__voiceTutorHarness.setSessionOwner({ username: 'learner-a', generation: 3 });
  context.__voiceTutorHarness.setSession({
    mode: 'local', nonce: 'nonce-old', session: { id: 'session-old', state: 'ended' },
    capsule: { learning_mode: 'revision_required', source: { attempt_type: source, attempt_id: 27 },
      skill: { label: 'Письмо: организация' }, item: { prompt: 'Проверь порядок абзацев.' }, rule: { explanation: 'Свяжи абзацы.' } },
  });
}

test('an updated capsule stops live media and directs a fresh explicit reopen instead of retrying a stale session', async () => {
  const { context, element, pending, calls } = harness();
  const stopped = [];
  context.__voiceTutorHarness.setSession({ mode: 'voice', nonce: 'nonce-old', session: { id: 'session-old', state: 'explain' } });
  context.__voiceTutorHarness.setRecovery({ details: { source: 'writing', attemptId: 27 }, key: 'old-create-key', fingerprint: 'old-fingerprint' });
  context.__voiceTutorHarness.setMedia({ getTracks: () => [{ stop: () => stopped.push('microphone') }] }, {
    close: ({ clean }) => stopped.push(clean ? 'clean-close' : 'unclean-close'),
  });
  context.__voiceTutorHarness.showVoiceTutorError({ code: 'VOICE_TUTOR_REVISION_MISMATCH' }, { allowRetry: true });
  assert.deepEqual(stopped, ['microphone', 'clean-close']);
  assert.equal(element('voiceTutorRetry').hidden, true);
  assert.equal(element('voiceTutorMic').hidden, true);
  assert.equal(element('voiceTutorUseText').hidden, true);
  assert.equal(element('voiceTutorAnswer').hidden, true);
  assert.equal(element('voiceTutorQuick').hidden, true);
  assert.equal(element('voiceTutorMic').getAttribute('aria-pressed'), 'false');
  assert.match(element('voiceTutorState').textContent, /Разбор обновился.*снова открой выбранную ошибку/u);
  await context.__voiceTutorHarness.retryVoiceTutor();
  assert.equal(calls.length, 0, 'stale version recovery must not create another paid session');
  const finished = context.__voiceTutorHarness.finishVoiceTutor();
  await Promise.resolve();
  assert.equal(calls[0].path, '/api/v1/voice-tutor/sessions/session-old/finish', 'existing session can still be explicitly finished');
  pending.resolve({});
  await finished;
});

test('explicit own-revision finish returns only the captured source after finish settles', async () => {
  const { context, dispatched, pending, calls } = harness();
  setRevisionSession(context);
  const finished = context.__voiceTutorHarness.finishRevisionRequired();
  await Promise.resolve();
  assert.equal(dispatched.length, 0);
  assert.equal(calls[0].path, '/api/v1/voice-tutor/sessions/session-old/finish');
  pending.resolve({});
  await finished;
  assert.equal(dispatched.length, 1);
  assert.equal(dispatched[0].type, 'asya:revision-required');
  assert.deepEqual(JSON.parse(JSON.stringify(dispatched[0].detail)), {
    source: 'writing', attemptId: 27, owner: { username: 'learner-a', generation: 3 },
  });
});

test('a generic close does not dispatch a revision request', async () => {
  const { context, dispatched, pending } = harness();
  setRevisionSession(context);
  const finished = context.__voiceTutorHarness.finishVoiceTutor();
  pending.resolve({});
  await finished;
  assert.equal(dispatched.length, 0);
});

test('an owner-generation change or another open session prevents a late revision focus request', async () => {
  for (const change of ['owner', 'generation', 'session']) {
    const { context, dispatched, owner, pending } = harness();
    setRevisionSession(context);
    const finished = context.__voiceTutorHarness.finishRevisionRequired();
    if (change === 'owner') owner.username = 'learner-b';
    if (change === 'generation') owner.generation += 1;
    if (change === 'session') context.__voiceTutorHarness.setSessionOperation(3);
    pending.resolve({});
    await finished;
    assert.equal(dispatched.length, 0, change);
  }
});

test('revision completion tells the learner to edit and reassess without a false mastery claim', () => {
  const { context, element, submit } = harness();
  setRevisionSession(context);
  context.__voiceTutorHarness.renderSession({ session: { id: 'session-old', state: 'explain' } });
  assert.equal(submit.textContent, 'Перейти к доработке');
  context.__voiceTutorHarness.renderSession({ session: { id: 'session-old', state: 'ended' }, text_turn: { message: 'A provider claim must not substitute terminal guidance.' } });
  assert.equal(element('voiceTutorFinish').textContent, 'Вернуться к своей работе');
  assert.equal(element('voiceTutorAnswer').hidden, true);
  assert.match(element('voiceTutorState').textContent, /самостоятельно исправь.*новую проверку.*не меняет выставленный балл/u);
});

test('Speaking explanation closes without promising an unavailable same-recording revision', async () => {
  const { context, element, submit, pending, calls, dispatched } = harness();
  setRevisionSession(context, 'speaking');
  context.__voiceTutorHarness.renderSession({ session: { id: 'session-old', state: 'explain' } });
  assert.equal(submit.textContent, 'Завершить разбор');
  context.__voiceTutorHarness.renderSession({ session: { id: 'session-old', state: 'ended' } });
  assert.equal(element('voiceTutorFinish').textContent, 'Закрыть разбор');
  assert.match(element('voiceTutorState').textContent, /следующей записи.*не меняет выставленный балл/u);
  const finished = context.__voiceTutorHarness.finishRevisionRequired();
  await Promise.resolve();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, '/api/v1/voice-tutor/sessions/session-old/finish');
  pending.resolve({});
  await finished;
  assert.equal(dispatched.length, 0, 'closing a Speaking report neither opens nor allocates a new recording');
});

test('Voice Tutor serializes a double submit for the same session nonce and exposes one busy interaction', async () => {
  const { answer, calls, clarify, context, explain, input, pending, quick, submit } = harness();
  input.value = 'because';
  const event = { preventDefault() {} };
  const first = context.__voiceTutorHarness.submitTutorStep(event);
  const second = context.__voiceTutorHarness.submitTutorStep(event);
  await Promise.resolve();

  assert.equal(calls.length, 1, 'double Enter must create only one same-nonce advance request');
  assert.equal(input.disabled, true);
  assert.equal(submit.disabled, true);
  assert.equal(clarify.disabled, true);
  assert.equal(explain.disabled, true);
  assert.equal(answer.getAttribute('aria-busy'), 'true');
  assert.equal(quick.getAttribute('aria-busy'), 'true');

  pending.reject(Object.assign(new Error('offline'), { code: 'NETWORK_ERROR' }));
  await Promise.allSettled([first, second]);
  assert.equal(input.disabled, false);
  assert.equal(submit.disabled, false);
  assert.equal(clarify.disabled, false);
  assert.equal(explain.disabled, false);
  assert.equal(answer.getAttribute('aria-busy'), 'false');
  assert.equal(quick.getAttribute('aria-busy'), 'false');
});

test('a rejected old interaction cannot render an error or clear input after close and reopen', async () => {
  const { context, input, pending, state, status } = harness();
  input.value = 'old question';
  const old = context.__voiceTutorHarness.submitClarification();
  await Promise.resolve();

  await context.__voiceTutorHarness.closeSheet();
  context.document.getElementById('voiceTutorSheet').classList.add('open');
  context.__voiceTutorHarness.setSession({
    mode: 'local',
    nonce: 'nonce-new',
    session: { id: 'session-new', state: 'diagnose' },
  });
  input.value = 'new-session answer';
  status.dataset.state = 'voice';
  state.textContent = 'Новая сессия готова';
  pending.reject(Object.assign(new Error('late offline'), { code: 'NETWORK_ERROR' }));
  await Promise.allSettled([old]);

  assert.equal(status.dataset.state, 'voice');
  assert.equal(state.textContent, 'Новая сессия готова');
  assert.equal(input.value, 'new-session answer');
});

test('a successful old clarification cannot clear the reopened session input', async () => {
  const { context, input, pending } = harness();
  input.value = 'old question';
  const old = context.__voiceTutorHarness.submitClarification();
  await Promise.resolve();

  await context.__voiceTutorHarness.closeSheet();
  context.document.getElementById('voiceTutorSheet').classList.add('open');
  context.__voiceTutorHarness.setSession({
    mode: 'local',
    nonce: 'nonce-new',
    session: { id: 'session-new', state: 'diagnose' },
  });
  input.value = 'new-session answer';
  pending.resolve({ nonce: 'nonce-after-old-success' });
  await old;

  assert.equal(input.value, 'new-session answer');
});

test('Voice Tutor report is single-flight and a late rejection cannot alter a reopened session', async () => {
  const { calls, context, pending, state, status } = harness();
  const reason = context.document.getElementById('voiceTutorReportReason');
  const report = context.document.getElementById('voiceTutorReport');
  reason.value = 'technical_issue';

  const first = context.__voiceTutorHarness.submitTutorReport();
  const duplicate = context.__voiceTutorHarness.submitTutorReport();
  await Promise.resolve();

  assert.equal(calls.length, 1, 'double click must create only one report for the current session');
  assert.equal(calls[0].body.session_id, 'session-old');
  assert.equal(reason.disabled, true);
  assert.equal(report.disabled, true);

  await context.__voiceTutorHarness.closeSheet();
  context.document.getElementById('voiceTutorSheet').classList.add('open');
  context.__voiceTutorHarness.setSession({
    mode: 'local',
    nonce: 'nonce-new',
    session: { id: 'session-new', state: 'diagnose' },
  });
  status.dataset.state = 'voice';
  state.textContent = 'Новая сессия готова';
  pending.reject(Object.assign(new Error('late report failure'), { code: 'NETWORK_ERROR' }));
  await Promise.allSettled([first, duplicate]);

  assert.equal(status.dataset.state, 'voice');
  assert.equal(state.textContent, 'Новая сессия готова');
  assert.equal(reason.disabled, false);
  assert.equal(report.disabled, false);
});

function nextTutorResult() {
  return {
    mode: 'text',
    nonce: 'nonce-next',
    session: { id: 'session-old', state: 'explain', expires_at: '2099-01-01T00:00:00.000Z' },
    capsule: {
      skill: { label: 'Grammar' },
      item: { prompt: 'Choose the form', context: null },
      rule: { explanation: 'Новая инструкция шага' },
      checks: {},
    },
    voice_tutor: { daily_remaining_seconds: 240, monthly_remaining_seconds: 1_200 },
  };
}

for (const outcome of ['success', 'error']) {
  test(`late same-session report ${outcome} cannot replace the next pedagogical step`, async () => {
    const { api, context, state, status } = harness();
    const reportPending = deferred();
    context.document.getElementById('voiceTutorReportReason').value = 'technical_issue';
    api.post = (path, body) => {
      if (path === '/api/v1/voice-tutor/reports') return reportPending.promise;
      if (path.endsWith('/events')) return Promise.resolve(nextTutorResult());
      throw new Error(`unexpected path: ${path} ${JSON.stringify(body)}`);
    };

    const reportRequest = context.__voiceTutorHarness.submitTutorReport();
    await context.__voiceTutorHarness.advanceTutorSession({ type: 'diagnosis_complete', answer: 'because' });
    const nextState = state.textContent;
    const nextVisualState = status.dataset.state;
    assert.equal(nextState, 'Новая инструкция шага');

    if (outcome === 'success') reportPending.resolve({ ok: true });
    else reportPending.reject(Object.assign(new Error('report offline'), { code: 'NETWORK_ERROR' }));
    await Promise.allSettled([reportRequest]);

    assert.equal(state.textContent, nextState);
    assert.equal(status.dataset.state, nextVisualState);
    const reportStatus = context.document.getElementById('voiceTutorReportStatus');
    assert.equal(reportStatus.dataset.state, outcome);
  });
}

test('a late fallback rejection cannot replace a newer nonce from the same session', async () => {
  const { api, context, state, status } = harness();
  const fallbackPending = deferred();
  context.__voiceTutorHarness.setSession({
    mode: 'voice',
    nonce: 'nonce-old',
    session: { id: 'session-old', state: 'diagnose' },
  });
  api.post = (path, body) => {
    if (path.endsWith('/fallback')) return fallbackPending.promise;
    if (path.endsWith('/events')) return Promise.resolve({ ...nextTutorResult(), mode: 'voice' });
    throw new Error(`unexpected path: ${path} ${JSON.stringify(body)}`);
  };

  const fallback = context.__voiceTutorHarness.switchToFallback('microphone_unavailable');
  await Promise.resolve();
  await context.__voiceTutorHarness.advanceTutorSession({ type: 'diagnosis_complete', answer: 'because' });
  const nextState = state.textContent;
  const nextVisualState = status.dataset.state;
  assert.equal(nextState, 'Новая инструкция шага');

  fallbackPending.reject(Object.assign(new Error('late fallback failure'), { code: 'NETWORK_ERROR' }));
  await Promise.allSettled([fallback]);

  assert.equal(state.textContent, nextState);
  assert.equal(status.dataset.state, nextVisualState);
});

for (const outcome of ['success', 'error']) {
  test(`stale rule-discovery ${outcome} cannot overwrite a newer nonce and blocks same-nonce advance`, async () => {
    const { api, calls, context, state, status } = harness();
    const discoveryPending = deferred();
    api.post = (path, body) => {
      calls.push({ body, path });
      if (path === '/api/v1/voice-tutor/rule-discoveries') return discoveryPending.promise;
      throw new Error(`unexpected competing request: ${path}`);
    };
    const discoveryResult = {
      mode: 'local', nonce: 'nonce-old', discovery_required: true,
      session: { id: 'session-old', state: 'diagnose' },
    };

    const discovery = context.__voiceTutorHarness.discoverMissingRule(discoveryResult, 1);
    const competingAdvance = await context.__voiceTutorHarness.advanceTutorSession({
      type: 'diagnosis_complete', answer: 'because',
    });
    assert.equal(competingAdvance, null, 'discovery owns the nonce until its result is resolved');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].path, '/api/v1/voice-tutor/rule-discoveries');

    context.__voiceTutorHarness.setSession({
      mode: 'local', nonce: 'nonce-next',
      session: { id: 'session-old', state: 'explain' },
    });
    state.textContent = 'Новая инструкция шага';
    status.dataset.state = 'text-fallback';
    if (outcome === 'success') discoveryPending.resolve({ provisional: true });
    else discoveryPending.reject(Object.assign(new Error('late discovery failure'), { code: 'NETWORK_ERROR' }));
    await Promise.allSettled([discovery]);

    assert.equal(state.textContent, 'Новая инструкция шага');
    assert.equal(status.dataset.state, 'text-fallback');
  });
}
