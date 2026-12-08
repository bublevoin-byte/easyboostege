import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  buildManifest, buildReviewSkeleton, initializeMeasurementCopy, ownerCommands, parseArgs, preparePackage,
  selectReferences, sha256, summarizeJournal, verifyPackage,
} from '../scripts/prepare-writing-learning-eval.js';
import { WRITING_PROMPT_VERSION } from '../ai/writing.js';

function reference({ id = 'w37-fipi-fixture', totalOnly = false } = {}) {
  return {
    id, operation: 'writing_37', tags: ['fipi-2026'],
    assignment: 'Official assignment text for a synthetic test fixture.',
    assignmentData: { from: 'Mike@mail.uk', stimulus: 'What do you like doing after school? Why do you like it? How often do you do it?', questionsTopic: 'his new school' },
    answer: 'Dear Mike, thanks for your letter. I like reading after school because books help me learn about other countries. I read every evening. Where is your new school? How old is it? What is your favourite classroom? Write back soon. Best wishes, Alex',
    human: { total: 4, max: 6, reviewer: 'fipi-2026-expert-manual', criteria: totalOnly ? null : { k1: 2, k2: 1, k3: 1 } },
    source: { manual: 'fipi-pch-2026.pdf', page: 91 },
    expectedCriticalErrors: [], aiRuns: [{ provider: 'grok', model: 'older-model', promptVersion: 'writing-v3', explanationApproved: true }],
  };
}

function manifest(selected) {
  return buildManifest({
    selected, provider: 'grok', model: 'explicit-fixture-model', runs: 2,
    sourceFiles: [], sourceDataset: { file: 'source.json', sha256: 'source-hash' },
    snapshot: { file: 'package/reference-writing37.json', sha256: 'snapshot-hash' }, journals: [],
  });
}

test('configuration requires named model/provider or an honest pending selection', () => {
  const pinned = parseArgs(['--provider=grok', '--model=model-1', '--out=package']);
  assert.equal(pinned.model, 'model-1');
  assert.equal(pinned.runs, 2);
  assert.deepEqual(parseArgs(['--initialize-measurement=package/manifest.json']), { initializeMeasurement: 'package/manifest.json' });
  assert.deepEqual(parseArgs(['--pending-selection', '--out=package']), {
    dataset: 'quality/writing-fipi-stubs.json', out: 'package', runs: 2, provider: null, model: null,
  });
  for (const args of [
    ['--provider=grok', '--out=package'], ['--provider=grok', '--model', '--out=package'],
    ['--provider=grok', '--model=../unsafe', '--out=package'], ['--pending-selection', '--model=model', '--out=package'],
    ['--pending-selection', '--out=package', '--runs=1'], ['--pending-selection', '--out=package', '--out=other'],
    ['--verify=manifest.json', '--provider=grok'], ['--initialize-measurement=manifest.json', '--provider=grok'],
  ]) assert.throws(() => parseArgs(args));
});

test('snapshot keeps the published references while isolating every historical run', () => {
  const source = [reference(), reference({ id: 'total-only', totalOnly: true }), { operation: 'writing_38' }];
  const before = JSON.stringify(source);
  const selected = selectReferences(source);
  assert.equal(selected.length, 2);
  assert.equal(selected[0].meta.referenceCoverage, 'TOTAL_AND_CRITERIA');
  assert.equal(selected[1].meta.referenceCoverage, 'TOTAL_ONLY');
  assert.equal(selected[1].meta.human.criteria, null);
  assert.deepEqual(selected[0].snapshot.aiRuns, []);
  assert.equal(JSON.stringify(source), before);
  assert.match(selected[0].meta.promptSha256, /^[a-f0-9]{64}$/u);
  assert.equal(selected[0].meta.criticalErrorAnnotation, 'UNMEASURED');
});

