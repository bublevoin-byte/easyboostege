import { TOPIC3_CATALOG_VERSION, TOPIC3_OBJECTIVE } from './topic3-learning.js';

// Editorial draft: five delayed forms, with new situations and no worked answer at issue time.
const review = { machine: 'passed', independentLanguage: 'pending', status: 'draft', reviewedRevision: null };
const instruction = ' Используй только Past Simple или Present Perfect Simple.';
function item(id, kind, intention, content) {
  return {
    itemId: `g3.recall.a.${id}`, itemRevision: 2, familyId: `g3.family.recall.a.${id}`,
    objectiveId: TOPIC3_OBJECTIVE.objectiveId, topicId: 3, roleEligibility: ['delayed', 'maintenance'],
    taskKind: kind, responseKind: kind === 'input' ? 'slots' : 'sentence',
    expectedIntention: intention, evidenceFacets: ['time_choice', 'verb_group_form'],
    inherentSupport: 'none', knownWrongPatterns: [],
    normalizationPolicy: { terminalPunctuation: 'optional' }, review: { ...review },
    ...content, instructionRu: content.instructionRu + instruction,
  };
}
function input(id, intention, promptRu, beginning, ending, baseWord, answers, explanation) {
  return item(id, 'input', intention, {
    promptRu,
    instructionRu: `Заполни одно поле всей глагольной группой от ${baseWord}. Вводи только слова для пропуска.`,
    contextEn: `${beginning}_____${ending}`, segments: [beginning, ending],
    slots: [{ id: 'verb_group', labelRu: `Вся группа от ${baseWord}`, baseWord, maxLength: 50 }],
    acceptedVariants: answers.map((verb_group) => ({ verb_group })),
    feedbackRu: { principle: explanation[0], contextClue: explanation[1],
      change: explanation[2], workedSentence: `${beginning}${answers[0]}${ending}` },
  });
}
function correction(id, intention, promptRu, source, answers, explanation) {
  return item(id, 'correction', intention, {
    promptRu, instructionRu: 'Перепиши всё предложение целиком, заменив только неверную глагольную группу.',
    contextEn: source, acceptedVariants: answers,
    feedbackRu: { principle: explanation[0], contextClue: explanation[1],
      change: explanation[2], workedSentence: answers[0] },
  });
}

