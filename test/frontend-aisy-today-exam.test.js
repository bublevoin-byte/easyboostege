import assert from 'node:assert/strict';
import test from 'node:test';
import { projectToday, projectTodayExam } from '../public/modules/today.js';
import { egeMockLocalContinuation, egeMockWrittenInvalidationKey, egeMockWrittenStorageKey } from '../public/ege-mock-written-continuation.js';
import { EGE_MOCK_PUBLIC_FORM_FINGERPRINT, EGE_MOCK_PUBLIC_FORM_ID, EGE_MOCK_PUBLIC_FORM_REVISION } from '../public/ege-mock-catalog-contract.js';

const overview = {
  goal: { examDate: '2027-06-01', weeklyMinutes: 300 },
  profile: { needsDiagnostic: true }, plan: null,
  access: { capabilities: { adaptivePlan: true, shortDiagnostic: true } },
};
const input = { overview, now: Date.parse('2026-09-13T07:00:00Z'), selectedMinutes: 20 };

test('unfinished exact EGE states take priority over adaptive sessions and diagnostics', () => {
  for (const state of ['written_in_progress', 'oral_ready', 'oral_in_progress']) {
    const view = projectToday({ ...input,
      exam: { source: 'online', currentAttempt: { id: 'active-attempt', state } },
      session: { id: 'adaptive-session', status: 'active', durationMinutes: 30,
        blocks: [{ id: 'first', kind: 'learning', module: 'grammar', plannedMinutes: 30 }] },
    });
    assert.equal(view.recommendation.action.kind, 'open-exam');
    assert.equal(view.duration.visible, false, 'adaptive time choices must not imply changing an exact exam timer');
    assert.deepEqual(view.route.steps, [], 'adaptive session blocks must not be displayed as exam tasks');
    assert.equal(view.recommendation.estimatedMinutes, null, 'do not invent remaining time from an attempt pointer');
  }
});

test('oral-ready uses the future oral start rather than claiming a running oral timer', () => {
  const result = projectTodayExam({ source: 'online', currentAttempt: { id: 'active', state: 'oral_ready' } });
  assert.match(result.title, /Осталась устная часть/u);
  assert.match(result.outcome, /после её отдельного запуска/u);
  assert.doesNotMatch(result.outcome, /продолжает идти|не останавливается/u);
});

test('terminal, waiting and unrecognized exact states never become resumable Today work', () => {
  for (const state of ['assessment_pending', 'completed', 'expired', 'created', 'written_submitted', 'unknown', undefined]) {
    assert.equal(projectTodayExam({ source: 'online', currentAttempt: { id: 'attempt', state } }), null);
  }
});

test('active EGE remains available when adaptive learning is disabled or lacks a plan', () => {
  for (const candidate of [
    { goal: null, plan: null, profile: { needsDiagnostic: false }, access: { capabilities: { adaptivePlan: false, shortDiagnostic: false } } },
    { ...overview, profile: { needsDiagnostic: false } },
  ]) {
    const result = projectToday({ ...input, overview: candidate,
      exam: { source: 'online', currentAttempt: { id: 'attempt', state: 'written_in_progress' } },
    });
    assert.equal(result.status, 'ready');
    assert.equal(result.recommendation.action.kind, 'open-exam');
  }
});

test('authoritative absence of current exam suppresses a stale local continuation', () => {
  const localContinuation = { attemptId: 'stale', phase: 'written_submitted' };
  assert.equal(projectTodayExam({ source: 'online', currentAttempt: null, localContinuation }), null);
  assert.equal(projectTodayExam({ source: 'unknown', localContinuation }), null);
  const offline = projectTodayExam({ source: 'offline', localContinuation });
  assert.equal(offline.action.kind, 'open-exam');
  assert.match(offline.title, /Сохранённый/u);
  assert.match(offline.reason, /статус пока не подтверждён/u);
  assert.doesNotMatch(offline.ctaLabel, /Продолжить|Начать/u);
});

test('local exam priority uses validated owner generation, catalogue and invalidation envelope', () => {
  const owner = { username: 'learner', generation: 4 };
  const form = { identity: `${EGE_MOCK_PUBLIC_FORM_ID}@${EGE_MOCK_PUBLIC_FORM_REVISION}`, fingerprint: EGE_MOCK_PUBLIC_FORM_FINGERPRINT };
  const envelope = {
    version: 1, owner, formIdentity: form.identity, catalogFingerprint: form.fingerprint,
    phase: 'running', attemptId: 'e3000000-0000-4000-8000-000000000003',
    attemptOwnerGeneration: 'account:2026-09-13T00:00:00.000Z', policyId: 'ege-mock-attempt-policy-v1',
    writtenStartedAt: '2026-09-13T06:00:00.000Z', writtenDeadlineAt: '2026-09-13T09:10:00.000Z',
    answers: {}, queue: [],
  };
  const saved = new Map([[egeMockWrittenStorageKey(owner), JSON.stringify(envelope)]]);
  const storage = { getItem: (key) => saved.get(key) || null };
  const localContinuation = egeMockLocalContinuation(storage, owner, form);
  assert.ok(localContinuation);
  const view = projectToday({ ...input, source: 'offline', overview: null,
    exam: { source: 'offline', localContinuation },
  });
  assert.equal(view.recommendation.action.kind, 'open-exam', 'valid saved exam does not require an adaptive overview cache');
  assert.equal(egeMockLocalContinuation(storage, { ...owner, generation: 5 }, form), null);
  assert.equal(egeMockLocalContinuation(storage, owner, { ...form, fingerprint: 'another-form' }), null);
  saved.set(egeMockWrittenInvalidationKey(owner), JSON.stringify({ version: 1, owner, watermark: 1 }));
  assert.equal(egeMockLocalContinuation(storage, owner, form), null);
});

test('locked and unavailable Today states do not disclose an active-exam projection', () => {
  for (const status of ['loading', 'access', 'error']) {
    const result = projectToday({ ...input, status,
      exam: { source: 'online', currentAttempt: { id: 'attempt', state: 'oral_in_progress' } },
    });
    assert.equal(result.status, status);
    assert.equal(result.recommendation, undefined);
  }
});
