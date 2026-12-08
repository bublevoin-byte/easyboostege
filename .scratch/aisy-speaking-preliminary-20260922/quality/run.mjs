import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { buildSpeakingEstimatePrompt, parseSpeakingEstimateFacts, publicSpeakingEstimateReview } from '../../../ai/speaking-estimate.js';
import { createProviderClient } from '../../../ai/provider-client.js';
import { estimateCostMicrousd } from '../../../ai/provider-control.js';
import { buildRepairRequest } from '../../../ai/format-repair.js';
import { SPEAKING_ESTIMATE_VERSION, isSpeakingTextEstimateReview } from '../../../public/speaking-estimate-contract.js';
import { preliminaryQualityCases } from './cases.mjs';

const operation = 'evaluate_speaking_estimate';
const hash = (value) => createHash('sha256').update(value).digest('hex');
const safeCode = (error) => /^[A-Z][A-Z0-9_]{1,79}$/u.test(error?.code || '') ? error.code
  : error?.name === 'AbortError' ? 'PROVIDER_TIMEOUT' : Number.isInteger(error?.providerStatus) ? `HTTP_${error.providerStatus}` : 'PROVIDER_ERROR';
export function parseOptions(argv) {
  const options = { paid: false, budgetMicrousd: 900000, maxCalls: 28,
    out: fileURLToPath(new URL('./run', import.meta.url)), inputPrice: null, outputPrice: null, suite: 'full' };
  for (const arg of argv) {
    if (arg === '--paid') options.paid = true;
    else if (arg === '--dry-run') options.paid = false;
    else if (arg.startsWith('--out=')) options.out = path.resolve(arg.slice(6));
    else if (arg.startsWith('--input-usd-per-million=')) options.inputPrice = Number(arg.split('=')[1]) * 1000000;
    else if (arg.startsWith('--output-usd-per-million=')) options.outputPrice = Number(arg.split('=')[1]) * 1000000;
    else if (['--suite=full', '--suite=followup', '--suite=unique-context'].includes(arg)) options.suite = arg.split('=')[1];
    else throw new Error('Unknown option; use --dry-run, --paid, --out, --input-usd-per-million, --output-usd-per-million');
  }
  for (const rate of [options.inputPrice, options.outputPrice]) if (rate !== null && (!Number.isFinite(rate) || rate <= 0 || rate > 1000000000)) throw new Error('Invalid positive tariff');
  if (options.suite === 'followup') options.maxCalls = 15;
  if (options.suite === 'unique-context') options.maxCalls = 6;
  return options;
}
function reserveCost(prompt, limits, prices, user = prompt.user) {
  // Conservative request-byte ceiling, including schema and chat framing. This is
  // an estimate at explicitly reviewed tariffs, not a provider billing guarantee.
  const promptTokens = Buffer.byteLength(JSON.stringify({ system: prompt.system, user,
    response_format: prompt.responseFormat }), 'utf8') + 256;
  return estimateCostMicrousd({ promptTokens, completionTokens: limits.maxTokens }, prices);
}
async function runQualityLocked(options, client) {
  const providers = client.aiProviders();
  if (providers.length !== 1 || providers[0].name !== 'grok') throw new Error('Exactly the configured xAI provider is required');
  const provider = providers[0];
  const prices = { inputMicrousdPerMillion: options.inputPrice ?? provider.inputMicrousdPerMillion,
    outputMicrousdPerMillion: options.outputPrice ?? provider.outputMicrousdPerMillion };
  const priced = prices.inputMicrousdPerMillion > 0 && prices.outputMicrousdPerMillion > 0;
  const limits = client.limitsFor(operation);
  const cases = preliminaryQualityCases({ suite: options.suite || 'full' });
  const prompts = cases.map((item) => buildSpeakingEstimatePrompt(item.input));
  const shapeDigest = hash(JSON.stringify({ cases, prompts, limits, provider: provider.name, model: provider.model, prices }));
  const calls = cases.map((item, index) => ({ id: item.id, taskType: item.input.taskType, source: item.source,
    expectedRange: item.expectation.range, repeatOf: item.repeatOf || null,
    reserveMicrousd: priced ? reserveCost(prompts[index], limits, prices) : null }));
  const plan = { paid: options.paid, model: provider.model, operation, scoringVersion: SPEAKING_ESTIMATE_VERSION,
    suite: options.suite || 'full',
    maxNewCases: Number.isInteger(options.maxNewCases) ? options.maxNewCases : null,
    cases: cases.length, maxProviderCallsIncludingRepairs: options.maxCalls, maxRepairs: 4,
    budgetMicrousd: options.budgetMicrousd, prices, pricesVerifiedByRunner: false, limits, shapeDigest, calls,
    firstPassReserveMicrousd: priced ? calls.reduce((sum, call) => sum + call.reserveMicrousd, 0) : null,
    note: 'No full expert/acoustic totals are used as text-only truth; synthetic ranges require review. Stop before exceeding reserved budget. Unknown paid dispatches are never retried automatically.' };
  await fs.mkdir(options.out, { recursive: true });
  const oldPlan = await fs.readFile(path.join(options.out, 'plan.json'), 'utf8')
    .then((value) => JSON.parse(value)).catch((error) => { if (error.code === 'ENOENT') return null; throw error; });
  const hasJournal = await fs.stat(path.join(options.out, 'journal.jsonl')).then(() => true)
    .catch((error) => { if (error.code === 'ENOENT') return false; throw error; });
  if (hasJournal && oldPlan?.shapeDigest !== shapeDigest) throw new Error('Existing paid journal must retain its original plan; choose another output directory');
  await fs.writeFile(path.join(options.out, 'plan.json'), JSON.stringify(plan, null, 2));
  await fs.writeFile(path.join(options.out, 'cases.json'), JSON.stringify(cases, null, 2));
  if (!options.paid) return plan;
  if (!priced) throw new Error('Reviewed nonzero tariffs required before paid execution; no request sent');
  const journal = path.join(options.out, 'journal.jsonl');
  const previous = await fs.readFile(journal, 'utf8').catch((error) => { if (error.code === 'ENOENT') return ''; throw error; });
  const entries = previous.trim() ? previous.trim().split('\n').map((line) => JSON.parse(line)) : [];
  if (entries.some((entry) => entry.shapeDigest !== shapeDigest)) throw new Error('Journal belongs to different prompts/cases/model/prices; no request sent');
  const seen = new Set(entries.map((entry) => entry.caseId));
  const starts = entries.filter((entry) => entry.event === 'dispatch');
  const settled = new Map(entries.filter((entry) => entry.event === 'settled').map((entry) => [entry.callId, entry]));
  if (starts.some((entry) => !settled.has(entry.callId)
    || (settled.get(entry.callId).errorCode && settled.get(entry.callId).chargeMicrousd > 0))) {
    throw Object.assign(new Error('QUALITY_PREVIOUS_DISPATCH_UNRESOLVED'), { code: 'QUALITY_PREVIOUS_DISPATCH_UNRESOLVED' });
  }
  let charged = starts.reduce((sum, entry) => sum + (settled.get(entry.callId)?.chargeMicrousd ?? entry.reserveMicrousd), 0);
  let attempted = starts.length;
  let repaired = starts.filter((entry) => entry.repair).length;
  let stop = false;
  let newCases = 0;
  const append = (entry) => fs.appendFile(journal, `${JSON.stringify({ ...entry, shapeDigest })}\n`);
  for (const [index, item] of cases.entries()) {
    if (seen.has(item.id)) continue;
    if (Number.isInteger(options.maxNewCases) && newCases >= options.maxNewCases) break;
    newCases += 1;
    const prompt = prompts[index];
    const records = [];
    let first = null;
    let review = null;
    let facts = null;
    let errorCode = null;
    const started = Date.now();
    async function dispatch() {
      const user = prompt.user;
      const reserve = reserveCost(prompt, limits, prices, user);
      if (attempted >= options.maxCalls || charged + reserve > options.budgetMicrousd) {
        stop = true; throw Object.assign(new Error('QUALITY_BUDGET_BOUND'), { code: 'QUALITY_BUDGET_BOUND' });
      }
      attempted += 1;
      charged += reserve;
      const callId = hash(`${shapeDigest}:${item.id}:${attempted}`);
      await append({ event: 'dispatch', caseId: item.id, callId, repair: false, reserveMicrousd: reserve, at: new Date().toISOString() });
      let response;
      try {
        response = await client.askProvider(provider, prompt.system, user, operation,
          { responseFormat: prompt.responseFormat, idempotencyKey: `speaking-quality-${callId}` });
      } catch (error) {
        const charge = error.providerDispatch === 'not_dispatched' || error.providerDispatch === 'definitive_response' ? 0 : reserve;
        charged += charge - reserve;
        await append({ event: 'settled', caseId: item.id, callId, repair: false, errorCode: safeCode(error),
          chargeMicrousd: charge, providerDispatch: error.providerDispatch || 'unknown' });
        if (charge !== 0) stop = true;
        throw error;
      }
      const cost = estimateCostMicrousd(response, prices);
      const charge = cost ?? reserve;
      charged += charge - reserve;
      const record = { event: 'settled', caseId: item.id, callId, repair: false, chargeMicrousd: charge,
        usageKnown: cost !== null, promptTokens: response.promptTokens, completionTokens: response.completionTokens,
        raw: String(response.text).slice(0, 30000) };
      await append(record); records.push(record);
      if (charged > options.budgetMicrousd) stop = true;
      return response;
    }
    try {
      first = await dispatch();
      let firstParseError = null;
      try { parseSpeakingEstimateFacts(first.text, item.input); } catch (error) { firstParseError = error; }
      const outcome = await client.parseWithOneRepair({ provider, text: first.text,
        parse: (raw) => parseSpeakingEstimateFacts(raw, item.input), system: prompt.system, user: prompt.user,
        operation, responseFormat: prompt.responseFormat,
        callControls: {
          // Reserve the exact repair shape before the real client issues its only repair.
          beforeAttempt: async () => {
            const user = buildRepairRequest(prompt.user, first.text, firstParseError || { message: 'AI_RESPONSE_INVALID' });
            const reserve = reserveCost(prompt, limits, prices, user);
            if (attempted >= options.maxCalls || repaired >= 4 || charged + reserve > options.budgetMicrousd) {
              stop = true; throw Object.assign(new Error('QUALITY_BUDGET_BOUND'), { code: 'QUALITY_BUDGET_BOUND' });
            }
            attempted += 1; repaired += 1; charged += reserve;
            const callId = hash(`${shapeDigest}:${item.id}:${attempted}`);
            await append({ event: 'dispatch', caseId: item.id, callId, repair: true, reserveMicrousd: reserve, at: new Date().toISOString() });
            return { callId, reserve, idempotencyKey: `speaking-quality-${callId}` };
          },
          afterAttempt: async (context, result) => {
            const cost = result.value ? estimateCostMicrousd(result.value, prices) : null;
            const definitive = ['not_dispatched', 'definitive_response'].includes(result.error?.providerDispatch);
            const charge = result.value ? cost ?? context.reserve : definitive ? 0 : context.reserve;
            charged += charge - context.reserve;
            const record = { event: 'settled', caseId: item.id, callId: context.callId, repair: true,
              chargeMicrousd: charge, usageKnown: cost !== null, promptTokens: result.value?.promptTokens ?? null,
              completionTokens: result.value?.completionTokens ?? null, errorCode: result.error ? safeCode(result.error) : null,
              raw: result.value ? String(result.value.text).slice(0, 30000) : null };
            await append(record); records.push(record);
            if ((!result.value && !definitive) || charged > options.budgetMicrousd) stop = true;
          },
        } });
      facts = outcome.value;
      review = publicSpeakingEstimateReview(item.input, facts);
    } catch (error) { errorCode = safeCode(error); }
    if (!first && errorCode === 'QUALITY_BUDGET_BOUND') break;
    const valid = isSpeakingTextEstimateReview(review);
    const range = item.expectation.range;
    await append({ event: 'result', caseId: item.id, taskType: item.input.taskType, valid,
      expectedRange: range, withinExpectedRange: valid && review.status === 'estimated' && review.got >= range[0] && review.got <= range[1],
      durationMs: Date.now() - started, errorCode, review, facts,
      repaired: records.some((record) => record.repair), totalChargedMicrousd: charged });
    console.log(JSON.stringify({ caseId: item.id, valid, score: review?.got ?? null, errorCode, attempted, chargedMicrousd: charged }));
    if (stop) break;
  }
  const content = await fs.readFile(journal, 'utf8').catch((error) => { if (error.code === 'ENOENT') return ''; throw error; });
  const all = content.trim() ? content.trim().split('\n').map((line) => JSON.parse(line)) : [];
  const results = all.filter((entry) => entry.event === 'result');
  const repetitions = cases.filter((item) => item.repeatOf).map((item) => {
    const first = results.find((result) => result.caseId === item.repeatOf);
    const repeated = results.find((result) => result.caseId === item.id);
    return { first: item.repeatOf, repeated: item.id, measured: Boolean(first?.valid && repeated?.valid),
      scoreDelta: first?.valid && repeated?.valid && first.review.got !== null && repeated.review.got !== null
        ? repeated.review.got - first.review.got : null };
  });
  const summary = { planned: cases.length, completed: results.length, attemptedProviderCalls: attempted,
    repairs: repaired, chargedMicrousd: charged, valid: results.filter((result) => result.valid).length,
    withinExpectedRange: results.filter((result) => result.withinExpectedRange).length,
    incomplete: results.length !== cases.length, repetitions,
    limitation: 'Approximate text-only experiment; synthetic/manual targets are not proof of examiner-level or phonetic accuracy.' };
  await fs.writeFile(path.join(options.out, 'summary.json'), JSON.stringify(summary, null, 2));
  return summary;
}
export async function runQuality(options, client = createProviderClient({ provider: 'grok' })) {
  await fs.mkdir(options.out, { recursive: true });
  const lockPath = path.join(options.out, 'run.lock');
  const lock = await fs.open(lockPath, 'wx').catch((error) => {
    if (error.code === 'EEXIST') throw Object.assign(new Error('QUALITY_RUN_LOCKED'), { code: 'QUALITY_RUN_LOCKED' });
    throw error;
  });
  try { return await runQualityLocked(options, client); }
  finally { await lock.close(); await fs.unlink(lockPath); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runQuality(parseOptions(process.argv.slice(2))).then((result) => console.log(JSON.stringify(result, null, 2)))
    .catch((error) => { console.error(safeCode(error)); process.exitCode = 1; });
}
