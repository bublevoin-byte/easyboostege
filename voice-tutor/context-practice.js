import crypto from 'node:crypto';
import { normalizeTutorAnswer } from './state-machine.js';

function seed(value) {
  let result = 0;
  for (const character of String(value)) result = (Math.imul(result, 31) + character.codePointAt(0)) >>> 0;
  return result;
}

function normalized(value) { return normalizeTutorAnswer(value); }

export function contextPracticeKind(definition) {
  return definition.origin?.kind || definition.practiceKind
    || (definition.skillId === 'ege.reading.gist' ? 'task10'
      : definition.skillId === 'ege.reading.detail' ? 'task12_18' : 'evidence');
}

function sourceKey(definition) {
  return definition.sourceSetId || definition.origin?.setId || '';
}

function renderChoice(definition, target, suffix) {
  const source = String(definition.practiceContext || definition.evidence || '').trim();
  const options = definition.options?.map(String);
  const answer = Number(definition.answer);
  if (!source || !Array.isArray(options) || options.length < 2
    || !Number.isInteger(answer) || answer < 0 || answer >= options.length
    || new Set(options.map(normalized)).size !== options.length) {
    throw new Error('VOICE_TUTOR_CONTEXT_PRACTICE_INVALID');
  }
  const identity = `${target.id}:${definition.id}:${definition.revision || 1}:${suffix}`;
  const title = suffix === 'micro' ? 'Вернёмся к твоему вопросу.' : 'Другой пример с тем же умением.';
  const label = definition.module === 'listening' ? 'Транскрипт' : 'Текст';
  const lead = `${title} ${label}: «${source}» ${definition.prompt} `;
  const tail = ' Ответь одной латинской буквой варианта или его точным текстом.';
  function render(selected) {
    const offset = seed(identity) % selected.length;
    const ordered = [...selected.slice(offset), ...selected.slice(0, offset)];
    return {
      ordered,
      prompt: `${lead}${ordered.map((item, index) => `${'ABCDEFGH'[index]} — ${item}`).join('; ')}.${tail}`,
    };
  }
  let result = render(options);
  if (result.prompt.length > 1_000) {
    // Keep complete source text and complete authored options. Reduce the choice
    // count instead of truncating evidence or changing an answer's meaning.
    result = render([options[answer], ...options.filter((_, index) => index !== answer).slice(0, 2)]);
  }
  if (result.prompt.length > 1_000 || result.ordered.length > 8) {
    throw new Error('VOICE_TUTOR_CONTEXT_PRACTICE_TOO_LARGE');
  }
  const letter = 'abcdefgh'[result.ordered.indexOf(options[answer])];
  return Object.freeze({
    id: `context-check.${target.module}.${crypto.createHash('sha256').update(identity).digest('hex').slice(0, 24)}.${suffix}.v2`,
    source_item_id: definition.id,
    source_item_revision: definition.revision || 1,
    skillId: target.skillId,
    prompt: result.prompt,
    answers: Object.freeze([letter, `вариант ${letter}`, options[answer]]),
  });
}

export function buildContextPractice(target, pool) {
  const source = sourceKey(target);
  const kind = contextPracticeKind(target);
  const peers = pool.filter((candidate) => candidate.module === target.module
    && candidate.skillId === target.skillId && contextPracticeKind(candidate) === kind
    && candidate.id !== target.id && (!source || sourceKey(candidate) !== source));
  const unique = [...new Map(peers.map((candidate) => [candidate.id, candidate])).values()];
  if (unique.length < 3) throw new Error('VOICE_TUTOR_CONTEXT_ANALOGS_UNAVAILABLE');
  const offset = seed(target.id) % unique.length;
  const ordered = [...unique.slice(offset), ...unique.slice(0, offset)];
  // A source set can contain near-identical items. Prefer a new source set for
  // every stage, then fill from distinct items only if that pool is smaller.
  const selected = [];
  const usedSources = new Set();
  for (const candidate of ordered) {
    const key = sourceKey(candidate);
    if (key && usedSources.has(key)) continue;
    selected.push(candidate);
    if (key) usedSources.add(key);
    if (selected.length === 3) break;
  }
  for (const candidate of ordered) {
    if (selected.length === 3) break;
    if (!selected.some((item) => item.id === candidate.id)) selected.push(candidate);
  }
  return Object.freeze({
    microCheck: renderChoice(target, target, 'micro'),
    transferTask: renderChoice(selected[0], target, 'transfer'),
    recoveryTasks: Object.freeze({
      day1: renderChoice(selected[1], target, 'day1'),
      day7: renderChoice(selected[2], target, 'day7'),
    }),
  });
}
