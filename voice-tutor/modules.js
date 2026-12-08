export const GRAMMAR_LEXICON_CAPSULE_VERSION = 'grammar-lexicon-v1';
export const READING_LISTENING_CAPSULE_VERSION = 'reading-listening-v2';
export const WRITING_SPEAKING_CAPSULE_VERSION = 'writing-speaking-v1';

const READING_CONTEXT = Object.freeze({
  kind: 'source_excerpt',
  label: 'Фрагмент текста',
  skill: Object.freeze({ id: 'ege.reading.evidence', label: 'Чтение: ответ по фрагменту' }),
  rule: Object.freeze({
    id: 'reading.evidence.v1',
    title: 'Ответ подтверждается конкретным фрагментом',
    example: 'Найди в тексте слова, которые прямо подтверждают выбранный вариант.',
  }),
});

const LISTENING_CONTEXT = Object.freeze({
  kind: 'transcript_segment',
  label: 'Фрагмент транскрипта',
  skill: Object.freeze({ id: 'ege.listening.evidence', label: 'Аудирование: ответ по транскрипту' }),
  rule: Object.freeze({
    id: 'listening.evidence.v1',
    title: 'Ответ подтверждается конкретной репликой',
    example: 'Сопоставь вопрос с точными словами говорящего.',
  }),
});

const MODULES = Object.freeze({
  grammar: Object.freeze({ directError: true, capsuleVersion: GRAMMAR_LEXICON_CAPSULE_VERSION, contextKind: null }),
  vocabulary: Object.freeze({ directError: true, capsuleVersion: GRAMMAR_LEXICON_CAPSULE_VERSION, contextKind: null }),
  reading: Object.freeze({ directError: false, capsuleVersion: READING_LISTENING_CAPSULE_VERSION, contextKind: READING_CONTEXT.kind, context: READING_CONTEXT }),
  listening: Object.freeze({ directError: false, capsuleVersion: READING_LISTENING_CAPSULE_VERSION, contextKind: LISTENING_CONTEXT.kind, context: LISTENING_CONTEXT }),
  writing: Object.freeze({ directError: false, capsuleVersion: WRITING_SPEAKING_CAPSULE_VERSION, contextKind: null }),
  speaking: Object.freeze({ directError: false, capsuleVersion: WRITING_SPEAKING_CAPSULE_VERSION, contextKind: null }),
});

export function voiceTutorModule(module) {
  return MODULES[String(module || '')] || null;
}

export function isDirectVoiceTutorModule(module) {
  return voiceTutorModule(module)?.directError === true;
}

export function isContextVoiceTutorModule(module) {
  const descriptor = voiceTutorModule(module);
  return Boolean(descriptor?.contextKind);
}
