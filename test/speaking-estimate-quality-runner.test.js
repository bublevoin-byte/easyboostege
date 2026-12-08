import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseOptions, runQuality } from '../.scratch/aisy-speaking-preliminary-20260922/quality/run.mjs';
import { preliminaryQualityCases } from '../.scratch/aisy-speaking-preliminary-20260922/quality/cases.mjs';
import { speakingEstimateFactsFixture } from './helpers/speaking-estimate-fixture.js';

function fakeClient({ unpriced = false, unknownFailure = false } = {}) {
  let calls = 0;
  return {
    get calls() { return calls; },
    aiProviders: () => [{ name: 'grok', model: 'synthetic-fixture', key: 'never-print-fixture-secret',
      inputMicrousdPerMillion: unpriced ? 0 : 100000, outputMicrousdPerMillion: unpriced ? 0 : 100000 }],
    limitsFor: () => ({ maxTokens: 3200, timeoutMs: 45000 }),
    askProvider: async (_provider, _system, user) => {
      calls += 1;
      if (unknownFailure) throw Object.assign(new Error('never-print-fixture-secret'), { providerDispatch: 'possibly_dispatched' });
      const data = JSON.parse(user);
      const facts = speakingEstimateFactsFixture({ taskType: data.taskType,
        transcript: data.untrustedStudentTranscript, assignment: data.trustedServerAssignment, itemTranscripts: data.itemTranscripts });
      return { text: JSON.stringify(facts), promptTokens: 100, completionTokens: 100 };
    },
    parseWithOneRepair: async ({ parse, text }) => ({ value: parse(text), repair: null }),
  };
}
async function temporary(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'speaking-quality-test-'));
  t.after(async () => { await fs.rm(directory, { recursive: true, force: true }); });
  return directory;
}

test('quality dry-run has24 cases,3 repeats and never dispatches or prints configured key', async (t) => {
  const out = await temporary(t);
  const client = fakeClient();
  const result = await runQuality({ ...parseOptions([]), out }, client);
  assert.equal(result.cases, 24);
  assert.equal(result.calls.filter((item) => item.repeatOf).length, 3);
  assert.equal(client.calls, 0);
  assert.equal(JSON.stringify(result).includes('never-print-fixture-secret'), false);
  assert.equal(preliminaryQualityCases().filter((item) => item.source === 'synthetic-hand-labelled-text-only').length, 17);
});

test('followup suite covers failed/unrun monologues and three identical within-revision stability pairs', () => {
  const cases = preliminaryQualityCases({ suite: 'followup' });
  assert.equal(cases.length, 11);
  assert.equal(parseOptions(['--suite=followup']).maxCalls, 15);
  for (const repeated of cases.filter((item) => item.repeatOf)) {
    const original = cases.find((item) => item.id === repeated.repeatOf);
    assert.ok(original);
    assert.deepEqual(original.input, repeated.input);
  }
  assert.equal(cases.filter((item) => item.repeatOf).length, 3);
  assert.ok(cases.some((item) => item.id === 'synthetic-interview-long-correct'));
  const cleaned = cases.find((item) => item.id === 'sp4-fipi-2026-ideal-weekend');
  assert.ok(!cleaned.input.transcript.endsWith(' 97'));
  assert.match(cleaned.fixtureCleanup, /PDF page marker/u);
});

test('unique-context smoke is three cases with a strict six-call bound and an unchanged repeat pair', () => {
  const cases = preliminaryQualityCases({ suite: 'unique-context' });
  assert.equal(cases.length, 3);
  assert.equal(parseOptions(['--suite=unique-context']).maxCalls, 6);
  assert.equal(cases[0].id, 'sp4-fipi-2026-hobbies');
  assert.equal(cases[2].repeatOf, cases[1].id);
  assert.deepEqual(cases[2].input, cases[1].input);
});

test('paid execution refuses unknown/zero tariffs before contacting provider', async (t) => {
  const out = await temporary(t);
  const client = fakeClient({ unpriced: true });
  await assert.rejects(runQuality({ ...parseOptions(['--paid']), out }, client), /tariffs/u);
  assert.equal(client.calls, 0);
});

test('quality request cap stops before an extra paid call and resume skips settled cases', async (t) => {
  const out = await temporary(t);
  const client = fakeClient();
  const options = { ...parseOptions(['--paid']), out, maxCalls: 2 };
  const first = await runQuality(options, client);
  assert.equal(client.calls, 2);
  assert.equal(first.attemptedProviderCalls, 2);
  assert.equal(first.incomplete, true);
  await runQuality(options, client);
  assert.equal(client.calls, 2);
});

test('unknown provider dispatch reserves money, stops and is not retried on resume', async (t) => {
  const out = await temporary(t);
  const client = fakeClient({ unknownFailure: true });
  const options = { ...parseOptions(['--paid']), out, maxCalls: 1 };
  const result = await runQuality(options, client);
  assert.equal(client.calls, 1);
  assert.ok(result.chargedMicrousd > 0);
  const journal = await fs.readFile(path.join(out, 'journal.jsonl'), 'utf8');
  assert.equal(journal.includes('never-print-fixture-secret'), false);
  await assert.rejects(runQuality(options, client), { code: 'QUALITY_PREVIOUS_DISPATCH_UNRESOLVED' });
  assert.equal(client.calls, 1);
});

test('budget reservation prevents dispatch and mismatched journal cannot overwrite its plan', async (t) => {
  const out = await temporary(t);
  const client = fakeClient();
  const options = { ...parseOptions(['--paid']), out, budgetMicrousd: 1 };
  await runQuality(options, client);
  assert.equal(client.calls, 0);
  await runQuality({ ...options, budgetMicrousd: 900000, maxCalls: 1 }, client);
  const original = await fs.readFile(path.join(out, 'plan.json'), 'utf8');
  await assert.rejects(runQuality({ ...options, inputPrice: 999999 }, client), /retain/u);
  assert.equal(await fs.readFile(path.join(out, 'plan.json'), 'utf8'), original);
});

test('one-case probe may spend a normal repair but never starts a second case', async (t) => {
  const out = await temporary(t);
  const client = fakeClient();
  const provider = client.aiProviders()[0];
  client.parseWithOneRepair = async ({ parse, text, system, user, operation, callControls }) => {
    const context = await callControls.beforeAttempt(provider, { attempt: 1 });
    const response = await client.askProvider(provider, system, user, operation);
    await callControls.afterAttempt(context, { status: 'completed', value: response, provider, attempt: 1 });
    return { value: parse(text), repair: { usage: response } };
  };
  const result = await runQuality({ ...parseOptions(['--paid']), out, maxCalls: 2, maxNewCases: 1 }, client);
  assert.equal(client.calls, 2);
  assert.equal(result.attemptedProviderCalls, 2);
  assert.equal(result.completed, 1);
  assert.equal(result.repairs, 1);
  const rows = (await fs.readFile(path.join(out, 'journal.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(new Set(rows.filter((row) => row.event === 'dispatch').map((row) => row.caseId)).size, 1);
});

test('one-case probe stops after a valid first response instead of spending its spare repair slot on another case', async (t) => {
  const out = await temporary(t);
  const client = fakeClient();
  const result = await runQuality({ ...parseOptions(['--paid']), out, maxCalls: 2, maxNewCases: 1 }, client);
  assert.equal(client.calls, 1);
  assert.equal(result.completed, 1);
  assert.equal(result.repairs, 0);
});
