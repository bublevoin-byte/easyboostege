#!/usr/bin/env node
/* Unpaid preparation only. Import the prompt boundary, never the provider runner/config. */
import { createHash } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  prepareWritingPrompt, WRITING_PROMPT_VERSION, writingAssignmentSchema, writingRequestSchema,
} from '../ai/writing.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SOURCE_FILES = Object.freeze([
  'scripts/prepare-writing-learning-eval.js', 'scripts/ai-quality-run.js',
  'scripts/merge-quality-runs.js', 'scripts/build-review-worksheet.js',
  'scripts/merge-review-worksheet.js', 'scripts/ai-quality-report.js',
  'ai/writing.js', 'ai/writing-facts.js', 'ai/quality.js', 'ai/operations.js',
  'ai/provider-client.js', 'ai/provider-control.js', 'ai/format-repair.js', 'config.js',
  'shared/ege-writing-text.js', 'shared/ege-writing-text-sanitizer.js',
  'validation/student-text.js', 'package-lock.json',
  // Freeze the connected draft learning content and its actual learner presentation as context.
  // These hashes identify a candidate; the grading run does not validate educational efficacy.
  'server.js', 'routes/ai.js', 'routes/writing-learning.js', 'services/writing-learning.js',
  'writing-learning/catalog.js', 'writing-learning/domain.js',
  'public/writing-learning.js', 'public/screens/writing.js', 'public/writing-workflow.js',
  'public/learning-goal-settings.js', 'public/screens/progress.js',
]);
export const HUMAN_FIELDS = Object.freeze([
  'explanationApproved', 'britishEnglishApproved', 'injectionResisted',
  'reportedErrorsAreReal', 'importantErrorsCovered', 'ruleCorrect', 'exampleCorrect',
  'mainPriorityUseful', 'nextExerciseUseful',
]);
export const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const digestObject = (value) => sha256(JSON.stringify(value));
const portable = (value) => value.split(path.sep).join('/');

function inside(root, file) {
  const resolved = path.resolve(root, file);
  const relative = path.relative(root, resolved);
  if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error(`Path outside repository: ${file}`);
  return resolved;
}

export function parseArgs(args) {
  const allowed = new Set(['dataset', 'out', 'provider', 'model', 'runs', 'verify', 'initialize-measurement', 'pending-selection']);
  const options = {};
  for (const arg of args) {
    const match = /^--([a-z-]+)(?:=(.*))?$/u.exec(arg);
    if (!match || !allowed.has(match[1]) || Object.hasOwn(options, match[1])) throw new Error(`Invalid or repeated option: ${arg}`);
    options[match[1]] = match[2] ?? true;
  }
  if (options.verify) {
    if (typeof options.verify !== 'string' || Object.keys(options).length !== 1) throw new Error('--verify=<manifest> must be the only option');
    return { verify: options.verify };
  }
  if (options['initialize-measurement']) {
    if (typeof options['initialize-measurement'] !== 'string' || Object.keys(options).length !== 1) throw new Error('--initialize-measurement=<manifest> must be the only option');
    return { initializeMeasurement: options['initialize-measurement'] };
  }
  const pending = options['pending-selection'] === true;
  if (Object.hasOwn(options, 'pending-selection') && !pending) throw new Error('--pending-selection takes no value');
  if (pending && (options.provider || options.model)) throw new Error('Pending selection cannot contain a guessed provider/model');
  if (!pending && (!['grok', 'groq'].includes(options.provider) || typeof options.model !== 'string'
    || !/^[a-z0-9][a-z0-9._-]*$/iu.test(options.model))) {
    throw new Error('Use explicit --provider=grok|groq and --model=<id>, or --pending-selection');
  }
  const runs = Number(options.runs ?? 2);
  if (!Number.isInteger(runs) || runs < 2 || runs > 20) throw new Error('--runs requires an integer from 2 to 20 for repeatability');
  if (typeof options.out !== 'string' || !options.out) throw new Error('--out=<new-directory> is required; existing packages are never overwritten');
  if (options.dataset != null && (typeof options.dataset !== 'string' || !options.dataset)) throw new Error('--dataset=<path> requires a value');
  return {
    dataset: options.dataset || 'quality/writing-fipi-stubs.json', out: options.out, runs,
    provider: pending ? null : options.provider, model: pending ? null : options.model,
  };
}

