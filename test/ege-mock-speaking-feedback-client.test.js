import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { EGE_MOCK_ORAL_TASKS } from '../shared/ege-mock-oral-contract.js';

const source = await fs.readFile(new URL('../public/screens/ege-mock.js', import.meta.url), 'utf8');
const apiSource = await fs.readFile(new URL('../public/api.js', import.meta.url), 'utf8');

function screenHarness(failureAt = '', { changeOwnerAfterFirstUpload = false } = {}) {
  const calls = [];
  const owner = Object.freeze({ username: 'learner-a', generation: 1 });
  let current = true;
  const recordings = Object.fromEntries(EGE_MOCK_ORAL_TASKS.flatMap(({ taskType, responseCount }) => (
    Array.from({ length: responseCount }, (_, index) => ({
      taskType, responseNumber: index + 1, recordingId: `recording-${taskType}-${index + 1}`,
      status: 'completed', durationSeconds: 10,
    })).map((recording) => [recording.recordingId, recording])
  )));
  const snapshot = { attemptId: 'attempt-1', recordings };
  const blobs = new Map(Object.values(recordings).map(({ recordingId }) => [recordingId, new Blob(['test'])]));
  const browser = {
    location: { origin: 'https://aisy.test', protocol: 'https:' },
    fetch: async (url, options) => {
      const kind = url.includes('pronunciation-assessment') ? 'upload'
        : url.includes('evaluate-speaking') ? 'grade' : options.method === 'POST' ? 'settlement' : 'session';
      calls.push({ kind, url, headers: options.headers, body: options.body });
      if (changeOwnerAfterFirstUpload && kind === 'upload') current = false;
      const payload = failureAt === kind ? { error: { code: 'SPEAKING_CLIENT_UPDATE_REQUIRED', message: 'outdated client' } }
        : kind === 'upload' ? { billing: { assessmentId: 'assessment' }, assessment: { status: 'success' } }
          : { attemptId: calls.length };
      return new Response(JSON.stringify(payload), {
        status: failureAt === kind ? 428 : 200,
        headers: { 'X-EasyBoost-Response-Owner': owner.username },
      });
    },
  };
  vm.runInNewContext(apiSource, { window: browser });
  const start = source.indexOf('async function assessOralRecordings(');
  const end = source.indexOf('\nasync function ensureOralRunner()', start);
  assert.ok(start >= 0 && end > start);
  // Execute the actual screen function with only its I/O dependencies replaced.
  const headersStart = source.indexOf('function ownerHeaders(');
  const headersEnd = source.indexOf('\nfunction timedOwnedResponse(', headersStart);
  assert.ok(headersStart >= 0 && headersEnd > headersStart);
  const factory = new Function('dependencies', `
    const { EGE_MOCK_ORAL_TASKS, api, snapshot, blobs, owner, isCurrent } = dependencies;
    const { get: apiGet, post: apiPost, postBinary: apiPostBinary, responseOwner: apiResponseOwner } = api;
    let oralAssessing = false;
    let oralProviderRepeatAckRequired = false;
    let visibleError = '';
    const render = () => {};
    const isAndroidRuntime = true;
    const operation = { owner, form: {} };
    const currentRunnerOperation = () => isCurrent() ? operation : null;
    const runnerOperationCurrent = candidate => isCurrent() && candidate === operation;
    const loadFinalResult = async () => true;
    ${source.slice(headersStart, headersEnd)}
    const oralRecordingBinding = recording => recording;
    const oralRunner = { snapshot: () => snapshot, dispatch: async () => {} };
    const oralMedia = { get: async ({ recordingId }) => blobs.get(recordingId) };
    ${source.slice(start, end)}
    return { run: assessOralRecordings, busy: () => oralAssessing };
  `);
  return { ...factory({ EGE_MOCK_ORAL_TASKS, api: browser.EasyBoostApi, snapshot, blobs,
    owner, isCurrent: () => current }), calls, blobs, owner };
}

test('all real mock upload, grade and settlement requests explicitly support transcript feedback', async () => {
  const harness = screenHarness();
  await harness.run();
  assert.equal(harness.calls.filter(({ kind }) => kind === 'upload').length, 11);
  assert.equal(harness.calls.filter(({ kind }) => kind === 'grade').length, 4);
  assert.equal(harness.calls.filter(({ kind }) => kind === 'settlement').length, 1);
  for (const call of harness.calls) {
    assert.equal(call.headers?.['X-EasyBoost-Speaking-Feedback'], 'text-estimate-v1', call.url);
    assert.equal(call.headers?.['X-EasyBoost-Expected-Owner'], harness.owner.username, call.url);
  }
});

test('mock client-update rejection stops paid workflow and preserves all local recordings', async () => {
  for (const failureAt of ['upload', 'grade', 'settlement']) {
    const harness = screenHarness(failureAt);
    await assert.rejects(harness.run(), { code: 'SPEAKING_CLIENT_UPDATE_REQUIRED' });
    assert.equal(harness.calls.at(-1).kind, failureAt);
    assert.equal(harness.blobs.size, 11);
    assert.equal(harness.busy(), false);
  }
  const start = source.indexOf('function oralAssessmentErrorMessage(');
  const end = source.indexOf('\nasync function assessOralRecordings(', start);
  assert.ok(start >= 0 && end > start);
  const message = new Function('apiMessage', `${source.slice(start, end)}; return oralAssessmentErrorMessage;`)(
    () => 'other error',
  );
  assert.match(message({ code: 'SPEAKING_CLIENT_UPDATE_REQUIRED' }), /Обновите приложение/u);
  assert.match(message({ code: 'SPEAKING_CLIENT_UPDATE_REQUIRED' }), /записи.*сохранены/iu);
  assert.equal(message({ code: 'OTHER' }), 'other error');
  const oralActionsStart = source.indexOf("if (button.dataset.egeAction.startsWith('oral-'))");
  const oralActionsEnd = source.indexOf('\n  const operation = currentRunnerOperation();', oralActionsStart);
  assert.ok(oralActionsStart >= 0 && oralActionsEnd > oralActionsStart);
  const oralActions = source.slice(oralActionsStart, oralActionsEnd);
  assert.match(oralActions, /visibleError = oralAssessmentErrorMessage\(error\)/u);
});

test('changing the owner after a native upload stops all later speaking requests', async () => {
  const harness = screenHarness('', { changeOwnerAfterFirstUpload: true });
  await harness.run();
  assert.deepEqual(harness.calls.map(({ kind }) => kind), ['session', 'upload']);
  assert.equal(harness.blobs.size, 11);
});
