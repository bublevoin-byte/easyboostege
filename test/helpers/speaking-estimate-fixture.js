// Synthetic semantic fixtures for transport/scoring tests, not an expert-labelled corpus.
export function speakingEstimateFactsFixture(input) {
  const common = { transcriptReliable: true, uncertainties: [], strengths: ['Ответ относится к теме задания.'] };
  if (input.taskType === 2) return { ...common, items: input.itemTranscripts.map((item) => ({
    index: item.index, relevance: 'full', evidence: item.transcript, issues: [],
    directQuestion: true, communicationClear: true,
  })) };
  if (input.taskType === 3) return { ...common, items: input.itemTranscripts.map((item) => ({
    index: item.index, relevance: 'full', evidence: item.transcript, issues: [],
    complete: true, communicativelyAppropriate: true,
    meaningfulPhrases: item.transcript.match(/[^.!?]+[.!?]?/gu).map((part) => part.trim()).filter(Boolean),
    elementaryLanguageError: false,
  })) };
  const meaningfulPhrases = input.transcript.match(/[^.!?]+[.!?]?/gu).map((part) => part.trim()).filter(Boolean);
  return { ...common, meaningfulPhrases, wordList: false,
    introduction: { present: true, evidence: meaningfulPhrases[0] },
    conclusion: { present: true, evidence: meaningfulPhrases.at(-1) },
    contentAspects: Array.from({ length: 4 }, (_, index) => ({ index: index + 1, status: 'full',
      evidence: meaningfulPhrases[index + 1] || meaningfulPhrases[0],
      explanation: 'Пункт раскрыт.', suggestion: '' })),
    organizationErrors: [], languageErrors: [],
  };
}