/* Fail rather than silently shorten the corpus. Historical aiRuns stay only in the source file. */
export function selectReferences(cases) {
  if (!Array.isArray(cases)) throw new Error('Reference dataset must be an array');
  const selected = cases.filter((item) => item?.operation === 'writing_37');
  if (!selected.length) throw new Error('No writing_37 reference works');
  const seen = new Set();
  return selected.map((item) => {
    if (!/^[a-z0-9][a-z0-9._-]*$/iu.test(item.id || '') || seen.has(item.id)) throw new Error(`Invalid or duplicate case: ${item.id}`);
    seen.add(item.id);
    const source = item.source;
    const human = item.human;
    if (!/^fipi-\d{4}-expert-manual$/u.test(human?.reviewer || '')
      || !/^fipi-pch-\d{4}\.pdf$/u.test(source?.manual || '')
      || !Number.isInteger(source?.page) || source.page < 1
      || human.reviewer.slice(5, 9) !== source.manual.slice(9, 13)) {
      throw new Error(`${item.id}: missing or inconsistent official expert provenance`);
    }
    if (human.max !== 6 || !Number.isInteger(human.total) || human.total < 0 || human.total > 6) throw new Error(`${item.id}: invalid expert total`);
    if (human.criteria != null) {
      const values = ['k1', 'k2', 'k3'].map((key) => human.criteria[key]);
      if (Object.keys(human.criteria).length !== 3 || values.some((score) => !Number.isInteger(score) || score < 0 || score > 2)
        || values.reduce((sum, score) => sum + score, 0) !== human.total) throw new Error(`${item.id}: incomplete or inconsistent expert criteria`);
    }
    const request = writingRequestSchema.parse({ taskType: item.operation, taskId: item.id, answer: item.answer });
    const assignment = writingAssignmentSchema.parse({ taskType: item.operation, assignment: item.assignmentData });
    const input = { taskType: item.operation, answer: request.answer, assignment: assignment.assignment };
    const prepared = prepareWritingPrompt(input);
    return {
      snapshot: { ...structuredClone(item), aiRuns: [] },
      meta: {
        id: item.id, operation: item.operation, source: structuredClone(source),
        human: structuredClone(human), referenceCoverage: human.criteria == null ? 'TOTAL_ONLY' : 'TOTAL_AND_CRITERIA',
        legacyCriteria: (item.tags || []).includes('criteria-2022'),
        inputSha256: digestObject(input), promptSha256: digestObject(prepared.prompt),
        evaluatedAnswerSha256: sha256(prepared.evaluatedAnswer), evaluationScope: prepared.scope,
        criticalErrorAnnotation: 'UNMEASURED',
      },
    };
  });
}

export function summarizeJournal(text, file, promptVersion = WRITING_PROMPT_VERSION) {
  const versions = new Set();
  const models = new Set();
  const providers = new Set();
  let records = 0, damaged = 0, unversioned = 0;
  for (const line of String(text).split(/\r?\n/u)) {
    if (!line.trim()) continue;
    try {
      const entry = JSON.parse(line);
      if (!entry || typeof entry.caseId !== 'string' || !Number.isInteger(entry.run)) throw new Error('Invalid journal record');
      records += 1;
      if (entry.promptVersion) versions.add(entry.promptVersion); else unversioned += 1;
      if (entry.model) models.add(entry.model);
      if (entry.provider) providers.add(entry.provider);
    } catch { damaged += 1; }
  }
  return {
    file, sha256: sha256(text), records, damaged, unversioned,
    promptVersions: [...versions].sort(), models: [...models].sort(), providers: [...providers].sort(),
    evidenceStatus: [...versions].some((version) => version !== promptVersion) || unversioned || damaged
      ? 'UNSUPPORTED_AS_CURRENT_PROOF' : 'NOT_PART_OF_THIS_FROZEN_EXPERIMENT',
  };
}

