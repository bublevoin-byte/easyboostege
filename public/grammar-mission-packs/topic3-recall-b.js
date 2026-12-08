import { TOPIC3_CATALOG_VERSION, TOPIC3_OBJECTIVE } from './topic3-learning.js';

// Editorial reserve: each form is complete, but remains unavailable until independent review.
const review = { machine: 'passed', independentLanguage: 'pending', status: 'draft', reviewedRevision: null };
const instruction = ' Используй только Past Simple или Present Perfect Simple.';
function item(id, kind, intention, content) {
  return {
    itemId: `g3.recall.b.${id}`, itemRevision: 2, familyId: `g3.family.recall.b.${id}`,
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

export const topic3RecallBItems = [
  input('a_tunnel', 'finished_past', 'Шахтёры запечатали аварийный туннель после обвала 1983 года; это запись об операции.',
    'The miners ', ' the damaged tunnel in 1983, after the collapse.', 'SEAL', ['sealed', 'did seal'],
    ['Операция относится к завершённому прошлому.', 'In 1983 задаёт конкретный прошлый год.', 'Впиши sealed.']),
  input('a_quarry', 'up_to_present', 'Жители выступают против проекта карьера с момента его объявления и по-прежнему против.',
    'The residents ', ' the quarry proposal since it was announced; they still oppose it.', 'OPPOSE',
    ['have opposed'], ['Несогласие жителей сохраняется сейчас.', 'Since it was announced и still oppose it оставляют период открытым.', 'Впиши have opposed.']),
  correction('a_summit', 'finished_past', 'Экспедиция не достигла вершины 8 июля 1953 года; исправь форму в дневнике.',
    'The crew has not reached the summit on 8 July 1953.',
    ['The crew did not reach the summit on 8 July 1953.', "The crew didn't reach the summit on 8 July 1953."],
    ['Отрицание о конкретном прошедшем дне строится с did not.', '8 July 1953 — завершённая дата.', 'Замени has not reached на did not reach.']),

  input('b_scene', 'finished_past', 'Режиссёр вырезал сцену в 1997 году, до выхода фильма.',
    'The director ', ' the scene in 1997, before the film’s release.', 'CUT', ['cut', 'did cut'],
    ['Монтаж состоялся в конкретном завершённом году.', 'In 1997 датирует само вырезание сцены.', 'Впиши cut.']),
  input('b_harness', 'up_to_present', 'Новая страховочная система защищает рабочих с открытия подъёмника и используется сейчас.',
    'The safety harness ', ' workers since the lift opened; workers still use it.', 'PROTECT',
    ['has protected'], ['Защита продолжается.', 'Since the lift opened и still use it связывают период с настоящим.', 'Впиши has protected.']),
  correction('b_fair', 'up_to_present', 'Школа ежегодно проводит ярмарку с переезда в новое здание; она проводится и сейчас.',
    'The school held an annual fair since it moved to this building; it still holds one each year.',
    ['The school has held an annual fair since it moved to this building; it still holds one each year.',
      "The school's held an annual fair since it moved to this building; it still holds one each year."],
    ['Повторяющееся событие продолжается до настоящего.', 'Since it moved и still holds one оставляют период открытым.', 'Замени held на has held.']),

  input('c_emblem', 'finished_past', 'Городской совет выбрал новую эмблему в 1988 году; речь о решении из протокола.',
    'The council ', ' a new emblem in 1988.', 'CHOOSE', ['chose', 'did choose'],
    ['Решение датировано завершённым годом.', 'In 1988 ограничивает выбор прошлым.', 'Впиши chose.']),
  input('c_reef', 'up_to_present', 'После восстановления риф служит убежищем для рыб и до сих пор им остаётся.',
    'The reef ', ' small fish since its restoration; it still shelters them.', 'SHELTER',
    ['has sheltered'], ['Экологическая роль рифа продолжается.', 'Since its restoration и still shelters them задают открытый период.', 'Впиши has sheltered.']),
  correction('c_lake', 'finished_past', 'Озеро полностью замёрзло 11 января 2005 года; исправь запись наблюдателя.',
    'The lake has frozen completely on 11 January 2005.',
    ['The lake froze completely on 11 January 2005.', 'The lake did freeze completely on 11 January 2005.'],
    ['Наблюдение относится к конкретному прошлому дню.', '11 January 2005 — завершённая дата.', 'Замени has frozen на froze.']),

  input('d_prototype', 'finished_past', 'Фабрика испытала прототип устройства в 1973 году, согласно архивному отчёту.',
    'The factory ', ' the prototype in 1973.', 'TEST', ['tested', 'did test'],
    ['Испытание произошло в завершённом году.', 'In 1973 помещает событие в прошлое.', 'Впиши tested.']),
  input('d_artist', 'up_to_present', 'Художница отдаёт доход от продаж на приют с первой выставки и продолжает это делать.',
    'The artist ', ' her sale proceeds to the refuge since her first exhibition; she still does.', 'DONATE',
    ['has donated'], ['Пожертвования продолжаются.', 'Since her first exhibition и still does обозначают период до настоящего.', 'Впиши has donated.']),
  correction('d_archive', 'up_to_present', 'После оцифровки архив не потерял ни одного файла; все файлы на месте и сейчас.',
    'The archive lost no files since digitisation; every file is still there.',
    ['The archive has lost no files since digitisation; every file is still there.',
      "The archive's lost no files since digitisation; every file is still there."],
    ['Отсутствие потерь охватывает время до настоящего.', 'Since digitisation и every file is still there оставляют период открытым.', 'Замени lost на has lost.']),

  input('e_whale', 'finished_past', 'Рыбаки спасли выбросившегося на берег кита 4 мая 2003 года.',
    'The fishermen ', ' the stranded whale on 4 May 2003.', 'RESCUE', ['rescued', 'did rescue'],
    ['Спасение произошло в завершённый день.', '4 May 2003 — конкретная дата в прошлом.', 'Впиши rescued.']),
  input('e_beekeeper', 'up_to_present', 'Пчеловод держит матку в отдельном улье с обнаружения болезни; она всё ещё там.',
    'The beekeeper ', ' the queen in a separate hive since the disease was found; she is still there.', 'KEEP',
    ['has kept'], ['Раздельное содержание продолжается.', 'Since the disease was found и still there охватывают период до сейчас.', 'Впиши has kept.']),
  correction('e_claim', 'finished_past', 'Математик опроверг утверждение в 1850 году; исправь форму в исторической справке.',
    'The mathematician has disproved the claim in 1850.',
    ['The mathematician disproved the claim in 1850.', 'The mathematician did disprove the claim in 1850.'],
    ['Опровержение датировано конкретным прошлым годом.', 'In 1850 ограничивает действие прошлым.', 'Замени has disproved на disproved.']),
];

function recallForm(index, mode) { return {
  formId: `g3.form.recall.b.${mode === 'maintenance' ? 'maintenance.' : ''}${'abcde'[index]}`,
  formRevision: mode === 'delayed' ? 2 : 1,
  catalogVersion: TOPIC3_CATALOG_VERSION,
  objectiveRef: { objectiveId: TOPIC3_OBJECTIVE.objectiveId, objectiveRevision: 1 },
  mode, checkpointKind: mode, review: { ...review },
  roleAssignments: topic3RecallBItems.slice(index * 3, index * 3 + 3).map((entry, order) => ({
    itemRef: { catalogVersion: TOPIC3_CATALOG_VERSION, itemId: entry.itemId,
      itemRevision: entry.itemRevision }, familyId: entry.familyId, role: mode, order,
  })),
}; }

export const topic3RecallBForms = [0, 1, 2, 3, 4].map((index) => recallForm(index, 'delayed'));
export const topic3RecallBMaintenanceForms = [0, 1, 2, 3, 4]
  .map((index) => recallForm(index, 'maintenance'));