export const topic3RecallAItems = [
  input('a_comet', 'finished_past', 'Наблюдатель впервые заметил комету в 1986 году; речь об этой записи в журнале.',
    'The observer ', ' the comet in 1986.', 'SPOT', ['spotted', 'did spot'],
    ['Событие датировано завершённым годом.', 'In 1986 обозначает конкретный момент прошлого.', 'Нужна форма spotted.']),
  input('a_ambulance', 'up_to_present', 'Благотворительный фонд владеет машиной скорой помощи с 2018 года и владеет ею сейчас.',
    'The charity ', ' the ambulance since 2018; it still owns it.', 'OWN', ['has owned'],
    ['Владение длится до настоящего момента.', 'Since 2018 и still owns it оставляют период открытым.', 'Нужна группа has owned.']),
  correction('a_treaty', 'finished_past', 'Мэр подписал договор в 1971 году; исправь форму в архивной подписи.',
    'The mayor has signed the treaty in 1971.',
    ['The mayor signed the treaty in 1971.', 'The mayor did sign the treaty in 1971.'],
    ['Указанный год завершён.', 'In 1971 помещает подписание в конкретное прошлое.', 'Замени has signed на signed.']),

  input('b_eclipse', 'finished_past', 'Полное затмение началось ровно в 14:06 вчера; это запись времени наблюдения.',
    'The total eclipse ', ' at 2:06 p.m. yesterday.', 'BEGIN', ['began', 'did begin'],
    ['Вчерашнее время уже завершилось.', 'Yesterday задаёт конкретный прошлый день.', 'Нужна форма began.']),
  input('b_recipe', 'up_to_present', 'Рецепт включает шафран с момента переработки в 1920 году; ингредиент есть в нём и сейчас.',
    'The recipe ', ' saffron since its 1920 revision; saffron is still listed.', 'INCLUDE', ['has included'],
    ['Состав рецепта сохраняется сейчас.', 'Since its 1920 revision и saffron is still listed описывают открытый период.', 'Нужна группа has included.']),
  correction('b_island', 'up_to_present', 'После эвакуации остров остаётся без жителей и сейчас; исправь временную форму.',
    'The island remained uninhabited since the evacuation; it is still empty.',
    ['The island has remained uninhabited since the evacuation; it is still empty.',
      "The island's remained uninhabited since the evacuation; it is still empty."],
    ['Состояние продолжается до настоящего.', 'Since the evacuation и still empty оставляют период открытым.', 'Замени remained на has remained.']),

  input('c_signal', 'finished_past', 'Радиостанция получила первый сигнал с корабля в 1963 году; год указан в журнале.',
    'The radio station ', ' the ship’s first signal in 1963.', 'RECEIVE', ['received', 'did receive'],
    ['Приём датирован завершённым годом.', 'In 1963 ограничивает событие прошлым.', 'Нужна форма received.']),
  input('c_orchard', 'up_to_present', 'Фруктовый сад даёт яблоки с тех пор, как первые деревья созрели; урожай есть и сейчас.',
    'The orchard ', ' apples since its first trees matured; it still produces them.', 'PRODUCE', ['has produced'],
    ['Урожаи начались в прошлом и продолжаются сейчас.', 'Since its first trees matured и still produces them оставляют период открытым.', 'Нужна группа has produced.']),
  correction('c_balloon', 'finished_past', 'Воздушный шар приземлился 3 апреля 1998 года; исправь запись о полёте.',
    'The balloon has landed on 3 April 1998.',
    ['The balloon landed on 3 April 1998.', 'The balloon did land on 3 April 1998.'],
    ['Точная прошлая дата требует Past Simple.', '3 April 1998 — завершённый день.', 'Замени has landed на landed.']),

  input('d_clock', 'finished_past', 'Шахматные часы сломались во время турнира прошлой весной; турнир окончен.',
    'The chess clock ', ' during the tournament last spring.', 'BREAK', ['broke', 'did break'],
    ['Прошлая весна завершилась.', 'Last spring ограничивает поломку прошлым.', 'Нужна форма broke.']),
  input('d_detector', 'up_to_present', 'Детектор регистрирует космические лучи с момента установки и продолжает их регистрировать.',
    'The detector ', ' cosmic rays since its installation; it still records them.', 'RECORD', ['has recorded'],
    ['Регистрация началась раньше и продолжается сейчас.', 'Since its installation и still records them связывают период с настоящим.', 'Нужна группа has recorded.']),
  correction('d_orbit', 'up_to_present', 'Планета сохраняет одно официальное название с открытия и сейчас; исправь форму.',
    'The planet bore the same official name since its discovery; it still has that name.',
    ['The planet has borne the same official name since its discovery; it still has that name.',
      "The planet's borne the same official name since its discovery; it still has that name."],
    ['Название сохраняется до настоящего.', 'Since its discovery и still has that name задают открытый период.', 'Замени bore на has borne.']),

  input('e_rocket', 'finished_past', 'Ракета стартовала 20 августа 1977 года; это дата из записи запуска.',
    'The rocket ', ' on 20 August 1977.', 'LAUNCH', ['launched', 'did launch'],
    ['Запуск произошёл в завершённый день.', '20 August 1977 — точная прошлая дата.', 'Нужна форма launched.']),
  input('e_hospital', 'up_to_present', 'У больницы нет томографа с момента поломки прежнего аппарата; нового до сих пор нет.',
    'The hospital ', ' an MRI scanner since the old one broke; it still has none.', 'LACK', ['has lacked'],
    ['Отсутствие аппарата продолжается.', 'Since the old one broke и still has none оставляют период открытым.', 'Нужна группа has lacked.']),
  correction('e_volcano', 'finished_past', 'Вулкан извергался в 1902 году; исправь форму в хронике.',
    'The volcano has erupted in 1902.',
    ['The volcano erupted in 1902.', 'The volcano did erupt in 1902.'],
    ['Назван конкретный завершённый год.', 'In 1902 ограничивает событие прошлым.', 'Замени has erupted на erupted.']),
];

function recallForm(index, mode) { return {
  formId: `g3.form.recall.a.${mode === 'maintenance' ? 'maintenance.' : ''}${'abcde'[index]}`,
  formRevision: mode === 'delayed' ? 2 : 1,
  catalogVersion: TOPIC3_CATALOG_VERSION,
  objectiveRef: { objectiveId: TOPIC3_OBJECTIVE.objectiveId, objectiveRevision: 1 },
  mode, checkpointKind: mode, review: { ...review },
  roleAssignments: topic3RecallAItems.slice(index * 3, index * 3 + 3).map((entry, order) => ({
    itemRef: { catalogVersion: TOPIC3_CATALOG_VERSION, itemId: entry.itemId,
      itemRevision: entry.itemRevision }, familyId: entry.familyId, role: mode, order,
  })),
}; }

export const topic3RecallAForms = [0, 1, 2, 3, 4].map((index) => recallForm(index, 'delayed'));
export const topic3RecallAMaintenanceForms = [0, 1, 2, 3, 4]
  .map((index) => recallForm(index, 'maintenance'));