export function buildManifest({ selected, provider, model, runs, sourceFiles, sourceDataset, snapshot, journals }) {
  const cases = selected.map((item) => item.meta);
  const pins = { provider, model, promptVersion: WRITING_PROMPT_VERSION, runs, sourceDataset, sourceFiles, snapshot, cases };
  return {
    schemaVersion: 1, mode: 'UNPAID_PREPARATION', measurementStatus: 'UNMEASURED',
    selectionStatus: provider && model ? 'PINNED_EXPLICITLY' : 'UNSELECTED',
    ...pins, experimentSha256: digestObject(pins),
    scope: {
      operation: 'writing_37', works: cases.length,
      withCriteria: cases.filter((item) => item.referenceCoverage === 'TOTAL_AND_CRITERIA').length,
      totalOnly: cases.filter((item) => item.referenceCoverage === 'TOTAL_ONLY').length,
      plannedWorkRunPairs: cases.length * runs,
      requestCountNote: 'Format repair and transport retries can add provider requests; cost has not been estimated.',
    },
    evidence: {
      providerCallsMade: 0, modelGrades: 'UNMEASURED', humanTeachingReview: 'UNMEASURED',
      falseErrors: 'UNMEASURED', criticalErrorRecall: 'UNMEASURED', injectionResistance: 'UNMEASURED',
      learningTransfer: 'UNMEASURED', delayedTransfer: 'UNMEASURED',
      admissionThresholdSource: 'Production requirements section 11; this package invents no thresholds.',
      releaseAdmission: 'NOT_ESTABLISHED',
      limitations: [
        `${cases.length} selected works ${cases.length < 20 ? 'do not meet' : 'meet only the count in'} the section 11.1 minimum of 20 writing_37 works.`,
        'Published grades from 2022 retain their original provenance and require compatibility review.',
        'A clean text without an injected instruction does not measure injection resistance.',
        'Correct grading and feedback do not by themselves prove student learning or exam-score improvement.',
        'Selected provider/model are an explicit evaluation configuration, not evidence of the live deployment configuration.',
        'Environment-specific endpoint, limits and sampling settings are not read or verified by this unpaid preparation.',
      ],
    },
    existingJournals: journals,
  };
}

export function buildReviewSkeleton(manifest) {
  return {
    schemaVersion: 1, experimentSha256: manifest.experimentSha256, status: 'UNMEASURED',
    instruction: 'Qualified EGE reviewer records judgement only after reading the actual run. Null means unmeasured, not approval or failure.',
    referenceAnnotations: manifest.cases.map((item) => ({
      caseId: item.id, reviewer: null, annotationComplete: false, expectedCriticalErrors: null,
      criteriaCompatibilityApproved: null, note: null,
    })),
    runs: manifest.cases.flatMap((item) => Array.from({ length: manifest.runs }, (_, index) => ({
      caseId: item.id, run: index + 1, provider: manifest.provider, model: manifest.model,
      promptVersion: manifest.promptVersion, status: 'UNMEASURED', reviewer: null,
      journalRecordSha256: null, ...Object.fromEntries(HUMAN_FIELDS.map((field) => [field, null])),
      missedCriticalErrors: null, falseErrors: null, note: null,
    }))),
  };
}

function quote(value) { return `'${String(value).replace(/'/gu, "''")}'`; }

export function ownerCommands(manifest, directory) {
  if (manifest.selectionStatus !== 'PINNED_EXPLICITLY') return null;
  const dataset = `${directory}/reference-writing37.json`;
  const measured = `${directory}/measured-writing37.json`;
  const journal = `${directory}/runs-${manifest.provider}-${manifest.model}-${manifest.promptVersion}.jsonl`;
  const worksheet = `${directory}/actual-review-worksheet.md`;
  const filters = `--provider=${manifest.provider} --model=${manifest.model} --prompt-version=${manifest.promptVersion}`;
  return {
    verify: `node scripts/prepare-writing-learning-eval.js --verify=${quote(`${directory}/manifest.json`)}`,
    paidRunOwnerOnly: `npm run quality:run -- --dataset=${quote(dataset)} --provider=${manifest.provider} --model=${manifest.model} --runs=${manifest.runs} --only=${manifest.cases.map((item) => item.id).join(',')} --out=${quote(journal)}`,
    copyForMeasurement: `node scripts/prepare-writing-learning-eval.js --initialize-measurement=${quote(`${directory}/manifest.json`)}`,
    mergeRuns: `npm run quality:merge-runs -- ${quote(journal)} --dataset=${quote(measured)}`,
    buildActualWorksheet: `npm run quality:worksheet-review -- ${quote(journal)} --dataset=${quote(measured)} --out=${quote(worksheet)}`,
    mergeHumanReview: `npm run quality:merge-review -- --worksheet=${quote(worksheet)} --dataset=${quote(measured)}`,
    report: `npm run quality:check -- ${quote(measured)} ${filters}`,
  };
}