test('bad provenance, criteria, ids and answers cannot silently shrink the measured corpus', () => {
  const work = reference();
  assert.throws(() => selectReferences([work, work]), /duplicate/u);
  assert.throws(() => selectReferences([{ ...work, source: { manual: 'fipi-pch-2025.pdf', page: 91 } }]), /provenance/u);
  assert.throws(() => selectReferences([{ ...work, human: { ...work.human, reviewer: 'owner-not-expert' } }]), /provenance/u);
  assert.throws(() => selectReferences([{ ...work, human: { ...work.human, criteria: { k1: 2 } } }]), /criteria/u);
  assert.throws(() => selectReferences([{ ...work, answer: 'short' }]));
  assert.throws(() => selectReferences([{ operation: 'writing_38' }]), /No writing_37/u);
});

test('unmeasured human judgement and learning never inherit previous approvals', () => {
  const frozen = manifest(selectReferences([reference(), reference({ id: 'total', totalOnly: true })]));
  assert.equal(frozen.scope.withCriteria, 1);
  assert.equal(frozen.scope.totalOnly, 1);
  assert.equal(frozen.scope.plannedWorkRunPairs, 4);
  assert.equal(frozen.evidence.providerCallsMade, 0);
  assert.equal(frozen.evidence.learningTransfer, 'UNMEASURED');
  const skeleton = buildReviewSkeleton(frozen);
  assert.equal(skeleton.runs.length, 4);
  assert.ok(skeleton.runs.every((item) => item.reviewer === null && item.explanationApproved === null && item.ruleCorrect === null && item.falseErrors === null));
  assert.ok(skeleton.referenceAnnotations.every((item) => item.expectedCriticalErrors === null && item.annotationComplete === false));
});

test('historical, missing-version and damaged journals never become current proof', () => {
  const old = JSON.stringify({ caseId: 'case', run: 1, promptVersion: 'writing-v3', model: 'model', provider: 'grok' });
  const unknown = JSON.stringify({ caseId: 'case', run: 2 });
  const inventory = summarizeJournal(`${old}\n${unknown}\nnot-json`, 'old.jsonl');
  assert.equal(inventory.records, 2);
  assert.equal(inventory.unversioned, 1);
  assert.equal(inventory.damaged, 1);
  assert.equal(inventory.evidenceStatus, 'UNSUPPORTED_AS_CURRENT_PROOF');
  const current = summarizeJournal(JSON.stringify({ caseId: 'case', run: 1, promptVersion: WRITING_PROMPT_VERSION }), 'current.jsonl');
  assert.equal(current.evidenceStatus, 'NOT_PART_OF_THIS_FROZEN_EXPERIMENT');
});

test('owner commands name the entire selected subset and use an isolated measurement copy', () => {
  const pinned = manifest(selectReferences([reference(), reference({ id: 'second-work' })]));
  const commands = ownerCommands(pinned, '.scratch/eval');
  assert.match(commands.paidRunOwnerOnly, /--provider=grok --model=explicit-fixture-model --runs=2 --only=w37-fipi-fixture,second-work/u);
  assert.match(commands.mergeRuns, /--dataset='\.scratch\/eval\/measured-writing37\.json'/u);
  assert.match(commands.copyForMeasurement, /--initialize-measurement='\.scratch\/eval\/manifest\.json'/u);
  assert.doesNotMatch(commands.copyForMeasurement, /Copy-Item/u);
  assert.match(commands.mergeHumanReview, /--worksheet='\.scratch\/eval\/actual-review-worksheet\.md'/u);
  assert.match(commands.report, new RegExp(`--prompt-version=${WRITING_PROMPT_VERSION}`, 'u'));
  assert.equal(ownerCommands({ ...pinned, selectionStatus: 'UNSELECTED' }, '.scratch/eval'), null);
});

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-learning-eval-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.writeFile(path.join(root, 'source.json'), JSON.stringify([reference(), reference({ id: 'second', totalOnly: true })]));
  await fs.writeFile(path.join(root, 'code.js'), 'export const version = 1;\n');
  const options = { root, dataset: 'source.json', out: 'package', provider: 'grok', model: 'fixture-model', runs: 2, sourcePaths: ['code.js'] };
  return { root, options };
}

