import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildSpeakingEstimatePrompt, parseSpeakingEstimateFacts, publicSpeakingEstimateReview } from '../ai/speaking-estimate.js';
import { buildRepairRequest } from '../ai/format-repair.js';
import { sanitizeStudentText } from '../validation/student-text.js';

const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/speaking-estimate-ambiguous-real-20260922.json', import.meta.url), 'utf8'));
test('real Hobbies fixture is unchanged by the actual API sanitizer, including its repeated tokens', () => {
  assert.equal(sanitizeStudentText(fixture.input.transcript), fixture.input.transcript);
  for (const item of fixture.input.itemTranscripts) assert.equal(sanitizeStudentText(item.transcript), item.transcript);
  assert.ok(fixture.input.transcript.includes('I’ve'));
  assert.ok(fixture.input.transcript.includes('…'));
});

test('repeated tiny quotes with inaccurate offsets remain invalid, unique exact context makes the same facts usable', () => {
  let failure;
  try { parseSpeakingEstimateFacts(fixture.raw, fixture.input); } catch (error) { failure = error; }
  assert.equal(failure?.code, 'AI_RESPONSE_INVALID');
  assert.equal(failure?.speakingEstimateRepairContext, 'grounding');
  const prompt = buildSpeakingEstimatePrompt(fixture.input);
  const repair = buildRepairRequest(prompt.user, fixture.raw, failure);
  assert.match(prompt.system, /UNIQUE/u);
  assert.match(repair, /УНИКАЛЬНУЮ/u);
  assert.match(repair, /грамматическим контекстом/u);

  const facts = JSON.parse(fixture.raw);
  const exactContext = { 'show-sva': 'The first photo show us',
    'indoor-form': 'can be done indoor', 'it-help': 'it help to plant' };
  for (const event of facts.languageErrors) {
    if (exactContext[event.id]) event.quote = exactContext[event.id];
  }
  const parsed = parseSpeakingEstimateFacts(JSON.stringify(facts), fixture.input);
  const review = publicSpeakingEstimateReview(fixture.input, parsed);
  assert.equal(review.status, 'estimated');
  assert.equal(review.got, review.criteria.reduce((sum, value) => sum + value.score, 0));
  for (const event of parsed.languageErrors) assert.equal(fixture.input.transcript.slice(event.start, event.end), event.quote);
  facts.languageErrors.find((event) => event.id === 'show-sva').quote = 'The first photo magically shows us';
  assert.throws(() => parseSpeakingEstimateFacts(JSON.stringify(facts), fixture.input), { code: 'AI_RESPONSE_INVALID' });
});