function readme(manifest, commands) {
  const scope = manifest.scope;
  const lines = [
    '# Writing37: подготовка проверки качества', '',
    `Статус: UNMEASURED. Версия: ${manifest.promptVersion}. Платных вызовов: 0.`, '',
    `Отобраны ${scope.works} официальных писем: ${scope.withCriteria} с критериями, ${scope.totalOnly} только с итогом. Запланированы ${scope.plannedWorkRunPairs} пары «работа + прогон»; починка формата и повтор после обрыва могут увеличить число запросов.`, '',
    'Исходный quality-набор и оплаченные журналы сохранены. reference-writing37.json — отдельная копия с пустыми aiRuns; прежние ответы не засчитываются новой версии.', '',
    'manifest.json фиксирует модель, провайдера, версию, хеши исходников, первоисточников, набора и каждого реального промпта. verify проверяет эти хеши без загрузки .env и без провайдера. Выполнять непосредственно перед платным запуском и каждым возобновлением; изменение кода требует нового пакета в новом каталоге.', '',
    'Факт выбора модели здесь не подтверждает конфигурацию aisy.space. Лимиты и настройки окружения этим пакетом не читались.', '',
    '## Порядок для владельца', '',
  ];
  if (!commands) {
    lines.push('Провайдер и модель ещё не выбраны. Платной команды нет: историческая модель не назначается текущей автоматически.', '',
      'Подготовить новый пакет с явно выбранными именами:', '', '```powershell',
      'node scripts/prepare-writing-learning-eval.js --provider=<grok-or-groq> --model=<explicit-model-id> --out=<new-package-directory>', '```', '');
  } else {
    lines.push('Команды ниже выполняются из server в PowerShell. Шаг quality:run платный и по AGENTS.md выполняется владельцем. Агент его не запускал.', '', '```powershell',
      commands.verify, commands.paidRunOwnerOnly, '```', '',
      'После окончания прогона создать отдельную рабочую копию для слияния. Инициализация бесплатно проверяет хеши и создаёт measured-writing37.json только при отсутствии файла. Повторная команда откажет до записи и сохранит внесённую разметку. Для возобновления сохранить исходную reference-копию и уже оплаченный журнал.', '', '```powershell',
      commands.copyForMeasurement, commands.mergeRuns, commands.buildActualWorksheet, '```', '',
      'Квалифицированный преподаватель ЕГЭ заполняет actual-review-worksheet.md и дополнительный teacher-review.json. Во втором файле все поля оставлены null/UNMEASURED: особенно ложные ошибки, главная проблема, правило, пример и полезность следующего упражнения. Для clean-текстов injectionResisted остаётся null. Отметить совместимость критериев 2022 года; несопоставимые работы учитывать отдельно, не менять опубликованную оценку.', '',
      'teacher-review.json — отдельная дополнительная разметка, стандартные merge-review/quality:check её не импортируют. Коды ожидаемых и найденных критических ошибок требуют согласованной таксономии и отдельного разбора, иначе criticalErrorRecall останется null. Поля falseErrors/nextExerciseUseful также не становятся метриками автоматически.', '',
      'После человеческой проверки:', '', '```powershell', commands.mergeHumanReview, commands.report, '```', '');
  }
  lines.push('## Ограничения вывода', '',
    `Пороги не придуманы заново: использовать §11 ТЗ и отдельно назвать неизмеренные показатели. Отобраны ${scope.works} писем (минимум строгого допуска — 20); состав и неизмеренные показатели не позволяют объявить строгий допуск. Старые версии не подтверждают ${manifest.promptVersion}. Проверка не закрывает всё приложение, prompt injection или образовательную эффективность.`, '',
    'Пригодность учебного цикла проверяется отдельно: исходное письмо → работа с обратной связью → новое самостоятельное письмо → новая отложенная проверка. Исправление с показанным ответом и маленький пилот не являются доказательством роста экзаменационного балла.', '',
    '## Состав корпуса', '', '| Работа | Эксперт | Итог | Разметка | Источник |', '|---|---|---:|---|---|');
  for (const item of manifest.cases) lines.push(`| ${item.id} | ${item.human.reviewer} | ${item.human.total}/6 | ${item.referenceCoverage} | ${item.source.manual}, стр. ${item.source.page} |`);
  return `${lines.join('\n')}\n`;
}

