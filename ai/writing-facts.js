// Section 10.5: everything a program can decide is decided before the model runs, so the model
// never has to count and cannot get the counting wrong.
//
// Two kinds of results are produced and they must not be confused:
//   * counts   — exact, verifiable facts (words, paragraphs, question sentences);
//   * markers  — evidence found by pattern, never proof of absence (comparisons, problem/solution).
// The prompt presents them under different headings for exactly that reason.

import {
  countEgeWritingWords, egeWritingAssessableText, egeWritingLetterStructure,
  egeWritingPublishedSourceOverlap,
  takeEgeWritingEvaluationFragment,
} from '../shared/ege-writing-text.js';

const THANKS = /\b(?:thanks?(?:\s+(?:a\s+lot|so\s+much|for))?|thank\s+you|(?:great|glad|nice|lovely)\s+to\s+hear)\b/iu;
const CLOSING = /\b(?:hope\s+to\s+hear|write\s+back|see\s+you|take\s+care|looking\s+forward|keep\s+in\s+touch|got\s+to\s+go|have\s+to\s+go)\b/iu;

// These hints locate an ending, not whether its wording/punctuation earns exam credit. Keep
// them separate from shared counting/scope rules: a pattern miss cannot prove an absence.
const SIGN_OFF_HINT = /^(?:(?:with\s+)?(?:best\s+wishes|love)|yours(?:\s+(?:sincerely|faithfully))?|kind\s+regards|regards|all\s+the\s+best|take\s+care|cheers)\s*[,!.]?$/iu;
const SIGNATURE_HINT = /^[\p{L}\p{M}'’-]+(?:\s+[\p{L}\p{M}'’-]+)?\s*[.,]?$/u;

const COMPARISON = [
  /\b\w+er\s+than\b/iu,
  /\b(?:more|less|fewer|higher|lower|greater|smaller)\b/iu,
  /\b(?:twice|three\s+times|half)\s+as\b/iu,
  /\bcompared\s+(?:to|with)\b/iu,
  /\b(?:whereas|while)\b/iu,
  /\bas\s+\w+\s+as\b/iu,
  /\bthe\s+(?:most|least|highest|lowest)\b/iu,
];

const PROBLEM = /\b(?:problem|issue|challenge|drawback|disadvantage|difficulty|risk|concern)\b/iu;
const SOLUTION = /\b(?:solution|solve|resolve|a\s+way\s+(?:to|out)|one\s+way|could\s+be|should\s+be|recommend|suggest|advise|help\s+to)\b/iu;

export function countWords(text, context) {
  return countEgeWritingWords(text, context);
}

// Uses the same official token boundary as countWords while retaining the student's source text
// and applying the task-specific question/sentence cutoff from FIPI Appendix 3.
export function takeFirstWords(text, limit, taskType = null, assignment = null) {
  return takeEgeWritingEvaluationFragment(text, { limit, taskType, assignment });
}

// Two shapes are possible: real blank-line paragraphs, or a single block with line breaks.
// Both are reported, because a contenteditable editor produces either depending on the student.
export function countBlocks(text) {
  const value = String(text ?? '').trim();
  if (!value) return { paragraphs: 0, lines: 0 };
  const paragraphs = value.split(/\n\s*\n/u).map((block) => block.trim()).filter(Boolean);
  const lines = value.split(/\n/u).map((line) => line.trim()).filter(Boolean);
  return { paragraphs: paragraphs.length, lines: lines.length };
}

// A run of terminal punctuation closes one sentence, so "Really?!?" counts once.
export function countQuestionSentences(text) {
  const runs = String(text ?? '').match(/[?!]+/gu) || [];
  return runs.filter((run) => run.includes('?')).length;
}

export function findLetterParts(text, { tolerantStructure = true } = {}) {
  const value = String(text ?? '');
  const structure = egeWritingLetterStructure(value);
  let { signOff, signature } = structure;
  if (tolerantStructure) {
    const lines = egeWritingAssessableText(value, { taskType: 'writing_37' })
      .split(/\n/u).map((line) => line.trim()).filter(Boolean);
    const signOffIndex = lines.findIndex((line) => SIGN_OFF_HINT.test(line));
    signOff = signOffIndex !== -1;
    signature = signOff && signOffIndex < lines.length - 1 && SIGNATURE_HINT.test(lines.at(-1));
  }
  return {
    greeting: structure.greeting,
    thanks: THANKS.test(value),
    closing: CLOSING.test(value),
    signOff,
    signature,
  };
}

