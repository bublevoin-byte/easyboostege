// Presentation for existing Grammar input items. An archived v3 two-gap item
// still accepts its original phrase, but must show exactly what to enter.
function grammarInputPresentation(question) {
  if (question.answerFormat === 'sentence') {
    return {
      kind: 'sentence',
      displayPrompt: question.s,
      instruction: question.responseInstruction,
      inputLabel: 'Вопрос целиком',
    };
  }
  const parts = String(question.s).split('_____');
  if (parts.length === 3) {
    const subject = parts[1].trim();
    const after = parts[2].replace(/\([A-Z ]+\)/u, '').replace(/^[ \t]+/u, ' ');
    return {
      kind: 'legacy-phrase',
      displayPrompt: `${parts[0]}_____${after}`,
      instruction: `Впиши начало вопроса целиком, включая «${subject}»; используй ${question.b}`,
      inputLabel: 'Начало вопроса (несколько слов)',
    };
  }
  return {
    kind: 'word-form',
    displayPrompt: question.s,
    instruction: 'Впиши форму слова',
    inputLabel: `Форма слова ${question.b}`,
  };
}

function grammarInputExampleParts(question, right) {
  if (question.answerFormat === 'sentence') return { before: '', answer: right, after: '' };
  const parts = String(question.s).split('_____');
  if (parts.length === 3) {
    return {
      before: parts[0],
      answer: parts[0].trim() ? right : right[0].toUpperCase() + right.slice(1),
      after: parts[2].replace(/\([A-Z ]+\)/u, '').replace(/^[ \t]+/u, ' '),
    };
  }
  return {
    before: parts[0], answer: right,
    after: String(parts[1] || '').replace(/\([A-Z ]+\)/u, ''),
  };
}

export { grammarInputPresentation, grammarInputExampleParts };