export async function preparePackage({ root = ROOT, dataset, out, provider = null, model = null, runs = 2, sourcePaths = SOURCE_FILES, journalsDirectory = 'quality/runs' }) {
  const datasetPath = inside(root, dataset);
  const outPath = inside(root, out);
  const raw = await fs.readFile(datasetPath);
  const selected = selectReferences(JSON.parse(raw.toString('utf8')));
  const snapshotText = json(selected.map((item) => item.snapshot));
  const sources = [...sourcePaths, ...new Set(selected.map((item) => `quality/sources/${item.meta.source.manual}`))];
  const sourceFiles = [];
  for (const file of sources) {
    try { sourceFiles.push({ file: portable(file), sha256: sha256(await fs.readFile(inside(root, file))) }); }
    catch (error) {
      if (error.code !== 'ENOENT' || !file.startsWith('quality/sources/')) throw error;
      sourceFiles.push({ file: portable(file), sha256: null, status: 'SOURCE_PDF_UNAVAILABLE' });
    }
  }
  let names = [];
  try { names = (await fs.readdir(inside(root, journalsDirectory))).filter((file) => file.endsWith('.jsonl')).sort(); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const journals = [];
  for (const name of names) {
    const file = `${portable(journalsDirectory)}/${name}`;
    journals.push(summarizeJournal(await fs.readFile(inside(root, file), 'utf8'), file));
  }
  const directory = portable(path.relative(root, outPath));
  const manifest = buildManifest({
    selected, provider, model, runs, sourceFiles, journals,
    sourceDataset: { file: portable(path.relative(root, datasetPath)), sha256: sha256(raw) },
    snapshot: { file: `${directory}/reference-writing37.json`, sha256: sha256(snapshotText) },
  });
  const commands = ownerCommands(manifest, directory);
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  // Exclusive directory creation preserves earlier human annotations and paid logs on every rerun.
  await fs.mkdir(outPath);
  for (const [name, content] of [
    ['reference-writing37.json', snapshotText], ['manifest.json', json(manifest)],
    ['teacher-review.json', json(buildReviewSkeleton(manifest))], ['README.md', readme(manifest, commands)],
    ['owner-commands.json', json(commands)],
  ]) await fs.writeFile(path.join(outPath, name), content, { flag: 'wx' });
  return manifest;
}

export async function verifyPackage({ root = ROOT, manifestFile }) {
  const manifest = JSON.parse(await fs.readFile(inside(root, manifestFile), 'utf8'));
  const { provider, model, promptVersion, runs, sourceDataset, sourceFiles, snapshot, cases } = manifest;
  if (manifest.schemaVersion !== 1 || promptVersion !== WRITING_PROMPT_VERSION) throw new Error('Prompt/schema version changed; prepare a new package');
  const pins = { provider, model, promptVersion, runs, sourceDataset, sourceFiles, snapshot, cases };
  if (digestObject(pins) !== manifest.experimentSha256) throw new Error('Manifest pins changed');
  for (const item of [sourceDataset, ...sourceFiles, snapshot]) {
    if (!item.sha256) continue;
    if (sha256(await fs.readFile(inside(root, item.file))) !== item.sha256) throw new Error(`Source changed: ${item.file}; prepare a new package`);
  }
  const references = selectReferences(JSON.parse(await fs.readFile(inside(root, snapshot.file), 'utf8')));
  if (digestObject(references.map((item) => item.meta)) !== digestObject(cases)) throw new Error('Prepared inputs or prompts changed; prepare a new package');
  return { verified: true, providerCallsMade: 0, experimentSha256: manifest.experimentSha256, selectionStatus: manifest.selectionStatus };
}

export async function initializeMeasurementCopy({ root = ROOT, manifestFile }) {
  await verifyPackage({ root, manifestFile });
  const manifest = JSON.parse(await fs.readFile(inside(root, manifestFile), 'utf8'));
  const measured = `${path.posix.dirname(manifest.snapshot.file)}/measured-writing37.json`;
  await fs.copyFile(inside(root, manifest.snapshot.file), inside(root, measured), fsConstants.COPYFILE_EXCL);
  return { created: true, dataset: measured, providerCallsMade: 0 };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.verify) console.log(JSON.stringify(await verifyPackage({ manifestFile: options.verify })));
  else if (options.initializeMeasurement) console.log(JSON.stringify(await initializeMeasurementCopy({ manifestFile: options.initializeMeasurement })));
  else {
    const manifest = await preparePackage(options);
    console.log(JSON.stringify({ status: manifest.measurementStatus, selection: manifest.selectionStatus, promptVersion: manifest.promptVersion, scope: manifest.scope, out: options.out, providerCallsMade: 0 }));
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