test('package creation and verification need neither network nor key configuration and preserve all source bytes', async (t) => {
  const { root, options } = await fixture(t);
  const original = await fs.readFile(path.join(root, 'source.json'));
  const previousFetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error('A preparation attempted network access'); };
  t.after(() => { globalThis.fetch = previousFetch; });
  const frozen = await preparePackage(options);
  assert.equal(frozen.scope.works, 2);
  assert.deepEqual(await fs.readFile(path.join(root, 'source.json')), original);
  const checked = await verifyPackage({ root, manifestFile: 'package/manifest.json' });
  assert.equal(checked.verified, true);
  assert.equal(checked.providerCallsMade, 0);
  assert.equal(checked.experimentSha256, frozen.experimentSha256);
  const skeleton = JSON.parse(await fs.readFile(path.join(root, 'package/teacher-review.json'), 'utf8'));
  assert.equal(skeleton.status, 'UNMEASURED');
  await fs.writeFile(path.join(root, 'code.js'), 'export const version = 2;\n');
  await assert.rejects(verifyPackage({ root, manifestFile: 'package/manifest.json' }), /Source changed: code.js/u);
});

test('regeneration refuses to erase annotated worksheets or paid journals', async (t) => {
  const { root, options } = await fixture(t);
  await preparePackage(options);
  const review = path.join(root, 'package/teacher-review.json');
  await fs.writeFile(review, '{"human_note":"preserve this"}');
  await assert.rejects(preparePackage(options), (error) => error.code === 'EEXIST');
  assert.equal(await fs.readFile(review, 'utf8'), '{"human_note":"preserve this"}');
});

test('measurement initialization verifies the frozen corpus and cannot overwrite an annotated copy', async (t) => {
  const { root, options } = await fixture(t);
  await preparePackage(options);
  const initialized = await initializeMeasurementCopy({ root, manifestFile: 'package/manifest.json' });
  assert.equal(initialized.providerCallsMade, 0);
  assert.equal(initialized.dataset, 'package/measured-writing37.json');
  const measured = path.join(root, initialized.dataset);
  const snapshot = path.join(root, 'package/reference-writing37.json');
  assert.deepEqual(await fs.readFile(measured), await fs.readFile(snapshot));
  await fs.writeFile(measured, '[{"reviewer_note":"preserve human work"}]');
  await assert.rejects(initializeMeasurementCopy({ root, manifestFile: 'package/manifest.json' }), (error) => error.code === 'EEXIST');
  assert.equal(await fs.readFile(measured, 'utf8'), '[{"reviewer_note":"preserve human work"}]');
  assert.equal((await verifyPackage({ root, manifestFile: 'package/manifest.json' })).verified, true);
});

test('snapshot and manifest tampering are caught before any paid owner command', async (t) => {
  const { root, options } = await fixture(t);
  await preparePackage(options);
  const snapshot = path.join(root, 'package/reference-writing37.json');
  const snapshotText = await fs.readFile(snapshot, 'utf8');
  await fs.writeFile(snapshot, `${snapshotText} `);
  await assert.rejects(verifyPackage({ root, manifestFile: 'package/manifest.json' }), /Source changed: package\/reference-writing37.json/u);
  await fs.writeFile(snapshot, snapshotText);
  const manifestPath = path.join(root, 'package/manifest.json');
  const frozen = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  frozen.model = 'unrecorded-other-model';
  await fs.writeFile(manifestPath, JSON.stringify(frozen));
  await assert.rejects(verifyPackage({ root, manifestFile: 'package/manifest.json' }), /Manifest pins changed/u);
  assert.equal(sha256('deterministic'), sha256('deterministic'));
});