export function findTableFigures(text, rows) {
  const value = String(text ?? '');
  const numbers = new Set((value.match(/\d{1,3}(?=\s*%|\s*per\s*cent)/giu) || []).map(Number));
  const used = [];
  const missing = [];
  for (const row of rows || []) {
    (numbers.has(row.percent) ? used : missing).push(row.percent);
  }
  return { used, missing, mentionedFigures: [...numbers].sort((first, second) => first - second) };
}

export function findComparisons(text) {
  const value = String(text ?? '');
  return COMPARISON.filter((pattern) => pattern.test(value)).length;
}

export function findProblemAndSolution(text) {
  const value = String(text ?? '');
  return { problem: PROBLEM.test(value), solution: SOLUTION.test(value) };
}

export function analyzeWriting(input, options) {
  const answer = String(input?.answer ?? '');
  const assessableAnswer = input?.taskType === 'writing_37'
    ? egeWritingAssessableText(answer, { taskType: input.taskType }) : answer;
  const blocks = countBlocks(assessableAnswer);
  const facts = {
    words: countWords(answer, { taskType: input?.taskType, assignment: input?.assignment }),
    paragraphs: blocks.paragraphs,
    lines: blocks.lines,
    questionSentences: countQuestionSentences(assessableAnswer),
  };
  if (input?.taskType === 'writing_37') {
    return { ...facts, letterParts: findLetterParts(assessableAnswer, options) };
  }
  return {
    ...facts,
    tableFigures: findTableFigures(answer, input?.assignment?.rows),
    comparisonMarkers: findComparisons(answer),
    problemAndSolution: findProblemAndSolution(answer),
    publishedSourceOverlap: egeWritingPublishedSourceOverlap(answer, input?.assignment),
  };
}

// Rendered into the prompt. Counts are stated as verified; markers are stated as hints, because a
// pattern can prove that something is present but never that it is absent.
export function describeFacts(facts, taskType, { tolerantStructure = true } = {}) {
  const verified = [
    `слов: ${facts.words}`,
    `абзацев: ${facts.paragraphs}`,
    `непустых строк: ${facts.lines}`,
    `вопросительных предложений: ${facts.questionSentences}`,
  ];
  const hints = [];

  if (taskType === 'writing_37') {
    const parts = facts.letterParts;
    if (tolerantStructure) {
      hints.push(`обращение на первой строке: ${parts.greeting ? 'найдено' : 'не распознано'}`);
      hints.push(`завершающая фраза на отдельной строке: ${parts.signOff ? 'найдено' : 'не распознано'}`);
      hints.push(`подпись после завершающей фразы: ${parts.signature ? 'найдено' : 'не распознано'}`);
    } else {
      verified.push(`обращение на первой строке: ${parts.greeting ? 'есть' : 'нет'}`);
      verified.push(`завершающая фраза на отдельной строке: ${parts.signOff ? 'есть' : 'нет'}`);
      verified.push(`подпись после завершающей фразы: ${parts.signature ? 'есть' : 'нет'}`);
    }
    hints.push(`благодарность за письмо: ${parts.thanks ? 'найдена' : 'не найдена'}`);
    hints.push(`объяснение окончания письма: ${parts.closing ? 'найдено' : 'не найдено'}`);
    if (tolerantStructure) hints.push('нераспознанная форма не подтверждает отсутствие элемента; наличие не подтверждает правильность оформления: проверь формулировку, пунктуацию и соответствие заданию по тексту');
  } else {
    const figures = facts.tableFigures;
    verified.push(`числа из таблицы использованы: ${figures.used.length ? figures.used.map((value) => value + '%').join(', ') : 'нет'}`);
    verified.push(`числа из таблицы не упомянуты: ${figures.missing.length ? figures.missing.map((value) => value + '%').join(', ') : 'нет'}`);
    verified.push(`точных совпадений с опубликованным источником блоками от 10 слов: ${facts.publishedSourceOverlap.matchedWords} из ${facts.publishedSourceOverlap.totalWords} слов`);
    hints.push(`маркеров сравнения: ${facts.comparisonMarkers}`);
    hints.push(`упоминание проблемы: ${facts.problemAndSolution.problem ? 'найдено' : 'не найдено'}`);
    hints.push(`упоминание решения: ${facts.problemAndSolution.solution ? 'найдено' : 'не найдено'}`);
  }

  return [
    `Проверено программно, это точные значения, не пересчитывай их: ${verified.join('; ')}.`,
    `Найдено по ключевым словам, это подсказка, а не доказательство — проверь по тексту: ${hints.join('; ')}.`,
  ].join('\n');
}
