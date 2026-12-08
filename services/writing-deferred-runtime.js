import {
  parseAndValidateWritingReview, prepareWritingEvaluation, RELEASED_WRITING_PROMPT_VERSION,
} from '../ai/writing.js';
import { buildRepairRequest, isFormatFailure } from '../ai/format-repair.js';
import { AUTOMATIC_ASSESSMENT_PUBLIC_CONTRACT } from '../shared/automatic-assessment-contract.js';
import { reviewVoiceTutorCriterionChoices } from '../voice-tutor/capsule.js';
import { createWritingDeferredSlice } from '../writing-deferred/worker.mjs';
import { acquireWritingDeferredProviderPermit } from '../ai/provider-client.js';

const issue = code => Object.assign(new Error(code), { code });
export function writingDeferredRequestBody(evaluation, input, model = 'grok-4.5') {
  if (input?.taskType !== 'writing_37' || !['grok-4.5', 'grok-4.7'].includes(model)
    || typeof evaluation?.prompt?.system !== 'string' || typeof evaluation?.prompt?.user !== 'string') {
    throw issue('WRITING_DEFERRED_PROFILE_UNSUPPORTED');
  }
  return {
    model, temperature: 0.3, max_tokens: 1800,
    messages: [...(evaluation.prompt.system ? [{ role: 'system', content: evaluation.prompt.system }] : []),
      { role: 'user', content: evaluation.prompt.user }],
  };
}

export function parseDeferredWritingReview(content, input, promptVersion) {
  if (promptVersion !== RELEASED_WRITING_PROMPT_VERSION
    || input?.taskType !== 'writing_37') throw issue('WRITING_DEFERRED_PROMPT_VERSION_UNSUPPORTED');
  return parseAndValidateWritingReview(content, input, { promptVersion });
}

export function deferredWritingResponseSnapshot(review, phase) {
  const input = phase.input_snapshot;
  // Revalidate against the immutable saved letter, never a bank lookup or today's assignment.
  parseDeferredWritingReview(JSON.stringify(review), input, phase.prompt_version);
  const attemptId = Number(phase.attempt_id);
  if (!Number.isSafeInteger(attemptId) || attemptId < 1) throw issue('WRITING_DEFERRED_ATTEMPT_INVALID');
  return writingResponseSnapshot({ review, provider: phase.provider, attemptId,
    evaluationScope: prepareWritingEvaluation(input).scope });
}

export function writingResponseSnapshot({ review, provider, attemptId, evaluationScope }) {
  return {
    contractVersion: 'writing-evaluation-response-v1', review, provider, attemptId,
    voiceTutor: { source: 'writing', attemptId, revision: 1,
      criterionChoices: reviewVoiceTutorCriterionChoices(review) },
    assessment: AUTOMATIC_ASSESSMENT_PUBLIC_CONTRACT,
    evaluationScope,
  };
}

export function deferredWritingRepairRequest(phase) {
  const error = issue(phase.parser_error_code);
  if (phase.phase !== 'primary' || phase.state !== 'parse_invalid' || !isFormatFailure(error)) {
    throw issue('WRITING_DEFERRED_REPAIR_NOT_READY');
  }
  let body, envelope;
  try { body = JSON.parse(phase.request_body); } catch { throw issue('AI_RESPONSE_INVALID_SCHEMA'); }
  try { envelope = JSON.parse(phase.raw_result); } catch { throw issue('AI_RESPONSE_INVALID_JSON'); }
  if (!body || typeof body !== 'object' || !Array.isArray(body.messages)) throw issue('AI_RESPONSE_INVALID_SCHEMA');
  const content = envelope?.choices?.[0]?.message?.content;
  const last = body.messages.at(-1);
  if (typeof content !== 'string' || last?.role !== 'user' || typeof last.content !== 'string') {
    throw issue('AI_RESPONSE_INVALID_JSON');
  }
  return { ...body, messages: [...body.messages.slice(0, -1),
    { ...last, content: buildRepairRequest(last.content, content, error) }] };
}

export function createWritingDeferredRuntime({ enabled = false, repository = null, transport = null,
  model = 'grok-4.5', acquirePermit = acquireWritingDeferredProviderPermit } = {}) {
  if (typeof enabled !== 'boolean' || typeof acquirePermit !== 'function') throw issue('WRITING_DEFERRED_CONFIGURATION_INVALID');
  if (enabled && repository?.kind !== 'postgresql') throw issue('WRITING_DEFERRED_STORAGE_UNSUPPORTED');
  if (!repository) return { enabled: false, worker: null, start() {}, async restoreKnownPermits() {}, async stop() {} };
  if (!transport && enabled) throw issue('AI_NOT_CONFIGURED');
  const allowRetrieval = Boolean(transport);
  const localOnlyTransport = { async create() { throw issue('AI_NOT_CONFIGURED'); }, async retrieve() { throw issue('AI_NOT_CONFIGURED'); } };
  const { worker } = createWritingDeferredSlice({ enabled, drainExisting: true, repository, transport: transport || localOnlyTransport,
    allowRetrieval,
    parseReview: parseDeferredWritingReview, responseSnapshot: deferredWritingResponseSnapshot,
    prepareRepair: deferredWritingRepairRequest, acquirePermit, attemptClaimHooksWired: true });
  let accepting = enabled;
  return {
    get enabled() { return accepting; }, worker, drainUnavailable: !allowRetrieval,
    prepare(evaluation, input) { if (!accepting) throw issue('WRITING_DEFERRED_DISABLED');
      return writingDeferredRequestBody(evaluation, input, model); },
    start(options) { return worker.start(options); },
    async restoreKnownPermits(limit) { return await worker.restoreKnownPermits(limit); },
    async stop() { accepting = false; worker.allowNewDispatch = false; return await worker.stop(); },
  };
}
