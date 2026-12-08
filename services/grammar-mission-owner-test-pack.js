// Frozen source data for the owner-authorized closed tester release.
// Source pack SHA-256: 7fac090edc1e64da177cdfb923357a21337ece41555f643d996101c2484dd7b5
// Human editorial acceptance remains pending. This file must not track later draft edits.
function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}
const sourceSnapshot = deepFreeze({
  "version": "grammar-mission-pilot-v1",
  "objectives": [
    {
      "objectiveId": "g3.finished_past_vs_present",
      "objectiveRevision": 1,
      "topicId": 3,
      "intentions": [
        "finished_past",
        "up_to_present"
      ],
      "facets": [
        "time_choice",
        "verb_group_form"
      ],
      "requiredCheckpointFacets": [
        "time_choice"
      ],
      "requiredIntentionCoverage": 2
    }
  ],
  "items": [
    {
      "itemId": "g3.learning.w01_saturday_final",
      "itemRevision": 1,
      "familyId": "g3.family.w01_saturday_final",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "worked"
      ],
      "taskKind": "transform",
      "responseKind": "sentence",
      "expectedIntention": "finished_past",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "worked_answer",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "В субботу школьная команда завершила финальный матч. Период уже закончился.",
      "instructionRu": "Разбери готовый пример: ответ уже показан, вводить ничего не нужно.",
      "contextEn": "Our school team won the final on Saturday.",
      "acceptedVariants": [
        "Our school team won the final on Saturday."
      ],
      "feedbackRu": {
        "principle": "Для законченного момента в прошлом используем Past Simple.",
        "contextClue": "On Saturday указывает на конкретный завершённый день.",
        "change": "У win форма прошедшего времени — won.",
        "workedSentence": "Our school team won the final on Saturday."
      }
    },
    {
      "itemId": "g3.learning.w02_hall_just_reopened",
      "itemRevision": 1,
      "familyId": "g3.family.w02_hall_just_reopened",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "worked"
      ],
      "taskKind": "transform",
      "responseKind": "sentence",
      "expectedIntention": "up_to_present",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "worked_answer",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Спортзал только что вновь открылся, и теперь там можно тренироваться.",
      "instructionRu": "Разбери готовый пример: ответ уже показан, вводить ничего не нужно.",
      "contextEn": "The sports hall has just reopened, so we can practise there again.",
      "acceptedVariants": [
        "The sports hall has just reopened, so we can practise there again.",
        "The sports hall's just reopened, so we can practise there again."
      ],
      "feedbackRu": {
        "principle": "Present Perfect Simple здесь связывает недавнее открытие с нынешней возможностью тренироваться.",
        "contextClue": "Just и «теперь можно тренироваться» показывают важный результат сейчас.",
        "change": "Для the sports hall ставим has just reopened.",
        "workedSentence": "The sports hall has just reopened, so we can practise there again."
      }
    },
    {
      "itemId": "g3.learning.w03_last_month_visit",
      "itemRevision": 1,
      "familyId": "g3.family.w03_last_month_visit",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "worked"
      ],
      "taskKind": "transform",
      "responseKind": "sentence",
      "expectedIntention": "finished_past",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "worked_answer",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Класс ездил в музей науки в прошлом месяце; поездка закончилась.",
      "instructionRu": "Разбери готовый пример: ответ уже показан, вводить ничего не нужно.",
      "contextEn": "Our class visited the science museum last month.",
      "acceptedVariants": [
        "Our class visited the science museum last month."
      ],
      "feedbackRu": {
        "principle": "Last month — законченный период, поэтому Past Simple.",
        "contextClue": "Поездка относится к прошлому месяцу.",
        "change": "К visit добавляется -ed: visited.",
        "workedSentence": "Our class visited the science museum last month."
      }
    },
    {
      "itemId": "g3.learning.w04_dance_practice",
      "itemRevision": 1,
      "familyId": "g3.family.w04_dance_practice",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "worked"
      ],
      "taskKind": "transform",
      "responseKind": "sentence",
      "expectedIntention": "up_to_present",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "worked_answer",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Лея начала ходить на танцы в январе и с тех пор бывает на занятии каждый четверг.",
      "instructionRu": "Разбери готовый пример: ответ уже показан, вводить ничего не нужно.",
      "contextEn": "Leah has attended dance practice every Thursday since January.",
      "acceptedVariants": [
        "Leah has attended dance practice every Thursday since January.",
        "Leah's attended dance practice every Thursday since January."
      ],
      "feedbackRu": {
        "principle": "Present Perfect Simple здесь охватывает повторяющиеся занятия от января до сих пор.",
        "contextClue": "Every Thursday показывает повторение, а since January — его начало.",
        "change": "После Leah ставим has attended.",
        "workedSentence": "Leah has attended dance practice every Thursday since January."
      }
    },
    {
      "itemId": "g3.learning.g01_friday_concert",
      "itemRevision": 1,
      "familyId": "g3.family.g01_friday_concert",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "guided"
      ],
      "taskKind": "choice",
      "responseKind": "choice",
      "expectedIntention": "finished_past",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Концерт был в прошлую пятницу и уже закончился.",
      "instructionRu": "Выбери один вариант для пропуска в полном предложении.",
      "contextEn": "We _____ at the school concert last Friday.",
      "options": [
        {
          "optionId": "sang",
          "textEn": "sang"
        },
        {
          "optionId": "have_sung",
          "textEn": "have sung"
        }
      ],
      "correctOptionId": "sang",
      "acceptedVariants": [
        "sang"
      ],
      "feedbackRu": {
        "principle": "В законченный день last Friday выбираем Past Simple.",
        "contextClue": "Концерт состоялся в конкретную прошлую пятницу.",
        "change": "Прошедшая форма sing — sang.",
        "workedSentence": "We sang at the school concert last Friday."
      }
    },
    {
      "itemId": "g3.learning.g02_podcast_so_far",
      "itemRevision": 1,
      "familyId": "g3.family.g02_podcast_so_far",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "guided"
      ],
      "taskKind": "choice",
      "responseKind": "choice",
      "expectedIntention": "up_to_present",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Подкаст ещё выходит; к этому моменту его редактор записала пять выпусков.",
      "instructionRu": "Выбери один вариант для пропуска в полном предложении.",
      "contextEn": "The podcast editor _____ five episodes so far.",
      "options": [
        {
          "optionId": "recorded",
          "textEn": "recorded"
        },
        {
          "optionId": "has_recorded",
          "textEn": "has recorded"
        }
      ],
      "correctOptionId": "has_recorded",
      "acceptedVariants": [
        "has_recorded"
      ],
      "feedbackRu": {
        "principle": "Здесь считают результат к настоящему моменту продолжающегося проекта.",
        "contextClue": "So far и «подкаст ещё выпускают» задают связь с настоящим.",
        "change": "Для единственного числа the podcast editor: has recorded.",
        "workedSentence": "The podcast editor has recorded five episodes so far."
      }
    },
    {
      "itemId": "g3.learning.g03_holiday_photo",
      "itemRevision": 2,
      "familyId": "g3.family.g03_holiday_photo",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "guided"
      ],
      "taskKind": "input",
      "responseKind": "slots",
      "expectedIntention": "finished_past",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Фотография сделана во время прошлогодних каникул.",
      "instructionRu": "Заполни одно поле формой глагола TAKE. Вводи только слова для пропуска, не всё предложение.",
      "contextEn": "I _____ this photo during last year’s holidays.",
      "segments": [
        "I ",
        " this photo during last year’s holidays."
      ],
      "slots": [
        {
          "id": "verb",
          "labelRu": "Форма TAKE",
          "baseWord": "TAKE",
          "maxLength": 30
        }
      ],
      "acceptedVariants": [
        {
          "verb": "took"
        }
      ],
      "feedbackRu": {
        "principle": "Законченные прошлогодние каникулы требуют Past Simple.",
        "contextClue": "During last year’s holidays отсылает к завершённому периоду.",
        "change": "В поле нужно вписать took.",
        "workedSentence": "I took this photo during last year’s holidays."
      }
    },
    {
      "itemId": "g3.learning.g04_unbeaten_debater",
      "itemRevision": 2,
      "familyId": "g3.family.g04_unbeaten_debater",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "guided"
      ],
      "taskKind": "input",
      "responseKind": "slots",
      "expectedIntention": "up_to_present",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "construction_named",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Рита остаётся капитаном команды дебатов и за всё это время ни разу не проиграла финал.",
      "instructionRu": "Заполни два отдельных поля: полную форму вспомогательного глагола и третью форму LOSE. Не переписывай всё предложение.",
      "contextEn": "Rita _____ never _____ a final since she became debate captain.",
      "segments": [
        "Rita ",
        " never ",
        " a final since she became debate captain."
      ],
      "slots": [
        {
          "id": "aux",
          "labelRu": "Вспомогательный глагол",
          "baseWord": "HAVE",
          "maxLength": 20
        },
        {
          "id": "participle",
          "labelRu": "Третья форма LOSE",
          "baseWord": "LOSE",
          "maxLength": 20
        }
      ],
      "acceptedVariants": [
        {
          "aux": "has",
          "participle": "lost"
        }
      ],
      "feedbackRu": {
        "principle": "Победная серия началась раньше и сохраняется к настоящему моменту.",
        "contextClue": "Рита всё ещё капитан; never относится ко всему периоду с назначения.",
        "change": "Для Rita ставим has never lost.",
        "workedSentence": "Rita has never lost a final since she became debate captain."
      }
    },
    {
      "itemId": "g3.learning.g05_closed_club_period",
      "itemRevision": 1,
      "familyId": "g3.family.g05_closed_club_period",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "guided"
      ],
      "taskKind": "correction",
      "responseKind": "sentence",
      "expectedIntention": "finished_past",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Саша состоял в клубе программирования с сентября по декабрь прошлого года. Этот период закончился.",
      "instructionRu": "Перепиши всё предложение целиком с исправленной формой.",
      "contextEn": "Sasha has been a member of the coding club from September to December last year.",
      "acceptedVariants": [
        "Sasha was a member of the coding club from September to December last year."
      ],
      "feedbackRu": {
        "principle": "Период членства закончился в прошлом году, поэтому здесь Past Simple.",
        "contextClue": "From September to December last year ограничивает состояние прошлым годом.",
        "change": "Замени has been на was.",
        "workedSentence": "Sasha was a member of the coding club from September to December last year."
      }
    },
    {
      "itemId": "g3.learning.g06_still_collecting",
      "itemRevision": 1,
      "familyId": "g3.family.g06_still_collecting",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "guided"
      ],
      "taskKind": "transform",
      "responseKind": "sentence",
      "expectedIntention": "up_to_present",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "construction_named",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Лена начала собирать открытки пять лет назад и продолжает сейчас.",
      "instructionRu": "Составь одно полное английское предложение в Present Perfect Simple (не Continuous): «Лена собирает открытки уже пять лет». Используй имя Lena, глагол collect и for five years.",
      "contextEn": "Lena started collecting postcards five years ago and still collects them.",
      "acceptedVariants": [
        "Lena has collected postcards for five years.",
        "Lena's collected postcards for five years.",
        "For five years, Lena has collected postcards.",
        "For five years, Lena's collected postcards.",
        "For five years Lena has collected postcards.",
        "For five years Lena's collected postcards."
      ],
      "feedbackRu": {
        "principle": "Для действия, начавшегося в прошлом и продолжающегося сейчас, используем Present Perfect Simple.",
        "contextClue": "Она всё ещё собирает открытки; for five years — длительность до настоящего.",
        "change": "После Lena ставим has collected.",
        "workedSentence": "Lena has collected postcards for five years."
      }
    },
    {
      "itemId": "g3.learning.r01_closed_library",
      "itemRevision": 2,
      "familyId": "g3.family.r01_closed_library",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "repair"
      ],
      "taskKind": "input",
      "responseKind": "slots",
      "expectedIntention": "finished_past",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Библиотека закрылась в шесть вечера вчера; этот вечер уже закончился.",
      "instructionRu": "Заполни одно поле формой CLOSE. Вводи только слово для пропуска.",
      "contextEn": "The library _____ at six yesterday.",
      "segments": [
        "The library ",
        " at six yesterday."
      ],
      "slots": [
        {
          "id": "verb",
          "labelRu": "Форма CLOSE",
          "baseWord": "CLOSE",
          "maxLength": 30
        }
      ],
      "acceptedVariants": [
        {
          "verb": "closed"
        }
      ],
      "feedbackRu": {
        "principle": "Yesterday задаёт законченный прошлый день.",
        "contextClue": "Шесть часов вчера — точка в прошлом.",
        "change": "В поле нужна форма closed.",
        "workedSentence": "The library closed at six yesterday."
      }
    },
    {
      "itemId": "g3.learning.r02_volunteer_since_autumn",
      "itemRevision": 1,
      "familyId": "g3.family.r02_volunteer_since_autumn",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "repair"
      ],
      "taskKind": "transform",
      "responseKind": "sentence",
      "expectedIntention": "up_to_present",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "construction_named",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Игорь начал помогать в приюте осенью и до сих пор помогает там.",
      "instructionRu": "Составь одно полное английское предложение в Present Perfect Simple (не Continuous): «Игорь помогает в приюте с осени». Используй Igor, volunteer at the shelter и since autumn.",
      "contextEn": "Igor started volunteering at the shelter in autumn and still volunteers there.",
      "acceptedVariants": [
        "Igor has volunteered at the shelter since autumn.",
        "Igor's volunteered at the shelter since autumn.",
        "Since autumn, Igor has volunteered at the shelter.",
        "Since autumn, Igor's volunteered at the shelter.",
        "Since autumn Igor has volunteered at the shelter.",
        "Since autumn Igor's volunteered at the shelter."
      ],
      "feedbackRu": {
        "principle": "Начало было осенью, но участие продолжается сейчас.",
        "contextClue": "Still и since autumn связывают прошлое с настоящим.",
        "change": "Для Igor ставим has volunteered.",
        "workedSentence": "Igor has volunteered at the shelter since autumn."
      }
    },
    {
      "itemId": "g3.initial.a_ferry_service",
      "itemRevision": 1,
      "familyId": "g3.family.initial.a_ferry_service",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "initial"
      ],
      "taskKind": "choice",
      "responseKind": "choice",
      "expectedIntention": "finished_past",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Паром перестал работать, когда в 2004 году открыли мост.",
      "instructionRu": "Выбери один вариант для пропуска в предложении. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The ferry _____ operating when the bridge opened in 2004.",
      "options": [
        {
          "optionId": "stopped",
          "textEn": "stopped"
        },
        {
          "optionId": "has_stopped",
          "textEn": "has stopped"
        }
      ],
      "correctOptionId": "stopped",
      "acceptedVariants": [
        "stopped"
      ],
      "feedbackRu": {
        "principle": "Для события в конкретном завершённом году подходит Past Simple.",
        "contextClue": "Открытие моста датировано 2004 годом.",
        "change": "Для stop нужна форма stopped.",
        "workedSentence": "The ferry stopped operating when the bridge opened in 2004."
      }
    },
    {
      "itemId": "g3.initial.a_river_level",
      "itemRevision": 1,
      "familyId": "g3.family.initial.a_river_level",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "initial"
      ],
      "taskKind": "input",
      "responseKind": "slots",
      "expectedIntention": "up_to_present",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "С воскресенья уровень реки поднялся на два метра; сегодняшнее измерение показывает эту разницу.",
      "instructionRu": "Заполни одно поле всей глагольной группой от RISE. Вводи только слова для пропуска. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The river level _____ by two metres since Sunday; today’s reading confirms the increase.",
      "segments": [
        "The river level ",
        " by two metres since Sunday; today’s reading confirms the increase."
      ],
      "slots": [
        {
          "id": "verb_group",
          "labelRu": "Вся группа от RISE",
          "baseWord": "RISE",
          "maxLength": 35
        }
      ],
      "acceptedVariants": [
        {
          "verb_group": "has risen"
        }
      ],
      "feedbackRu": {
        "principle": "Изменение измерено от воскресенья до сегодняшнего дня.",
        "contextClue": "Since Sunday и сегодняшнее измерение связывают рост с настоящим.",
        "change": "Для the river level нужна группа has risen.",
        "workedSentence": "The river level has risen by two metres since Sunday; today’s reading confirms the increase."
      }
    },
    {
      "itemId": "g3.initial.a_printing_press",
      "itemRevision": 1,
      "familyId": "g3.family.initial.a_printing_press",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "initial"
      ],
      "taskKind": "correction",
      "responseKind": "sentence",
      "expectedIntention": "finished_past",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Пожар уничтожил типографский станок в 1890 году; исправь форму в записи об этом событии.",
      "instructionRu": "Перепиши всё предложение целиком, заменив только неверную глагольную группу. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "A fire has destroyed the printing press in 1890.",
      "acceptedVariants": [
        "A fire destroyed the printing press in 1890.",
        "A fire did destroy the printing press in 1890."
      ],
      "feedbackRu": {
        "principle": "Названный завершённый год требует Past Simple.",
        "contextClue": "In 1890 помещает пожар в конкретный период прошлого.",
        "change": "Замени has destroyed на destroyed.",
        "workedSentence": "A fire destroyed the printing press in 1890."
      }
    },
    {
      "itemId": "g3.initial.a_jury_witnesses",
      "itemRevision": 1,
      "familyId": "g3.family.initial.a_jury_witnesses",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "initial"
      ],
      "taskKind": "transform",
      "responseKind": "sentence",
      "expectedIntention": "up_to_present",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Суд ещё идёт. С начала процесса присяжные заслушали показания двенадцати свидетелей.",
      "instructionRu": "Напиши одно полное предложение со словами The jury, hear testimony from twelve witnesses и since the trial began. Сохрани эти слова и не добавляй другой текст. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The trial is still in progress, with testimony from twelve witnesses on record.",
      "acceptedVariants": [
        "The jury have heard testimony from twelve witnesses since the trial began.",
        "The jury has heard testimony from twelve witnesses since the trial began.",
        "The jury's heard testimony from twelve witnesses since the trial began.",
        "Since the trial began, the jury have heard testimony from twelve witnesses.",
        "Since the trial began the jury have heard testimony from twelve witnesses.",
        "Since the trial began, the jury has heard testimony from twelve witnesses.",
        "Since the trial began the jury has heard testimony from twelve witnesses.",
        "Since the trial began, the jury's heard testimony from twelve witnesses.",
        "Since the trial began the jury's heard testimony from twelve witnesses."
      ],
      "feedbackRu": {
        "principle": "Показания подсчитаны за период от начала ещё идущего суда до сейчас.",
        "contextClue": "Since the trial began и продолжающийся процесс оставляют период открытым.",
        "change": "Для the jury возможны have heard и has heard.",
        "workedSentence": "The jury have heard testimony from twelve witnesses since the trial began."
      }
    },
    {
      "itemId": "g3.initial.b_lighthouse",
      "itemRevision": 1,
      "familyId": "g3.family.initial.b_lighthouse",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "initial"
      ],
      "taskKind": "choice",
      "responseKind": "choice",
      "expectedIntention": "up_to_present",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Маяк указывает кораблям путь с момента открытия в 1905 году и работает сейчас.",
      "instructionRu": "Выбери один вариант для пропуска в предложении. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The lighthouse _____ ships through the channel since it opened in 1905; it still does.",
      "options": [
        {
          "optionId": "guided",
          "textEn": "guided"
        },
        {
          "optionId": "has_guided",
          "textEn": "has guided"
        }
      ],
      "correctOptionId": "has_guided",
      "acceptedVariants": [
        "has_guided"
      ],
      "feedbackRu": {
        "principle": "Работа началась в прошлом и продолжается сейчас.",
        "contextClue": "Since it opened и it still does охватывают период до настоящего.",
        "change": "Для the lighthouse нужна группа has guided.",
        "workedSentence": "The lighthouse has guided ships through the channel since it opened in 1905; it still does."
      }
    },
    {
      "itemId": "g3.initial.b_expedition_return",
      "itemRevision": 1,
      "familyId": "g3.family.initial.b_expedition_return",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "initial"
      ],
      "taskKind": "input",
      "responseKind": "slots",
      "expectedIntention": "finished_past",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Экспедиция вернулась 12 мая 2012 года; дата зафиксирована в архиве.",
      "instructionRu": "Заполни одно поле всей глагольной группой от RETURN. Вводи только слова для пропуска. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The expedition _____ on 12 May 2012.",
      "segments": [
        "The expedition ",
        " on 12 May 2012."
      ],
      "slots": [
        {
          "id": "verb_group",
          "labelRu": "Вся группа от RETURN",
          "baseWord": "RETURN",
          "maxLength": 35
        }
      ],
      "acceptedVariants": [
        {
          "verb_group": "returned"
        },
        {
          "verb_group": "did return"
        }
      ],
      "feedbackRu": {
        "principle": "Точная прошлая дата задаёт Past Simple.",
        "contextClue": "12 May 2012 — завершённый день.",
        "change": "В поле нужна форма returned.",
        "workedSentence": "The expedition returned on 12 May 2012."
      }
    },
    {
      "itemId": "g3.initial.b_postal_strike",
      "itemRevision": 1,
      "familyId": "g3.family.initial.b_postal_strike",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "initial"
      ],
      "taskKind": "correction",
      "responseKind": "sentence",
      "expectedIntention": "up_to_present",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Забастовка почты продолжается; с её начала письма в деревню не доставляли.",
      "instructionRu": "Перепиши всё предложение целиком, заменив только неверную глагольную группу; сохрани отрицание. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The post office did not deliver any letters to the village since the strike began; the strike continues.",
      "acceptedVariants": [
        "The post office has not delivered any letters to the village since the strike began; the strike continues.",
        "The post office hasn't delivered any letters to the village since the strike began; the strike continues."
      ],
      "feedbackRu": {
        "principle": "Отсутствие доставок относится ко всему периоду от начала забастовки до сейчас.",
        "contextClue": "Since the strike began и the strike continues задают открытый период.",
        "change": "Замени did not deliver на has not delivered или hasn’t delivered.",
        "workedSentence": "The post office has not delivered any letters to the village since the strike began; the strike continues."
      }
    },
    {
      "itemId": "g3.initial.b_stage_rehearsal",
      "itemRevision": 1,
      "familyId": "g3.family.initial.b_stage_rehearsal",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "initial"
      ],
      "taskKind": "transform",
      "responseKind": "sentence",
      "expectedIntention": "finished_past",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Актёры репетировали заключительную сцену в прошлый понедельник; театр после этого закрылся на ремонт.",
      "instructionRu": "Напиши одно полное предложение со словами The actors, rehearse the final scene и last Monday. Сохрани указание дня; не добавляй другой текст. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The theatre is closed for renovations now. The final-scene rehearsal was last Monday.",
      "acceptedVariants": [
        "The actors rehearsed the final scene last Monday.",
        "The actors last Monday rehearsed the final scene.",
        "The actors did rehearse the final scene last Monday.",
        "The actors last Monday did rehearse the final scene.",
        "Last Monday, the actors rehearsed the final scene.",
        "Last Monday the actors rehearsed the final scene.",
        "Last Monday, the actors did rehearse the final scene.",
        "Last Monday the actors did rehearse the final scene."
      ],
      "feedbackRu": {
        "principle": "Прошлый понедельник — законченный день.",
        "contextClue": "Last Monday ограничивает репетицию конкретным прошлым днём.",
        "change": "После The actors нужна форма rehearsed.",
        "workedSentence": "The actors rehearsed the final scene last Monday."
      }
    },
    {
      "itemId": "g3.initial.c_old_oak",
      "itemRevision": 1,
      "familyId": "g3.family.initial.c_old_oak",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "initial"
      ],
      "taskKind": "choice",
      "responseKind": "choice",
      "expectedIntention": "up_to_present",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Старый дуб стоит у деревенского перекрёстка с тех пор, как составили первую карту, и остаётся там.",
      "instructionRu": "Выбери один вариант для пропуска в предложении. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The old oak _____ at this crossroads since the first village map was drawn; it is still here.",
      "options": [
        {
          "optionId": "stood",
          "textEn": "stood"
        },
        {
          "optionId": "has_stood",
          "textEn": "has stood"
        }
      ],
      "correctOptionId": "has_stood",
      "acceptedVariants": [
        "has_stood"
      ],
      "feedbackRu": {
        "principle": "Дерево стояло здесь в прошлом и остаётся сейчас.",
        "contextClue": "Since the first village map was drawn и it is still here задают непрерывный период.",
        "change": "Для the old oak нужна группа has stood.",
        "workedSentence": "The old oak has stood at this crossroads since the first village map was drawn; it is still here."
      }
    },
    {
      "itemId": "g3.initial.c_gallery_rule",
      "itemRevision": 1,
      "familyId": "g3.family.initial.c_gallery_rule",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "initial"
      ],
      "taskKind": "input",
      "responseKind": "slots",
      "expectedIntention": "up_to_present",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "В галерее запретили съёмку со вспышкой с момента принятия правила сохранности; запрет действует и сейчас.",
      "instructionRu": "Заполни одно поле всей глагольной группой от PROHIBIT. Вводи только слова для пропуска. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The gallery _____ flash photography since the conservation rule took effect; the ban still applies.",
      "segments": [
        "The gallery ",
        " flash photography since the conservation rule took effect; the ban still applies."
      ],
      "slots": [
        {
          "id": "verb_group",
          "labelRu": "Вся группа от PROHIBIT",
          "baseWord": "PROHIBIT",
          "maxLength": 35
        }
      ],
      "acceptedVariants": [
        {
          "verb_group": "has prohibited"
        }
      ],
      "feedbackRu": {
        "principle": "Запрет действует с принятия правила до настоящего момента.",
        "contextClue": "Since the conservation rule took effect и the ban still applies оставляют период открытым.",
        "change": "Для the gallery нужна группа has prohibited.",
        "workedSentence": "The gallery has prohibited flash photography since the conservation rule took effect; the ban still applies."
      }
    },
    {
      "itemId": "g3.initial.c_wreck_search",
      "itemRevision": 1,
      "familyId": "g3.family.initial.c_wreck_search",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "initial"
      ],
      "taskKind": "correction",
      "responseKind": "sentence",
      "expectedIntention": "finished_past",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Архивный вопрос относится к поиску затонувшего судна в 2009 году.",
      "instructionRu": "Перепиши всё предложение целиком, заменив только неверную глагольную группу. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "Have the researchers located the wreck in 2009?",
      "acceptedVariants": [
        "Did the researchers locate the wreck in 2009?"
      ],
      "feedbackRu": {
        "principle": "Вопрос о конкретном завершённом году строится с did.",
        "contextClue": "In 2009 ограничивает поиск прошлым.",
        "change": "Замени Have ... located на Did ... locate.",
        "workedSentence": "Did the researchers locate the wreck in 2009?"
      }
    },
    {
      "itemId": "g3.initial.c_childhood_friends",
      "itemRevision": 1,
      "familyId": "g3.family.initial.c_childhood_friends",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "initial"
      ],
      "taskKind": "transform",
      "responseKind": "sentence",
      "expectedIntention": "up_to_present",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Майя и Ким познакомились в детском саду и до сих пор дружат и знают друг друга.",
      "instructionRu": "Напиши одно полное предложение со словами Maya and Kim, know each other и since kindergarten. Сохрани эти слова и не добавляй другой текст. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "Maya and Kim met in kindergarten and remain friends now.",
      "acceptedVariants": [
        "Maya and Kim have known each other since kindergarten.",
        "Since kindergarten, Maya and Kim have known each other.",
        "Since kindergarten Maya and Kim have known each other."
      ],
      "feedbackRu": {
        "principle": "Знакомство началось в прошлом и продолжается сейчас.",
        "contextClue": "Since kindergarten и «до сих пор» охватывают период до настоящего.",
        "change": "Для Maya and Kim нужна группа have known.",
        "workedSentence": "Maya and Kim have known each other since kindergarten."
      }
    },
    {
      "itemId": "g3.recall.a.a_comet",
      "itemRevision": 2,
      "familyId": "g3.family.recall.a.a_comet",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "input",
      "responseKind": "slots",
      "expectedIntention": "finished_past",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Наблюдатель впервые заметил комету в 1986 году; речь об этой записи в журнале.",
      "instructionRu": "Заполни одно поле всей глагольной группой от SPOT. Вводи только слова для пропуска. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The observer _____ the comet in 1986.",
      "segments": [
        "The observer ",
        " the comet in 1986."
      ],
      "slots": [
        {
          "id": "verb_group",
          "labelRu": "Вся группа от SPOT",
          "baseWord": "SPOT",
          "maxLength": 50
        }
      ],
      "acceptedVariants": [
        {
          "verb_group": "spotted"
        },
        {
          "verb_group": "did spot"
        }
      ],
      "feedbackRu": {
        "principle": "Событие датировано завершённым годом.",
        "contextClue": "In 1986 обозначает конкретный момент прошлого.",
        "change": "Нужна форма spotted.",
        "workedSentence": "The observer spotted the comet in 1986."
      }
    },
    {
      "itemId": "g3.recall.a.a_ambulance",
      "itemRevision": 2,
      "familyId": "g3.family.recall.a.a_ambulance",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "input",
      "responseKind": "slots",
      "expectedIntention": "up_to_present",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Благотворительный фонд владеет машиной скорой помощи с 2018 года и владеет ею сейчас.",
      "instructionRu": "Заполни одно поле всей глагольной группой от OWN. Вводи только слова для пропуска. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The charity _____ the ambulance since 2018; it still owns it.",
      "segments": [
        "The charity ",
        " the ambulance since 2018; it still owns it."
      ],
      "slots": [
        {
          "id": "verb_group",
          "labelRu": "Вся группа от OWN",
          "baseWord": "OWN",
          "maxLength": 50
        }
      ],
      "acceptedVariants": [
        {
          "verb_group": "has owned"
        }
      ],
      "feedbackRu": {
        "principle": "Владение длится до настоящего момента.",
        "contextClue": "Since 2018 и still owns it оставляют период открытым.",
        "change": "Нужна группа has owned.",
        "workedSentence": "The charity has owned the ambulance since 2018; it still owns it."
      }
    },
    {
      "itemId": "g3.recall.a.a_treaty",
      "itemRevision": 2,
      "familyId": "g3.family.recall.a.a_treaty",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "correction",
      "responseKind": "sentence",
      "expectedIntention": "finished_past",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Мэр подписал договор в 1971 году; исправь форму в архивной подписи.",
      "instructionRu": "Перепиши всё предложение целиком, заменив только неверную глагольную группу. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The mayor has signed the treaty in 1971.",
      "acceptedVariants": [
        "The mayor signed the treaty in 1971.",
        "The mayor did sign the treaty in 1971."
      ],
      "feedbackRu": {
        "principle": "Указанный год завершён.",
        "contextClue": "In 1971 помещает подписание в конкретное прошлое.",
        "change": "Замени has signed на signed.",
        "workedSentence": "The mayor signed the treaty in 1971."
      }
    },
    {
      "itemId": "g3.recall.a.b_eclipse",
      "itemRevision": 2,
      "familyId": "g3.family.recall.a.b_eclipse",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "input",
      "responseKind": "slots",
      "expectedIntention": "finished_past",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Полное затмение началось ровно в 14:06 вчера; это запись времени наблюдения.",
      "instructionRu": "Заполни одно поле всей глагольной группой от BEGIN. Вводи только слова для пропуска. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The total eclipse _____ at 2:06 p.m. yesterday.",
      "segments": [
        "The total eclipse ",
        " at 2:06 p.m. yesterday."
      ],
      "slots": [
        {
          "id": "verb_group",
          "labelRu": "Вся группа от BEGIN",
          "baseWord": "BEGIN",
          "maxLength": 50
        }
      ],
      "acceptedVariants": [
        {
          "verb_group": "began"
        },
        {
          "verb_group": "did begin"
        }
      ],
      "feedbackRu": {
        "principle": "Вчерашнее время уже завершилось.",
        "contextClue": "Yesterday задаёт конкретный прошлый день.",
        "change": "Нужна форма began.",
        "workedSentence": "The total eclipse began at 2:06 p.m. yesterday."
      }
    },
    {
      "itemId": "g3.recall.a.b_recipe",
      "itemRevision": 2,
      "familyId": "g3.family.recall.a.b_recipe",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "input",
      "responseKind": "slots",
      "expectedIntention": "up_to_present",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Рецепт включает шафран с момента переработки в 1920 году; ингредиент есть в нём и сейчас.",
      "instructionRu": "Заполни одно поле всей глагольной группой от INCLUDE. Вводи только слова для пропуска. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The recipe _____ saffron since its 1920 revision; saffron is still listed.",
      "segments": [
        "The recipe ",
        " saffron since its 1920 revision; saffron is still listed."
      ],
      "slots": [
        {
          "id": "verb_group",
          "labelRu": "Вся группа от INCLUDE",
          "baseWord": "INCLUDE",
          "maxLength": 50
        }
      ],
      "acceptedVariants": [
        {
          "verb_group": "has included"
        }
      ],
      "feedbackRu": {
        "principle": "Состав рецепта сохраняется сейчас.",
        "contextClue": "Since its 1920 revision и saffron is still listed описывают открытый период.",
        "change": "Нужна группа has included.",
        "workedSentence": "The recipe has included saffron since its 1920 revision; saffron is still listed."
      }
    },
    {
      "itemId": "g3.recall.a.b_island",
      "itemRevision": 2,
      "familyId": "g3.family.recall.a.b_island",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "correction",
      "responseKind": "sentence",
      "expectedIntention": "up_to_present",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "После эвакуации остров остаётся без жителей и сейчас; исправь временную форму.",
      "instructionRu": "Перепиши всё предложение целиком, заменив только неверную глагольную группу. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The island remained uninhabited since the evacuation; it is still empty.",
      "acceptedVariants": [
        "The island has remained uninhabited since the evacuation; it is still empty.",
        "The island's remained uninhabited since the evacuation; it is still empty."
      ],
      "feedbackRu": {
        "principle": "Состояние продолжается до настоящего.",
        "contextClue": "Since the evacuation и still empty оставляют период открытым.",
        "change": "Замени remained на has remained.",
        "workedSentence": "The island has remained uninhabited since the evacuation; it is still empty."
      }
    },
    {
      "itemId": "g3.recall.a.c_signal",
      "itemRevision": 2,
      "familyId": "g3.family.recall.a.c_signal",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "input",
      "responseKind": "slots",
      "expectedIntention": "finished_past",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Радиостанция получила первый сигнал с корабля в 1963 году; год указан в журнале.",
      "instructionRu": "Заполни одно поле всей глагольной группой от RECEIVE. Вводи только слова для пропуска. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The radio station _____ the ship’s first signal in 1963.",
      "segments": [
        "The radio station ",
        " the ship’s first signal in 1963."
      ],
      "slots": [
        {
          "id": "verb_group",
          "labelRu": "Вся группа от RECEIVE",
          "baseWord": "RECEIVE",
          "maxLength": 50
        }
      ],
      "acceptedVariants": [
        {
          "verb_group": "received"
        },
        {
          "verb_group": "did receive"
        }
      ],
      "feedbackRu": {
        "principle": "Приём датирован завершённым годом.",
        "contextClue": "In 1963 ограничивает событие прошлым.",
        "change": "Нужна форма received.",
        "workedSentence": "The radio station received the ship’s first signal in 1963."
      }
    },
    {
      "itemId": "g3.recall.a.c_orchard",
      "itemRevision": 2,
      "familyId": "g3.family.recall.a.c_orchard",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "input",
      "responseKind": "slots",
      "expectedIntention": "up_to_present",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Фруктовый сад даёт яблоки с тех пор, как первые деревья созрели; урожай есть и сейчас.",
      "instructionRu": "Заполни одно поле всей глагольной группой от PRODUCE. Вводи только слова для пропуска. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The orchard _____ apples since its first trees matured; it still produces them.",
      "segments": [
        "The orchard ",
        " apples since its first trees matured; it still produces them."
      ],
      "slots": [
        {
          "id": "verb_group",
          "labelRu": "Вся группа от PRODUCE",
          "baseWord": "PRODUCE",
          "maxLength": 50
        }
      ],
      "acceptedVariants": [
        {
          "verb_group": "has produced"
        }
      ],
      "feedbackRu": {
        "principle": "Урожаи начались в прошлом и продолжаются сейчас.",
        "contextClue": "Since its first trees matured и still produces them оставляют период открытым.",
        "change": "Нужна группа has produced.",
        "workedSentence": "The orchard has produced apples since its first trees matured; it still produces them."
      }
    },
    {
      "itemId": "g3.recall.a.c_balloon",
      "itemRevision": 2,
      "familyId": "g3.family.recall.a.c_balloon",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "correction",
      "responseKind": "sentence",
      "expectedIntention": "finished_past",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Воздушный шар приземлился 3 апреля 1998 года; исправь запись о полёте.",
      "instructionRu": "Перепиши всё предложение целиком, заменив только неверную глагольную группу. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The balloon has landed on 3 April 1998.",
      "acceptedVariants": [
        "The balloon landed on 3 April 1998.",
        "The balloon did land on 3 April 1998."
      ],
      "feedbackRu": {
        "principle": "Точная прошлая дата требует Past Simple.",
        "contextClue": "3 April 1998 — завершённый день.",
        "change": "Замени has landed на landed.",
        "workedSentence": "The balloon landed on 3 April 1998."
      }
    },
    {
      "itemId": "g3.recall.a.d_clock",
      "itemRevision": 2,
      "familyId": "g3.family.recall.a.d_clock",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "input",
      "responseKind": "slots",
      "expectedIntention": "finished_past",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Шахматные часы сломались во время турнира прошлой весной; турнир окончен.",
      "instructionRu": "Заполни одно поле всей глагольной группой от BREAK. Вводи только слова для пропуска. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The chess clock _____ during the tournament last spring.",
      "segments": [
        "The chess clock ",
        " during the tournament last spring."
      ],
      "slots": [
        {
          "id": "verb_group",
          "labelRu": "Вся группа от BREAK",
          "baseWord": "BREAK",
          "maxLength": 50
        }
      ],
      "acceptedVariants": [
        {
          "verb_group": "broke"
        },
        {
          "verb_group": "did break"
        }
      ],
      "feedbackRu": {
        "principle": "Прошлая весна завершилась.",
        "contextClue": "Last spring ограничивает поломку прошлым.",
        "change": "Нужна форма broke.",
        "workedSentence": "The chess clock broke during the tournament last spring."
      }
    },
    {
      "itemId": "g3.recall.a.d_detector",
      "itemRevision": 2,
      "familyId": "g3.family.recall.a.d_detector",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "input",
      "responseKind": "slots",
      "expectedIntention": "up_to_present",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Детектор регистрирует космические лучи с момента установки и продолжает их регистрировать.",
      "instructionRu": "Заполни одно поле всей глагольной группой от RECORD. Вводи только слова для пропуска. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The detector _____ cosmic rays since its installation; it still records them.",
      "segments": [
        "The detector ",
        " cosmic rays since its installation; it still records them."
      ],
      "slots": [
        {
          "id": "verb_group",
          "labelRu": "Вся группа от RECORD",
          "baseWord": "RECORD",
          "maxLength": 50
        }
      ],
      "acceptedVariants": [
        {
          "verb_group": "has recorded"
        }
      ],
      "feedbackRu": {
        "principle": "Регистрация началась раньше и продолжается сейчас.",
        "contextClue": "Since its installation и still records them связывают период с настоящим.",
        "change": "Нужна группа has recorded.",
        "workedSentence": "The detector has recorded cosmic rays since its installation; it still records them."
      }
    },
    {
      "itemId": "g3.recall.a.d_orbit",
      "itemRevision": 2,
      "familyId": "g3.family.recall.a.d_orbit",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "correction",
      "responseKind": "sentence",
      "expectedIntention": "up_to_present",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Планета сохраняет одно официальное название с открытия и сейчас; исправь форму.",
      "instructionRu": "Перепиши всё предложение целиком, заменив только неверную глагольную группу. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The planet bore the same official name since its discovery; it still has that name.",
      "acceptedVariants": [
        "The planet has borne the same official name since its discovery; it still has that name.",
        "The planet's borne the same official name since its discovery; it still has that name."
      ],
      "feedbackRu": {
        "principle": "Название сохраняется до настоящего.",
        "contextClue": "Since its discovery и still has that name задают открытый период.",
        "change": "Замени bore на has borne.",
        "workedSentence": "The planet has borne the same official name since its discovery; it still has that name."
      }
    },
    {
      "itemId": "g3.recall.a.e_rocket",
      "itemRevision": 2,
      "familyId": "g3.family.recall.a.e_rocket",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "input",
      "responseKind": "slots",
      "expectedIntention": "finished_past",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Ракета стартовала 20 августа 1977 года; это дата из записи запуска.",
      "instructionRu": "Заполни одно поле всей глагольной группой от LAUNCH. Вводи только слова для пропуска. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The rocket _____ on 20 August 1977.",
      "segments": [
        "The rocket ",
        " on 20 August 1977."
      ],
      "slots": [
        {
          "id": "verb_group",
          "labelRu": "Вся группа от LAUNCH",
          "baseWord": "LAUNCH",
          "maxLength": 50
        }
      ],
      "acceptedVariants": [
        {
          "verb_group": "launched"
        },
        {
          "verb_group": "did launch"
        }
      ],
      "feedbackRu": {
        "principle": "Запуск произошёл в завершённый день.",
        "contextClue": "20 August 1977 — точная прошлая дата.",
        "change": "Нужна форма launched.",
        "workedSentence": "The rocket launched on 20 August 1977."
      }
    },
    {
      "itemId": "g3.recall.a.e_hospital",
      "itemRevision": 2,
      "familyId": "g3.family.recall.a.e_hospital",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "input",
      "responseKind": "slots",
      "expectedIntention": "up_to_present",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "У больницы нет томографа с момента поломки прежнего аппарата; нового до сих пор нет.",
      "instructionRu": "Заполни одно поле всей глагольной группой от LACK. Вводи только слова для пропуска. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The hospital _____ an MRI scanner since the old one broke; it still has none.",
      "segments": [
        "The hospital ",
        " an MRI scanner since the old one broke; it still has none."
      ],
      "slots": [
        {
          "id": "verb_group",
          "labelRu": "Вся группа от LACK",
          "baseWord": "LACK",
          "maxLength": 50
        }
      ],
      "acceptedVariants": [
        {
          "verb_group": "has lacked"
        }
      ],
      "feedbackRu": {
        "principle": "Отсутствие аппарата продолжается.",
        "contextClue": "Since the old one broke и still has none оставляют период открытым.",
        "change": "Нужна группа has lacked.",
        "workedSentence": "The hospital has lacked an MRI scanner since the old one broke; it still has none."
      }
    },
    {
      "itemId": "g3.recall.a.e_volcano",
      "itemRevision": 2,
      "familyId": "g3.family.recall.a.e_volcano",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "correction",
      "responseKind": "sentence",
      "expectedIntention": "finished_past",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Вулкан извергался в 1902 году; исправь форму в хронике.",
      "instructionRu": "Перепиши всё предложение целиком, заменив только неверную глагольную группу. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The volcano has erupted in 1902.",
      "acceptedVariants": [
        "The volcano erupted in 1902.",
        "The volcano did erupt in 1902."
      ],
      "feedbackRu": {
        "principle": "Назван конкретный завершённый год.",
        "contextClue": "In 1902 ограничивает событие прошлым.",
        "change": "Замени has erupted на erupted.",
        "workedSentence": "The volcano erupted in 1902."
      }
    },
    {
      "itemId": "g3.recall.b.a_tunnel",
      "itemRevision": 2,
      "familyId": "g3.family.recall.b.a_tunnel",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "input",
      "responseKind": "slots",
      "expectedIntention": "finished_past",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Шахтёры запечатали аварийный туннель после обвала 1983 года; это запись об операции.",
      "instructionRu": "Заполни одно поле всей глагольной группой от SEAL. Вводи только слова для пропуска. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The miners _____ the damaged tunnel in 1983, after the collapse.",
      "segments": [
        "The miners ",
        " the damaged tunnel in 1983, after the collapse."
      ],
      "slots": [
        {
          "id": "verb_group",
          "labelRu": "Вся группа от SEAL",
          "baseWord": "SEAL",
          "maxLength": 50
        }
      ],
      "acceptedVariants": [
        {
          "verb_group": "sealed"
        },
        {
          "verb_group": "did seal"
        }
      ],
      "feedbackRu": {
        "principle": "Операция относится к завершённому прошлому.",
        "contextClue": "In 1983 задаёт конкретный прошлый год.",
        "change": "Впиши sealed.",
        "workedSentence": "The miners sealed the damaged tunnel in 1983, after the collapse."
      }
    },
    {
      "itemId": "g3.recall.b.a_quarry",
      "itemRevision": 2,
      "familyId": "g3.family.recall.b.a_quarry",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "input",
      "responseKind": "slots",
      "expectedIntention": "up_to_present",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Жители выступают против проекта карьера с момента его объявления и по-прежнему против.",
      "instructionRu": "Заполни одно поле всей глагольной группой от OPPOSE. Вводи только слова для пропуска. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The residents _____ the quarry proposal since it was announced; they still oppose it.",
      "segments": [
        "The residents ",
        " the quarry proposal since it was announced; they still oppose it."
      ],
      "slots": [
        {
          "id": "verb_group",
          "labelRu": "Вся группа от OPPOSE",
          "baseWord": "OPPOSE",
          "maxLength": 50
        }
      ],
      "acceptedVariants": [
        {
          "verb_group": "have opposed"
        }
      ],
      "feedbackRu": {
        "principle": "Несогласие жителей сохраняется сейчас.",
        "contextClue": "Since it was announced и still oppose it оставляют период открытым.",
        "change": "Впиши have opposed.",
        "workedSentence": "The residents have opposed the quarry proposal since it was announced; they still oppose it."
      }
    },
    {
      "itemId": "g3.recall.b.a_summit",
      "itemRevision": 2,
      "familyId": "g3.family.recall.b.a_summit",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "correction",
      "responseKind": "sentence",
      "expectedIntention": "finished_past",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Экспедиция не достигла вершины 8 июля 1953 года; исправь форму в дневнике.",
      "instructionRu": "Перепиши всё предложение целиком, заменив только неверную глагольную группу. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The crew has not reached the summit on 8 July 1953.",
      "acceptedVariants": [
        "The crew did not reach the summit on 8 July 1953.",
        "The crew didn't reach the summit on 8 July 1953."
      ],
      "feedbackRu": {
        "principle": "Отрицание о конкретном прошедшем дне строится с did not.",
        "contextClue": "8 July 1953 — завершённая дата.",
        "change": "Замени has not reached на did not reach.",
        "workedSentence": "The crew did not reach the summit on 8 July 1953."
      }
    },
    {
      "itemId": "g3.recall.b.b_scene",
      "itemRevision": 2,
      "familyId": "g3.family.recall.b.b_scene",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "input",
      "responseKind": "slots",
      "expectedIntention": "finished_past",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Режиссёр вырезал сцену в 1997 году, до выхода фильма.",
      "instructionRu": "Заполни одно поле всей глагольной группой от CUT. Вводи только слова для пропуска. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The director _____ the scene in 1997, before the film’s release.",
      "segments": [
        "The director ",
        " the scene in 1997, before the film’s release."
      ],
      "slots": [
        {
          "id": "verb_group",
          "labelRu": "Вся группа от CUT",
          "baseWord": "CUT",
          "maxLength": 50
        }
      ],
      "acceptedVariants": [
        {
          "verb_group": "cut"
        },
        {
          "verb_group": "did cut"
        }
      ],
      "feedbackRu": {
        "principle": "Монтаж состоялся в конкретном завершённом году.",
        "contextClue": "In 1997 датирует само вырезание сцены.",
        "change": "Впиши cut.",
        "workedSentence": "The director cut the scene in 1997, before the film’s release."
      }
    },
    {
      "itemId": "g3.recall.b.b_harness",
      "itemRevision": 2,
      "familyId": "g3.family.recall.b.b_harness",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "input",
      "responseKind": "slots",
      "expectedIntention": "up_to_present",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Новая страховочная система защищает рабочих с открытия подъёмника и используется сейчас.",
      "instructionRu": "Заполни одно поле всей глагольной группой от PROTECT. Вводи только слова для пропуска. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The safety harness _____ workers since the lift opened; workers still use it.",
      "segments": [
        "The safety harness ",
        " workers since the lift opened; workers still use it."
      ],
      "slots": [
        {
          "id": "verb_group",
          "labelRu": "Вся группа от PROTECT",
          "baseWord": "PROTECT",
          "maxLength": 50
        }
      ],
      "acceptedVariants": [
        {
          "verb_group": "has protected"
        }
      ],
      "feedbackRu": {
        "principle": "Защита продолжается.",
        "contextClue": "Since the lift opened и still use it связывают период с настоящим.",
        "change": "Впиши has protected.",
        "workedSentence": "The safety harness has protected workers since the lift opened; workers still use it."
      }
    },
    {
      "itemId": "g3.recall.b.b_fair",
      "itemRevision": 2,
      "familyId": "g3.family.recall.b.b_fair",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "correction",
      "responseKind": "sentence",
      "expectedIntention": "up_to_present",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Школа ежегодно проводит ярмарку с переезда в новое здание; она проводится и сейчас.",
      "instructionRu": "Перепиши всё предложение целиком, заменив только неверную глагольную группу. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The school held an annual fair since it moved to this building; it still holds one each year.",
      "acceptedVariants": [
        "The school has held an annual fair since it moved to this building; it still holds one each year.",
        "The school's held an annual fair since it moved to this building; it still holds one each year."
      ],
      "feedbackRu": {
        "principle": "Повторяющееся событие продолжается до настоящего.",
        "contextClue": "Since it moved и still holds one оставляют период открытым.",
        "change": "Замени held на has held.",
        "workedSentence": "The school has held an annual fair since it moved to this building; it still holds one each year."
      }
    },
    {
      "itemId": "g3.recall.b.c_emblem",
      "itemRevision": 2,
      "familyId": "g3.family.recall.b.c_emblem",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "input",
      "responseKind": "slots",
      "expectedIntention": "finished_past",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Городской совет выбрал новую эмблему в 1988 году; речь о решении из протокола.",
      "instructionRu": "Заполни одно поле всей глагольной группой от CHOOSE. Вводи только слова для пропуска. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The council _____ a new emblem in 1988.",
      "segments": [
        "The council ",
        " a new emblem in 1988."
      ],
      "slots": [
        {
          "id": "verb_group",
          "labelRu": "Вся группа от CHOOSE",
          "baseWord": "CHOOSE",
          "maxLength": 50
        }
      ],
      "acceptedVariants": [
        {
          "verb_group": "chose"
        },
        {
          "verb_group": "did choose"
        }
      ],
      "feedbackRu": {
        "principle": "Решение датировано завершённым годом.",
        "contextClue": "In 1988 ограничивает выбор прошлым.",
        "change": "Впиши chose.",
        "workedSentence": "The council chose a new emblem in 1988."
      }
    },
    {
      "itemId": "g3.recall.b.c_reef",
      "itemRevision": 2,
      "familyId": "g3.family.recall.b.c_reef",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "input",
      "responseKind": "slots",
      "expectedIntention": "up_to_present",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "После восстановления риф служит убежищем для рыб и до сих пор им остаётся.",
      "instructionRu": "Заполни одно поле всей глагольной группой от SHELTER. Вводи только слова для пропуска. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The reef _____ small fish since its restoration; it still shelters them.",
      "segments": [
        "The reef ",
        " small fish since its restoration; it still shelters them."
      ],
      "slots": [
        {
          "id": "verb_group",
          "labelRu": "Вся группа от SHELTER",
          "baseWord": "SHELTER",
          "maxLength": 50
        }
      ],
      "acceptedVariants": [
        {
          "verb_group": "has sheltered"
        }
      ],
      "feedbackRu": {
        "principle": "Экологическая роль рифа продолжается.",
        "contextClue": "Since its restoration и still shelters them задают открытый период.",
        "change": "Впиши has sheltered.",
        "workedSentence": "The reef has sheltered small fish since its restoration; it still shelters them."
      }
    },
    {
      "itemId": "g3.recall.b.c_lake",
      "itemRevision": 2,
      "familyId": "g3.family.recall.b.c_lake",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "correction",
      "responseKind": "sentence",
      "expectedIntention": "finished_past",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Озеро полностью замёрзло 11 января 2005 года; исправь запись наблюдателя.",
      "instructionRu": "Перепиши всё предложение целиком, заменив только неверную глагольную группу. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The lake has frozen completely on 11 January 2005.",
      "acceptedVariants": [
        "The lake froze completely on 11 January 2005.",
        "The lake did freeze completely on 11 January 2005."
      ],
      "feedbackRu": {
        "principle": "Наблюдение относится к конкретному прошлому дню.",
        "contextClue": "11 January 2005 — завершённая дата.",
        "change": "Замени has frozen на froze.",
        "workedSentence": "The lake froze completely on 11 January 2005."
      }
    },
    {
      "itemId": "g3.recall.b.d_prototype",
      "itemRevision": 2,
      "familyId": "g3.family.recall.b.d_prototype",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "input",
      "responseKind": "slots",
      "expectedIntention": "finished_past",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Фабрика испытала прототип устройства в 1973 году, согласно архивному отчёту.",
      "instructionRu": "Заполни одно поле всей глагольной группой от TEST. Вводи только слова для пропуска. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The factory _____ the prototype in 1973.",
      "segments": [
        "The factory ",
        " the prototype in 1973."
      ],
      "slots": [
        {
          "id": "verb_group",
          "labelRu": "Вся группа от TEST",
          "baseWord": "TEST",
          "maxLength": 50
        }
      ],
      "acceptedVariants": [
        {
          "verb_group": "tested"
        },
        {
          "verb_group": "did test"
        }
      ],
      "feedbackRu": {
        "principle": "Испытание произошло в завершённом году.",
        "contextClue": "In 1973 помещает событие в прошлое.",
        "change": "Впиши tested.",
        "workedSentence": "The factory tested the prototype in 1973."
      }
    },
    {
      "itemId": "g3.recall.b.d_artist",
      "itemRevision": 2,
      "familyId": "g3.family.recall.b.d_artist",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "input",
      "responseKind": "slots",
      "expectedIntention": "up_to_present",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Художница отдаёт доход от продаж на приют с первой выставки и продолжает это делать.",
      "instructionRu": "Заполни одно поле всей глагольной группой от DONATE. Вводи только слова для пропуска. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The artist _____ her sale proceeds to the refuge since her first exhibition; she still does.",
      "segments": [
        "The artist ",
        " her sale proceeds to the refuge since her first exhibition; she still does."
      ],
      "slots": [
        {
          "id": "verb_group",
          "labelRu": "Вся группа от DONATE",
          "baseWord": "DONATE",
          "maxLength": 50
        }
      ],
      "acceptedVariants": [
        {
          "verb_group": "has donated"
        }
      ],
      "feedbackRu": {
        "principle": "Пожертвования продолжаются.",
        "contextClue": "Since her first exhibition и still does обозначают период до настоящего.",
        "change": "Впиши has donated.",
        "workedSentence": "The artist has donated her sale proceeds to the refuge since her first exhibition; she still does."
      }
    },
    {
      "itemId": "g3.recall.b.d_archive",
      "itemRevision": 2,
      "familyId": "g3.family.recall.b.d_archive",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "correction",
      "responseKind": "sentence",
      "expectedIntention": "up_to_present",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "После оцифровки архив не потерял ни одного файла; все файлы на месте и сейчас.",
      "instructionRu": "Перепиши всё предложение целиком, заменив только неверную глагольную группу. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The archive lost no files since digitisation; every file is still there.",
      "acceptedVariants": [
        "The archive has lost no files since digitisation; every file is still there.",
        "The archive's lost no files since digitisation; every file is still there."
      ],
      "feedbackRu": {
        "principle": "Отсутствие потерь охватывает время до настоящего.",
        "contextClue": "Since digitisation и every file is still there оставляют период открытым.",
        "change": "Замени lost на has lost.",
        "workedSentence": "The archive has lost no files since digitisation; every file is still there."
      }
    },
    {
      "itemId": "g3.recall.b.e_whale",
      "itemRevision": 2,
      "familyId": "g3.family.recall.b.e_whale",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "input",
      "responseKind": "slots",
      "expectedIntention": "finished_past",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Рыбаки спасли выбросившегося на берег кита 4 мая 2003 года.",
      "instructionRu": "Заполни одно поле всей глагольной группой от RESCUE. Вводи только слова для пропуска. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The fishermen _____ the stranded whale on 4 May 2003.",
      "segments": [
        "The fishermen ",
        " the stranded whale on 4 May 2003."
      ],
      "slots": [
        {
          "id": "verb_group",
          "labelRu": "Вся группа от RESCUE",
          "baseWord": "RESCUE",
          "maxLength": 50
        }
      ],
      "acceptedVariants": [
        {
          "verb_group": "rescued"
        },
        {
          "verb_group": "did rescue"
        }
      ],
      "feedbackRu": {
        "principle": "Спасение произошло в завершённый день.",
        "contextClue": "4 May 2003 — конкретная дата в прошлом.",
        "change": "Впиши rescued.",
        "workedSentence": "The fishermen rescued the stranded whale on 4 May 2003."
      }
    },
    {
      "itemId": "g3.recall.b.e_beekeeper",
      "itemRevision": 2,
      "familyId": "g3.family.recall.b.e_beekeeper",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "input",
      "responseKind": "slots",
      "expectedIntention": "up_to_present",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Пчеловод держит матку в отдельном улье с обнаружения болезни; она всё ещё там.",
      "instructionRu": "Заполни одно поле всей глагольной группой от KEEP. Вводи только слова для пропуска. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The beekeeper _____ the queen in a separate hive since the disease was found; she is still there.",
      "segments": [
        "The beekeeper ",
        " the queen in a separate hive since the disease was found; she is still there."
      ],
      "slots": [
        {
          "id": "verb_group",
          "labelRu": "Вся группа от KEEP",
          "baseWord": "KEEP",
          "maxLength": 50
        }
      ],
      "acceptedVariants": [
        {
          "verb_group": "has kept"
        }
      ],
      "feedbackRu": {
        "principle": "Раздельное содержание продолжается.",
        "contextClue": "Since the disease was found и still there охватывают период до сейчас.",
        "change": "Впиши has kept.",
        "workedSentence": "The beekeeper has kept the queen in a separate hive since the disease was found; she is still there."
      }
    },
    {
      "itemId": "g3.recall.b.e_claim",
      "itemRevision": 2,
      "familyId": "g3.family.recall.b.e_claim",
      "objectiveId": "g3.finished_past_vs_present",
      "topicId": 3,
      "roleEligibility": [
        "delayed",
        "maintenance"
      ],
      "taskKind": "correction",
      "responseKind": "sentence",
      "expectedIntention": "finished_past",
      "evidenceFacets": [
        "time_choice",
        "verb_group_form"
      ],
      "inherentSupport": "none",
      "knownWrongPatterns": [],
      "normalizationPolicy": {
        "terminalPunctuation": "optional"
      },
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "promptRu": "Математик опроверг утверждение в 1850 году; исправь форму в исторической справке.",
      "instructionRu": "Перепиши всё предложение целиком, заменив только неверную глагольную группу. Используй только Past Simple или Present Perfect Simple.",
      "contextEn": "The mathematician has disproved the claim in 1850.",
      "acceptedVariants": [
        "The mathematician disproved the claim in 1850.",
        "The mathematician did disprove the claim in 1850."
      ],
      "feedbackRu": {
        "principle": "Опровержение датировано конкретным прошлым годом.",
        "contextClue": "In 1850 ограничивает действие прошлым.",
        "change": "Замени has disproved на disproved.",
        "workedSentence": "The mathematician disproved the claim in 1850."
      }
    }
  ],
  "forms": [
    {
      "formId": "g3.form.learning.a",
      "formRevision": 2,
      "catalogVersion": "grammar-mission-pilot-v1",
      "objectiveRef": {
        "objectiveId": "g3.finished_past_vs_present",
        "objectiveRevision": 1
      },
      "mode": "guided",
      "checkpointKind": null,
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "roleAssignments": [
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.learning.w01_saturday_final",
            "itemRevision": 1
          },
          "familyId": "g3.family.w01_saturday_final",
          "role": "worked",
          "order": 0
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.learning.w02_hall_just_reopened",
            "itemRevision": 1
          },
          "familyId": "g3.family.w02_hall_just_reopened",
          "role": "worked",
          "order": 1
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.learning.w03_last_month_visit",
            "itemRevision": 1
          },
          "familyId": "g3.family.w03_last_month_visit",
          "role": "worked",
          "order": 2
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.learning.w04_dance_practice",
            "itemRevision": 1
          },
          "familyId": "g3.family.w04_dance_practice",
          "role": "worked",
          "order": 3
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.learning.g01_friday_concert",
            "itemRevision": 1
          },
          "familyId": "g3.family.g01_friday_concert",
          "role": "guided",
          "order": 4,
          "optionIdsInOrder": [
            "sang",
            "have_sung"
          ]
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.learning.g02_podcast_so_far",
            "itemRevision": 1
          },
          "familyId": "g3.family.g02_podcast_so_far",
          "role": "guided",
          "order": 5,
          "optionIdsInOrder": [
            "recorded",
            "has_recorded"
          ]
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.learning.g03_holiday_photo",
            "itemRevision": 2
          },
          "familyId": "g3.family.g03_holiday_photo",
          "role": "guided",
          "order": 6
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.learning.g04_unbeaten_debater",
            "itemRevision": 2
          },
          "familyId": "g3.family.g04_unbeaten_debater",
          "role": "guided",
          "order": 7
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.learning.g05_closed_club_period",
            "itemRevision": 1
          },
          "familyId": "g3.family.g05_closed_club_period",
          "role": "guided",
          "order": 8
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.learning.g06_still_collecting",
            "itemRevision": 1
          },
          "familyId": "g3.family.g06_still_collecting",
          "role": "guided",
          "order": 9
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.learning.r01_closed_library",
            "itemRevision": 2
          },
          "familyId": "g3.family.r01_closed_library",
          "role": "repair",
          "order": 10
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.learning.r02_volunteer_since_autumn",
            "itemRevision": 1
          },
          "familyId": "g3.family.r02_volunteer_since_autumn",
          "role": "repair",
          "order": 11
        }
      ]
    },
    {
      "formId": "g3.form.initial.a",
      "formRevision": 1,
      "catalogVersion": "grammar-mission-pilot-v1",
      "objectiveRef": {
        "objectiveId": "g3.finished_past_vs_present",
        "objectiveRevision": 1
      },
      "mode": "initial",
      "checkpointKind": "initial",
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "roleAssignments": [
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.initial.a_ferry_service",
            "itemRevision": 1
          },
          "familyId": "g3.family.initial.a_ferry_service",
          "role": "initial",
          "order": 0,
          "optionIdsInOrder": [
            "stopped",
            "has_stopped"
          ]
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.initial.a_river_level",
            "itemRevision": 1
          },
          "familyId": "g3.family.initial.a_river_level",
          "role": "initial",
          "order": 1
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.initial.a_printing_press",
            "itemRevision": 1
          },
          "familyId": "g3.family.initial.a_printing_press",
          "role": "initial",
          "order": 2
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.initial.a_jury_witnesses",
            "itemRevision": 1
          },
          "familyId": "g3.family.initial.a_jury_witnesses",
          "role": "initial",
          "order": 3
        }
      ]
    },
    {
      "formId": "g3.form.initial.b",
      "formRevision": 1,
      "catalogVersion": "grammar-mission-pilot-v1",
      "objectiveRef": {
        "objectiveId": "g3.finished_past_vs_present",
        "objectiveRevision": 1
      },
      "mode": "initial",
      "checkpointKind": "initial",
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "roleAssignments": [
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.initial.b_lighthouse",
            "itemRevision": 1
          },
          "familyId": "g3.family.initial.b_lighthouse",
          "role": "initial",
          "order": 0,
          "optionIdsInOrder": [
            "guided",
            "has_guided"
          ]
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.initial.b_expedition_return",
            "itemRevision": 1
          },
          "familyId": "g3.family.initial.b_expedition_return",
          "role": "initial",
          "order": 1
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.initial.b_postal_strike",
            "itemRevision": 1
          },
          "familyId": "g3.family.initial.b_postal_strike",
          "role": "initial",
          "order": 2
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.initial.b_stage_rehearsal",
            "itemRevision": 1
          },
          "familyId": "g3.family.initial.b_stage_rehearsal",
          "role": "initial",
          "order": 3
        }
      ]
    },
    {
      "formId": "g3.form.initial.c",
      "formRevision": 1,
      "catalogVersion": "grammar-mission-pilot-v1",
      "objectiveRef": {
        "objectiveId": "g3.finished_past_vs_present",
        "objectiveRevision": 1
      },
      "mode": "initial",
      "checkpointKind": "initial",
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "roleAssignments": [
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.initial.c_old_oak",
            "itemRevision": 1
          },
          "familyId": "g3.family.initial.c_old_oak",
          "role": "initial",
          "order": 0,
          "optionIdsInOrder": [
            "stood",
            "has_stood"
          ]
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.initial.c_gallery_rule",
            "itemRevision": 1
          },
          "familyId": "g3.family.initial.c_gallery_rule",
          "role": "initial",
          "order": 1
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.initial.c_wreck_search",
            "itemRevision": 1
          },
          "familyId": "g3.family.initial.c_wreck_search",
          "role": "initial",
          "order": 2
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.initial.c_childhood_friends",
            "itemRevision": 1
          },
          "familyId": "g3.family.initial.c_childhood_friends",
          "role": "initial",
          "order": 3
        }
      ]
    },
    {
      "formId": "g3.form.recall.a.a",
      "formRevision": 2,
      "catalogVersion": "grammar-mission-pilot-v1",
      "objectiveRef": {
        "objectiveId": "g3.finished_past_vs_present",
        "objectiveRevision": 1
      },
      "mode": "delayed",
      "checkpointKind": "delayed",
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "roleAssignments": [
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.a_comet",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.a_comet",
          "role": "delayed",
          "order": 0
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.a_ambulance",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.a_ambulance",
          "role": "delayed",
          "order": 1
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.a_treaty",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.a_treaty",
          "role": "delayed",
          "order": 2
        }
      ]
    },
    {
      "formId": "g3.form.recall.a.b",
      "formRevision": 2,
      "catalogVersion": "grammar-mission-pilot-v1",
      "objectiveRef": {
        "objectiveId": "g3.finished_past_vs_present",
        "objectiveRevision": 1
      },
      "mode": "delayed",
      "checkpointKind": "delayed",
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "roleAssignments": [
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.b_eclipse",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.b_eclipse",
          "role": "delayed",
          "order": 0
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.b_recipe",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.b_recipe",
          "role": "delayed",
          "order": 1
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.b_island",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.b_island",
          "role": "delayed",
          "order": 2
        }
      ]
    },
    {
      "formId": "g3.form.recall.a.c",
      "formRevision": 2,
      "catalogVersion": "grammar-mission-pilot-v1",
      "objectiveRef": {
        "objectiveId": "g3.finished_past_vs_present",
        "objectiveRevision": 1
      },
      "mode": "delayed",
      "checkpointKind": "delayed",
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "roleAssignments": [
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.c_signal",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.c_signal",
          "role": "delayed",
          "order": 0
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.c_orchard",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.c_orchard",
          "role": "delayed",
          "order": 1
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.c_balloon",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.c_balloon",
          "role": "delayed",
          "order": 2
        }
      ]
    },
    {
      "formId": "g3.form.recall.a.d",
      "formRevision": 2,
      "catalogVersion": "grammar-mission-pilot-v1",
      "objectiveRef": {
        "objectiveId": "g3.finished_past_vs_present",
        "objectiveRevision": 1
      },
      "mode": "delayed",
      "checkpointKind": "delayed",
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "roleAssignments": [
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.d_clock",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.d_clock",
          "role": "delayed",
          "order": 0
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.d_detector",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.d_detector",
          "role": "delayed",
          "order": 1
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.d_orbit",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.d_orbit",
          "role": "delayed",
          "order": 2
        }
      ]
    },
    {
      "formId": "g3.form.recall.a.e",
      "formRevision": 2,
      "catalogVersion": "grammar-mission-pilot-v1",
      "objectiveRef": {
        "objectiveId": "g3.finished_past_vs_present",
        "objectiveRevision": 1
      },
      "mode": "delayed",
      "checkpointKind": "delayed",
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "roleAssignments": [
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.e_rocket",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.e_rocket",
          "role": "delayed",
          "order": 0
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.e_hospital",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.e_hospital",
          "role": "delayed",
          "order": 1
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.e_volcano",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.e_volcano",
          "role": "delayed",
          "order": 2
        }
      ]
    },
    {
      "formId": "g3.form.recall.b.a",
      "formRevision": 2,
      "catalogVersion": "grammar-mission-pilot-v1",
      "objectiveRef": {
        "objectiveId": "g3.finished_past_vs_present",
        "objectiveRevision": 1
      },
      "mode": "delayed",
      "checkpointKind": "delayed",
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "roleAssignments": [
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.a_tunnel",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.a_tunnel",
          "role": "delayed",
          "order": 0
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.a_quarry",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.a_quarry",
          "role": "delayed",
          "order": 1
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.a_summit",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.a_summit",
          "role": "delayed",
          "order": 2
        }
      ]
    },
    {
      "formId": "g3.form.recall.b.b",
      "formRevision": 2,
      "catalogVersion": "grammar-mission-pilot-v1",
      "objectiveRef": {
        "objectiveId": "g3.finished_past_vs_present",
        "objectiveRevision": 1
      },
      "mode": "delayed",
      "checkpointKind": "delayed",
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "roleAssignments": [
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.b_scene",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.b_scene",
          "role": "delayed",
          "order": 0
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.b_harness",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.b_harness",
          "role": "delayed",
          "order": 1
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.b_fair",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.b_fair",
          "role": "delayed",
          "order": 2
        }
      ]
    },
    {
      "formId": "g3.form.recall.b.c",
      "formRevision": 2,
      "catalogVersion": "grammar-mission-pilot-v1",
      "objectiveRef": {
        "objectiveId": "g3.finished_past_vs_present",
        "objectiveRevision": 1
      },
      "mode": "delayed",
      "checkpointKind": "delayed",
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "roleAssignments": [
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.c_emblem",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.c_emblem",
          "role": "delayed",
          "order": 0
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.c_reef",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.c_reef",
          "role": "delayed",
          "order": 1
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.c_lake",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.c_lake",
          "role": "delayed",
          "order": 2
        }
      ]
    },
    {
      "formId": "g3.form.recall.b.d",
      "formRevision": 2,
      "catalogVersion": "grammar-mission-pilot-v1",
      "objectiveRef": {
        "objectiveId": "g3.finished_past_vs_present",
        "objectiveRevision": 1
      },
      "mode": "delayed",
      "checkpointKind": "delayed",
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "roleAssignments": [
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.d_prototype",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.d_prototype",
          "role": "delayed",
          "order": 0
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.d_artist",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.d_artist",
          "role": "delayed",
          "order": 1
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.d_archive",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.d_archive",
          "role": "delayed",
          "order": 2
        }
      ]
    },
    {
      "formId": "g3.form.recall.b.e",
      "formRevision": 2,
      "catalogVersion": "grammar-mission-pilot-v1",
      "objectiveRef": {
        "objectiveId": "g3.finished_past_vs_present",
        "objectiveRevision": 1
      },
      "mode": "delayed",
      "checkpointKind": "delayed",
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "roleAssignments": [
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.e_whale",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.e_whale",
          "role": "delayed",
          "order": 0
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.e_beekeeper",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.e_beekeeper",
          "role": "delayed",
          "order": 1
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.e_claim",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.e_claim",
          "role": "delayed",
          "order": 2
        }
      ]
    },
    {
      "formId": "g3.form.recall.a.maintenance.a",
      "formRevision": 1,
      "catalogVersion": "grammar-mission-pilot-v1",
      "objectiveRef": {
        "objectiveId": "g3.finished_past_vs_present",
        "objectiveRevision": 1
      },
      "mode": "maintenance",
      "checkpointKind": "maintenance",
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "roleAssignments": [
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.a_comet",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.a_comet",
          "role": "maintenance",
          "order": 0
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.a_ambulance",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.a_ambulance",
          "role": "maintenance",
          "order": 1
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.a_treaty",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.a_treaty",
          "role": "maintenance",
          "order": 2
        }
      ]
    },
    {
      "formId": "g3.form.recall.a.maintenance.b",
      "formRevision": 1,
      "catalogVersion": "grammar-mission-pilot-v1",
      "objectiveRef": {
        "objectiveId": "g3.finished_past_vs_present",
        "objectiveRevision": 1
      },
      "mode": "maintenance",
      "checkpointKind": "maintenance",
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "roleAssignments": [
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.b_eclipse",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.b_eclipse",
          "role": "maintenance",
          "order": 0
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.b_recipe",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.b_recipe",
          "role": "maintenance",
          "order": 1
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.b_island",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.b_island",
          "role": "maintenance",
          "order": 2
        }
      ]
    },
    {
      "formId": "g3.form.recall.a.maintenance.c",
      "formRevision": 1,
      "catalogVersion": "grammar-mission-pilot-v1",
      "objectiveRef": {
        "objectiveId": "g3.finished_past_vs_present",
        "objectiveRevision": 1
      },
      "mode": "maintenance",
      "checkpointKind": "maintenance",
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "roleAssignments": [
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.c_signal",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.c_signal",
          "role": "maintenance",
          "order": 0
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.c_orchard",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.c_orchard",
          "role": "maintenance",
          "order": 1
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.c_balloon",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.c_balloon",
          "role": "maintenance",
          "order": 2
        }
      ]
    },
    {
      "formId": "g3.form.recall.a.maintenance.d",
      "formRevision": 1,
      "catalogVersion": "grammar-mission-pilot-v1",
      "objectiveRef": {
        "objectiveId": "g3.finished_past_vs_present",
        "objectiveRevision": 1
      },
      "mode": "maintenance",
      "checkpointKind": "maintenance",
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "roleAssignments": [
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.d_clock",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.d_clock",
          "role": "maintenance",
          "order": 0
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.d_detector",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.d_detector",
          "role": "maintenance",
          "order": 1
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.d_orbit",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.d_orbit",
          "role": "maintenance",
          "order": 2
        }
      ]
    },
    {
      "formId": "g3.form.recall.a.maintenance.e",
      "formRevision": 1,
      "catalogVersion": "grammar-mission-pilot-v1",
      "objectiveRef": {
        "objectiveId": "g3.finished_past_vs_present",
        "objectiveRevision": 1
      },
      "mode": "maintenance",
      "checkpointKind": "maintenance",
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "roleAssignments": [
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.e_rocket",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.e_rocket",
          "role": "maintenance",
          "order": 0
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.e_hospital",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.e_hospital",
          "role": "maintenance",
          "order": 1
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.a.e_volcano",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.a.e_volcano",
          "role": "maintenance",
          "order": 2
        }
      ]
    },
    {
      "formId": "g3.form.recall.b.maintenance.a",
      "formRevision": 1,
      "catalogVersion": "grammar-mission-pilot-v1",
      "objectiveRef": {
        "objectiveId": "g3.finished_past_vs_present",
        "objectiveRevision": 1
      },
      "mode": "maintenance",
      "checkpointKind": "maintenance",
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "roleAssignments": [
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.a_tunnel",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.a_tunnel",
          "role": "maintenance",
          "order": 0
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.a_quarry",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.a_quarry",
          "role": "maintenance",
          "order": 1
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.a_summit",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.a_summit",
          "role": "maintenance",
          "order": 2
        }
      ]
    },
    {
      "formId": "g3.form.recall.b.maintenance.b",
      "formRevision": 1,
      "catalogVersion": "grammar-mission-pilot-v1",
      "objectiveRef": {
        "objectiveId": "g3.finished_past_vs_present",
        "objectiveRevision": 1
      },
      "mode": "maintenance",
      "checkpointKind": "maintenance",
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "roleAssignments": [
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.b_scene",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.b_scene",
          "role": "maintenance",
          "order": 0
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.b_harness",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.b_harness",
          "role": "maintenance",
          "order": 1
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.b_fair",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.b_fair",
          "role": "maintenance",
          "order": 2
        }
      ]
    },
    {
      "formId": "g3.form.recall.b.maintenance.c",
      "formRevision": 1,
      "catalogVersion": "grammar-mission-pilot-v1",
      "objectiveRef": {
        "objectiveId": "g3.finished_past_vs_present",
        "objectiveRevision": 1
      },
      "mode": "maintenance",
      "checkpointKind": "maintenance",
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "roleAssignments": [
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.c_emblem",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.c_emblem",
          "role": "maintenance",
          "order": 0
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.c_reef",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.c_reef",
          "role": "maintenance",
          "order": 1
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.c_lake",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.c_lake",
          "role": "maintenance",
          "order": 2
        }
      ]
    },
    {
      "formId": "g3.form.recall.b.maintenance.d",
      "formRevision": 1,
      "catalogVersion": "grammar-mission-pilot-v1",
      "objectiveRef": {
        "objectiveId": "g3.finished_past_vs_present",
        "objectiveRevision": 1
      },
      "mode": "maintenance",
      "checkpointKind": "maintenance",
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "roleAssignments": [
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.d_prototype",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.d_prototype",
          "role": "maintenance",
          "order": 0
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.d_artist",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.d_artist",
          "role": "maintenance",
          "order": 1
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.d_archive",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.d_archive",
          "role": "maintenance",
          "order": 2
        }
      ]
    },
    {
      "formId": "g3.form.recall.b.maintenance.e",
      "formRevision": 1,
      "catalogVersion": "grammar-mission-pilot-v1",
      "objectiveRef": {
        "objectiveId": "g3.finished_past_vs_present",
        "objectiveRevision": 1
      },
      "mode": "maintenance",
      "checkpointKind": "maintenance",
      "review": {
        "machine": "passed",
        "independentLanguage": "pending",
        "status": "draft",
        "reviewedRevision": null
      },
      "roleAssignments": [
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.e_whale",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.e_whale",
          "role": "maintenance",
          "order": 0
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.e_beekeeper",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.e_beekeeper",
          "role": "maintenance",
          "order": 1
        },
        {
          "itemRef": {
            "catalogVersion": "grammar-mission-pilot-v1",
            "itemId": "g3.recall.b.e_claim",
            "itemRevision": 2
          },
          "familyId": "g3.family.recall.b.e_claim",
          "role": "maintenance",
          "order": 2
        }
      ]
    }
  ]
});
export function ownerTestSourcePack() { return structuredClone(sourceSnapshot); }
