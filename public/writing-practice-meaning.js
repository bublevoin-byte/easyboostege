/* Individually authored Writing 37 micro-practice. See meaning-notes.md.
 * Feedback, explanations and apply actions in checkA/checkB are post-block content.
 * A correct choice describes this exercise only; it never grades the learner's email.
 */

export const meaningGoals = [
  {
    "id": "complete-answer",
    "title": "Ответить на всё, о чём спросили",
    "selfcheckStep": "answers",
    "objective": "Сопоставить ответ с вопросом и найти все запрошенные сведения.",
    "lesson": {
      "rule": "Раздели вопрос по смыслу: о ком или о чём спрашивают, какие сведения нужны? Найди в ответе каждую часть. Если спрашивают почему — объясни причину. Если просят только твоё предпочтение, достаточно ясно назвать его. Дополнительная подробность не заменяет пропущенную часть вопроса.",
      "examples": [
        {
          "id": "ca-example-1",
          "familyId": "ca-worked-first-job-location-time",
          "context": "Друг спрашивает: “Where did you get your first summer job, and when did you start?” Черновик: “I worked in a small bookshop.”",
          "prompt": "Что уже известно и чего не хватает?",
          "answer": "Место названо; время начала работы пропущено. Возможная правка: “I worked in a small bookshop. I started in June.”",
          "explanation": "Where относится к месту, а when — ко времени. Размер магазина не отвечает на when; для этого нужна отдельная деталь.",
          "apply": "В своём письме найди вопрос с двумя частями. Покажи, какие слова твоего ответа раскрывают каждую часть."
        },
        {
          "id": "ca-example-2",
          "familyId": "ca-worked-room-feature-preference",
          "context": "Друг спрашивает: “What do you like most about your room?” Ответ: “I like the large window most.”",
          "prompt": "Нужно ли дописать причину, чтобы ответить на этот вопрос?",
          "answer": "Предпочтение уже названо: большое окно. Причину можно добавить по желанию, но вопрос её не просит.",
          "explanation": "Проверь фактический вопрос. Здесь what, а не what and why; не создавай себе лишнее обязательное требование.",
          "apply": "Проверь вопрос о предпочтении в своём задании. Назови именно то, что нравится тебе; причину добавь, если её спрашивают или она помогает смыслу."
        }
      ]
    },
    "items": [
      {
        "id": "ca-p1",
        "phase": "practice",
        "familyId": "ca-practice-cafe-food-choice",
        "kind": "choice",
        "context": "Друг спрашивает: “What do you usually order at your school café?”",
        "prompt": "Какой фрагмент прямо отвечает на вопрос?",
        "options": [
          {
            "id": "a",
            "text": "I usually order vegetable soup.",
            "feedback": "Да: ты называешь еду, которую обычно заказываешь. Друг не просил ни оценку кафе, ни причину выбора."
          },
          {
            "id": "b",
            "text": "Our school café is bright and quite busy.",
            "feedback": "Это описание кафе. Читатель так и не узнает, что ты обычно заказываешь."
          },
          {
            "id": "c",
            "text": "I eat there with my friends every Tuesday.",
            "feedback": "Названы компания и день, но вопрос был о заказе. Частота посещений не заменяет название еды."
          }
        ],
        "correctOptionId": "a",
        "explanation": "Слово what здесь запрашивает конкретную еду или напиток. Короткий ответ может быть полным.",
        "apply": "Для одного вопроса друга подчеркни нужный тип сведений и найди точный ответ в своём письме."
      },
      {
        "id": "ca-p2",
        "phase": "practice",
        "familyId": "ca-practice-rainy-holiday-reason",
        "kind": "choice",
        "context": "“What did you do on the rainy day of your holiday, and why did you choose it?” Черновик: “I went to an indoor swimming pool.”",
        "prompt": "Какое продолжение дополняет недостающую часть?",
        "options": [
          {
            "id": "a",
            "text": "The pool is called Blue Water.",
            "feedback": "Это название бассейна. Оно не сообщает причину выбора этого занятия."
          },
          {
            "id": "b",
            "text": "I stayed there for about two hours.",
            "feedback": "Продолжительность понятна, но друг спрашивает о причине выбора. Ответ на why всё ещё отсутствует."
          },
          {
            "id": "c",
            "text": "I chose it because I could swim there in any weather.",
            "feedback": "Да: занятие уже названо, а теперь понятно, почему ты выбрал бассейн в дождливый день."
          }
        ],
        "correctOptionId": "c",
        "explanation": "Вопрос просит действие и причину. Новая деталь полезна только тогда, когда закрывает пропущенный смысл.",
        "apply": "Если в твоём задании есть why, проверь: причина выражена словами, а не оставлена читателю для догадки."
      },
      {
        "id": "ca-p3",
        "phase": "practice",
        "familyId": "ca-practice-festival-volunteer-duty-time",
        "kind": "choice",
        "context": "“What will you do as a volunteer at the school festival, and when does your work start?”",
        "prompt": "Какой ответ охватывает вопрос целиком?",
        "options": [
          {
            "id": "a",
            "text": "The school festival starts at ten. Lots of families are coming.",
            "feedback": "Время фестиваля не обязательно совпадает с началом твоей работы. Кроме того, твоя задача не названа."
          },
          {
            "id": "b",
            "text": "I will check tickets at the door. My work starts at nine.",
            "feedback": "Да: названы и твоя конкретная обязанность, и время начала твоей работы."
          },
          {
            "id": "c",
            "text": "I will show visitors to their seats and help them find their friends.",
            "feedback": "Обязанности описаны, но время начала работы не сообщено."
          }
        ],
        "correctOptionId": "b",
        "explanation": "Проверь не только what и when, но и то, к чему они относятся: здесь речь о работе волонтёра.",
        "apply": "Проверь, что даты, места и действия в твоём ответе относятся именно к человеку или событию из вопроса."
      },
      {
        "id": "ca-p4",
        "phase": "practice",
        "familyId": "ca-practice-library-borrowing-experience",
        "kind": "choice",
        "context": "“Have you ever borrowed an electronic book from a library?” Ответ: “No, I haven’t. I only borrow paper books.”",
        "prompt": "Что верно о полноте этого ответа?",
        "options": [
          {
            "id": "a",
            "text": "Нужно обязательно назвать приложение библиотеки.",
            "feedback": "О приложении не спрашивали. Отсутствие опыта можно сообщить прямо, без выдуманного названия сервиса."
          },
          {
            "id": "b",
            "text": "Нужно обязательно объяснить, почему электронные книги не нравятся.",
            "feedback": "Ни причина, ни неприязнь к электронным книгам не запрошены. Более того, ответ не утверждает, что они не нравятся."
          },
          {
            "id": "c",
            "text": "На вопрос ответили: такого опыта не было.",
            "feedback": "Да: No, I haven’t однозначно отвечает об опыте, а следующая фраза уточняет привычку."
          }
        ],
        "correctOptionId": "c",
        "explanation": "Отрицательный ответ тоже выполняет задачу, если ясно отвечает на поставленный вопрос.",
        "apply": "Если ты отвечаешь «нет» или «никогда», проверь, что это сказано ясно. Не придумывай опыт ради более длинного ответа."
      },
      {
        "id": "ca-a1",
        "phase": "checkA",
        "familyId": "ca-checka-cooking-teacher-method",
        "kind": "choice",
        "context": "“Who taught you to cook, and how did you practise?”",
        "prompt": "Выбери полный ответ на этот вопрос.",
        "options": [
          {
            "id": "a",
            "text": "My grandfather taught me. His meals are popular with the whole family.",
            "feedback": "Учитель назван, но популярность его еды не объясняет, как ты практиковался."
          },
          {
            "id": "b",
            "text": "My grandfather taught me. I practised by making dinner with him.",
            "feedback": "Да: понятно, кто учил и каким способом ты практиковался."
          },
          {
            "id": "c",
            "text": "I practised by making dinner. I can now prepare several kinds of soup.",
            "feedback": "Способ практики указан, но кто тебя учил, не сказано."
          }
        ],
        "correctOptionId": "b",
        "explanation": "Who и how запрашивают разные сведения: человека и способ практики.",
        "apply": "В своём письме проверь вопрос с who или how. Убедись, что ты отвечаешь о нужном человеке или способе, а не просто о результате."
      },
      {
        "id": "ca-a2",
        "phase": "checkA",
        "familyId": "ca-checka-skating-frequency-company",
        "kind": "choice",
        "context": "“How often do you go skating, and who do you go with?” Черновик: “I go skating with my cousin.”",
        "prompt": "Какой информации не хватает?",
        "options": [
          {
            "id": "a",
            "text": "Как часто автор ходит кататься.",
            "feedback": "Да: компания названа, но частота посещения катка, например once a week, не указана."
          },
          {
            "id": "b",
            "text": "Где находится каток.",
            "feedback": "Место могло бы быть дополнительной деталью, но в вопросе его нет."
          },
          {
            "id": "c",
            "text": "С кем автор ходит кататься.",
            "feedback": "Компания уже названа: with my cousin. Эту часть дописывать не требуется."
          }
        ],
        "correctOptionId": "a",
        "explanation": "Go skating with my cousin сообщает компанию, но не частоту: это может быть редко или часто.",
        "apply": "Если тебя спрашивают how often, найди ясное выражение частоты в своём ответе."
      },
      {
        "id": "ca-a3",
        "phase": "checkA",
        "familyId": "ca-checka-online-safety-advice-reason",
        "kind": "choice",
        "context": "“What should teenagers do to keep their online accounts safe, and why?”",
        "prompt": "Какой ответ раскрывает обе части?",
        "options": [
          {
            "id": "a",
            "text": "They should use strong passwords and change them when they need to.",
            "feedback": "Приведены действия, но не объяснено, почему они помогают. Второй совет не заменяет причину."
          },
          {
            "id": "b",
            "text": "They should use strong passwords because simple ones are easier to guess.",
            "feedback": "Да: есть конкретный совет и причина, по которой он помогает защитить учётную запись."
          },
          {
            "id": "c",
            "text": "Online accounts can contain private photos and messages from friends.",
            "feedback": "Названо содержимое аккаунтов, но нет конкретного совета и объяснения выбранного действия."
          }
        ],
        "correctOptionId": "b",
        "explanation": "В ответе на what should they do and why нужны действие и его смысл, а не просто два факта по теме.",
        "apply": "В ответе с советом проверь, что твоя причина объясняет именно предложенное действие."
      },
      {
        "id": "ca-a4",
        "phase": "checkA",
        "familyId": "ca-checka-pet-adoption-place-date",
        "kind": "choice",
        "context": "“Where did your family find your dog, and when did you bring it home?” Черновик: “We found him at an animal shelter.”",
        "prompt": "Какое предложение завершит ответ на вопрос?",
        "options": [
          {
            "id": "a",
            "text": "We brought him home last autumn.",
            "feedback": "Да: место уже указано, а теперь названо время, когда собаку привезли домой."
          },
          {
            "id": "b",
            "text": "He is very friendly with everyone in our family.",
            "feedback": "Характер собаки не отвечает на вопрос о времени её появления дома."
          },
          {
            "id": "c",
            "text": "The shelter is outside our town, near a small forest.",
            "feedback": "Это уточняет место, но время возвращения с собакой всё ещё не названо."
          }
        ],
        "correctOptionId": "a",
        "explanation": "Дополнение должно отвечать на оставшуюся часть when, а не расширять уже данный ответ where.",
        "apply": "Найди в своём ответе добавленные подробности. Проверь, не занимают ли они место пропущенной части вопроса."
      },
      {
        "id": "ca-b1",
        "phase": "checkB",
        "familyId": "ca-checkb-exchange-city-two-attractions",
        "kind": "choice",
        "context": "“Which two places in your city would you show an exchange student?” Черновик: “I would show them our old castle. It has a great view of the river.”",
        "prompt": "Чего не хватает для полного ответа?",
        "options": [
          {
            "id": "a",
            "text": "Причины, почему с замка видна река.",
            "feedback": "Такую причину не спрашивали. Вид на реку уже служит подробностью об одном месте."
          },
          {
            "id": "b",
            "text": "Более точного описания старого замка.",
            "feedback": "Замок уже назван. Ещё одно его свойство не превратит его в два места."
          },
          {
            "id": "c",
            "text": "Второго места, которое автор хочет показать.",
            "feedback": "Да: two places требует двух мест. Вид на реку в данном ответе — свойство замка, а не отдельно предложенное место."
          }
        ],
        "correctOptionId": "c",
        "explanation": "Количество тоже часть смысла вопроса. Две фразы об одном месте не равны двум местам.",
        "apply": "Проверь слова two, several и другие указания на количество в своём задании. Сопоставь их с тем, что действительно перечислено."
      },
      {
        "id": "ca-b2",
        "phase": "checkB",
        "familyId": "ca-checkb-cinema-genre-personal-preference",
        "kind": "choice",
        "context": "“What kind of films do you prefer?” Ответ: “I prefer comedies.”",
        "prompt": "Как оценить только полноту ответа на этот вопрос?",
        "options": [
          {
            "id": "a",
            "text": "Ответ неполный без причины предпочтения.",
            "feedback": "В этом вопросе нет why. Причина может дополнить ответ, но не является пропущенной запрошенной частью."
          },
          {
            "id": "b",
            "text": "Предпочтение выражено, запрошенная информация есть.",
            "feedback": "Да: автор прямо назвал предпочитаемый жанр. Причину и название фильма этот вопрос не требует."
          },
          {
            "id": "c",
            "text": "Ответ неполный без названия последнего просмотренного фильма.",
            "feedback": "Последний просмотр и предпочитаемый жанр — разные сведения. Вопрос просит только жанр."
          }
        ],
        "correctOptionId": "b",
        "explanation": "Не измеряй полноту длиной: она зависит от того, передана ли запрошенная информация.",
        "apply": "В своём ответе о вкусах найди явное личное предпочтение. Добавляй детали осмысленно, а не по правилу «каждому ответу нужна причина»."
      },
      {
        "id": "ca-b3",
        "phase": "checkB",
        "familyId": "ca-checkb-design-course-skill-future-use",
        "kind": "choice",
        "context": "“What did you learn on the design course, and how will you use this skill?”",
        "prompt": "Какой ответ соответствует обеим частям?",
        "options": [
          {
            "id": "a",
            "text": "I learned to make posters. The course had ten lessons and a friendly teacher.",
            "feedback": "Навык назван, но сведения о курсе не говорят о будущем применении навыка."
          },
          {
            "id": "b",
            "text": "I will help with our school concert. I am very happy that I took the course.",
            "feedback": "Планы упомянуты, но непонятно, чему именно автор научился и каким навыком поможет концерту."
          },
          {
            "id": "c",
            "text": "I learned to make posters. I will design one for our school concert.",
            "feedback": "Да: указан освоенный навык и конкретный способ, которым автор собирается его применить."
          }
        ],
        "correctOptionId": "c",
        "explanation": "Здесь важно связать прошлое обучение и будущее действие: this skill отсылает к названному навыку.",
        "apply": "Проверь указатели this, it и they в вопросе и своём ответе: понятно ли, к чему они относятся?"
      },
      {
        "id": "ca-b4",
        "phase": "checkB",
        "familyId": "ca-checkb-neighbourhood-travel-school-weekend",
        "kind": "choice",
        "context": "“How do you get to school, and how do you travel around town at weekends?”",
        "prompt": "Выбери ответ, который раскрывает оба случая.",
        "options": [
          {
            "id": "a",
            "text": "I walk to school, but at weekends I usually take a bus around town.",
            "feedback": "Да: названы способы передвижения для двух разных ситуаций из вопроса."
          },
          {
            "id": "b",
            "text": "I walk to school with my neighbour. We leave home at eight every morning.",
            "feedback": "Школьный путь описан, но передвижение по городу в выходные не раскрыто."
          },
          {
            "id": "c",
            "text": "I take a bus around town at weekends. There is a stop very close to our house.",
            "feedback": "О выходных сказано, а способ добраться до школы не указан."
          }
        ],
        "correctOptionId": "a",
        "explanation": "Повтор how не означает повтор вопроса: меняется ситуация, и ответ нужен для каждой.",
        "apply": "Если вопрос сопоставляет два случая, проверь, что в письме не описан только один из них."
      }
    ]
  },
  {
    "id": "relevant-question",
    "title": "Спросить о новой детали по теме",
    "selfcheckStep": "questions",
    "objective": "Выбрать вопрос, который относится к указанной теме, запрашивает неизвестное и не повторяет другой вопрос.",
    "lesson": {
      "rule": "Тему своих вопросов возьми из инструкции после письма друга. Затем прочитай, что уже известно. Для каждого вопроса назови конкретную новую деталь; проверь, не спрашивает ли другой твой вопрос о том же. Разные слова могут запрашивать одну информацию.",
      "examples": [
        {
          "id": "rq-example-1",
          "familyId": "rq-worked-skatepark-opening-facilities",
          "context": "Друг пишет: “A new skate park opened in our town on Monday.” Инструкция: “Ask three questions about the new skate park.”",
          "prompt": "Сравни: “When did the park open?” и “What equipment does the park have?”",
          "answer": "Второй вопрос узнаёт оборудование парка. Дата открытия уже названа: on Monday.",
          "explanation": "Оба вопроса грамматически похожи на вопросы по теме, но лишь один запрашивает неизвестную деталь.",
          "apply": "Прежде чем писать вопросы, выдели в письме друга уже сообщённые сведения о нужной теме."
        },
        {
          "id": "rq-example-2",
          "familyId": "rq-worked-concert-location-duplicate",
          "context": "Нужно спросить о концерте друга. Уже написано: “Where was the concert held?” Следующий вопрос: “Was the concert in your school hall?”",
          "prompt": "Почему второй вопрос стоит заменить?",
          "answer": "Оба спрашивают о месте. Новая деталь: “How long did the concert last?”",
          "explanation": "Общий вопрос и вариант с предположением могут дублировать друг друга. Изменение формы не создаёт новую информацию.",
          "apply": "Рядом со своими тремя вопросами кратко запиши по-русски, что узнаешь: например, место, участники, длительность. Сравни смыслы."
        }
      ]
    },
    "items": [
      {
        "id": "rq-p1",
        "phase": "practice",
        "familyId": "rq-practice-language-camp-activities",
        "kind": "choice",
        "context": "“I spent two weeks at a language camp in July. We had English lessons every morning.” Инструкция: “Ask three questions about the language camp.”",
        "prompt": "Какой вопрос узнаёт новую деталь нужной темы?",
        "options": [
          {
            "id": "a",
            "text": "How long did you stay at the camp?",
            "feedback": "Продолжительность уже названа: two weeks. Вопрос не добавляет новой информации."
          },
          {
            "id": "b",
            "text": "Which subject do you like most at school?",
            "feedback": "Это общий вопрос о школе. Инструкция просит сведения о конкретном языковом лагере."
          },
          {
            "id": "c",
            "text": "What activities did you do at the camp after lessons?",
            "feedback": "Да: занятия после уроков ещё не описаны, и вопрос относится к этому лагерю."
          }
        ],
        "correctOptionId": "c",
        "explanation": "Нужная деталь должна одновременно относиться к теме и оставаться неизвестной.",
        "apply": "Проверь один свой вопрос: ответ на него уже есть в письме друга или его ещё предстоит узнать?"
      },
      {
        "id": "rq-p2",
        "phase": "practice",
        "familyId": "rq-practice-podcast-production-team",
        "kind": "choice",
        "context": "“I have started a school podcast about books.” Инструкция: “Ask three questions about the podcast.” Уже написано: “How often will you release an episode?”",
        "prompt": "Какой следующий вопрос добавляет другую деталь?",
        "options": [
          {
            "id": "a",
            "text": "Who helps you record the podcast?",
            "feedback": "Да: вопрос узнаёт команду записи, а первый — частоту. Это разные ещё не названные детали."
          },
          {
            "id": "b",
            "text": "Will you release a new episode every week?",
            "feedback": "Это снова частота выпусков, о которой уже спрашивает первый вопрос."
          },
          {
            "id": "c",
            "text": "What is your podcast about?",
            "feedback": "Тема уже названа: books. Этот вопрос запрашивает известное."
          }
        ],
        "correctOptionId": "a",
        "explanation": "Сверяй новый вопрос и с письмом друга, и со своими уже написанными вопросами.",
        "apply": "У своих вопросов сравни пары: если оба получат почти один и тот же ответ, замени один."
      },
      {
        "id": "rq-p3",
        "phase": "practice",
        "familyId": "rq-practice-theatre-play-role",
        "kind": "choice",
        "context": "“Our school play is next Friday. I’m acting in it.” Инструкция: “Ask three questions about the school play.”",
        "prompt": "Выбери вопрос по заданной теме с неизвестным ответом.",
        "options": [
          {
            "id": "a",
            "text": "Which character are you playing?",
            "feedback": "Да: роль друга относится к этой постановке и ещё не сообщена."
          },
          {
            "id": "b",
            "text": "When is your school play?",
            "feedback": "Дата уже известна: next Friday. Лучше узнать другой аспект постановки."
          },
          {
            "id": "c",
            "text": "Do you usually watch films at home?",
            "feedback": "Домашний просмотр фильмов не относится к конкретному школьному спектаклю."
          }
        ],
        "correctOptionId": "a",
        "explanation": "Не достаточно остаться в широкой области развлечений: вопрос должен относиться к указанному событию.",
        "apply": "Проверь, не спрашиваешь ли ты о широкой теме вместо конкретной поездки, события или предмета из инструкции."
      },
      {
        "id": "rq-p4",
        "phase": "practice",
        "familyId": "rq-practice-science-kit-first-experiment",
        "kind": "choice",
        "context": "“I borrowed a science kit from our teacher. We have to return it on Monday.” Инструкция: “Ask three questions about the science kit.”",
        "prompt": "Какой вопрос стоит добавить?",
        "options": [
          {
            "id": "a",
            "text": "Who lent you the science kit?",
            "feedback": "Источник набора известен: our teacher. Это повтор уже сообщённого."
          },
          {
            "id": "b",
            "text": "What experiment will you do with the kit first?",
            "feedback": "Да: запрашивается ещё неизвестное использование именно этого набора."
          },
          {
            "id": "c",
            "text": "When do you have to give the kit back?",
            "feedback": "Срок возврата уже назван: on Monday. Вопрос по теме, но новой информации не даёт."
          }
        ],
        "correctOptionId": "b",
        "explanation": "Даже точный вопрос по теме может не выполнять задачу, если ответ уже дан.",
        "apply": "Сопоставь формулировки: return и give back могут означать одно и то же. Не спрашивай известное другими словами."
      },
      {
        "id": "rq-a1",
        "phase": "checkA",
        "familyId": "rq-checka-repair-cafe-skills",
        "kind": "choice",
        "context": "“Last Saturday I helped at a repair café, where volunteers repair broken things. I worked on two bicycles.” Инструкция: “Ask three questions about the repair café.”",
        "prompt": "Выбери подходящий вопрос.",
        "options": [
          {
            "id": "a",
            "text": "How many bicycles did you work on?",
            "feedback": "Количество уже сообщено: two. Вопрос повторяет известную деталь."
          },
          {
            "id": "b",
            "text": "Which cafés do you usually visit with friends?",
            "feedback": "Вопрос о привычных кафе уходит от события, где волонтёры ремонтировали вещи."
          },
          {
            "id": "c",
            "text": "What new repair skills did you learn there?",
            "feedback": "Да: работу над велосипедами друг упомянул, но новые навыки ремонта не назвал. Вопрос просит рассказать именно о навыках."
          }
        ],
        "correctOptionId": "c",
        "explanation": "Сначала установи смысл события в контексте. Слово café не делает вопрос о любых кафе подходящим.",
        "apply": "В своём вопросе проверь смысл ключевого слова по контексту письма, а не только его знакомое значение."
      },
      {
        "id": "rq-a2",
        "phase": "checkA",
        "familyId": "rq-checka-museum-night-age-access",
        "kind": "choice",
        "context": "“I’m going to a special night at the science museum.” Инструкция: “Ask three questions about the museum night.” Уже написано: “How can visitors get to the museum?”",
        "prompt": "Какой вопрос добавляет отдельную новую деталь?",
        "options": [
          {
            "id": "a",
            "text": "Can visitors get there by bus?",
            "feedback": "Это ещё один вопрос о способе добраться до музея, который уже запрашивается."
          },
          {
            "id": "b",
            "text": "Can children take part in the museum night?",
            "feedback": "Да: допустимый возраст участников — отдельная неизвестная деталь события."
          },
          {
            "id": "c",
            "text": "What is your favourite school subject?",
            "feedback": "Любимый предмет не является деталью музейного вечера."
          }
        ],
        "correctOptionId": "b",
        "explanation": "Вопрос о доступе детей к событию отличается от вопроса о дороге к месту его проведения.",
        "apply": "Для каждого своего вопроса назови отдельную информацию, которую он даст адресату сообщить."
      },
      {
        "id": "rq-a3",
        "phase": "checkA",
        "familyId": "rq-checka-charity-walk-distance",
        "kind": "choice",
        "context": "“Our class joined a charity walk in the hills to raise money for an animal shelter.” Инструкция: “Ask three questions about the charity walk.”",
        "prompt": "Какой вопрос соответствует инструкции?",
        "options": [
          {
            "id": "a",
            "text": "How far did you walk?",
            "feedback": "Да: длина маршрута ещё не названа и относится к этому походу."
          },
          {
            "id": "b",
            "text": "What kind of pet would you like to have?",
            "feedback": "Это личное предпочтение о питомцах, а не информация о благотворительном походе."
          },
          {
            "id": "c",
            "text": "Why did your class raise money?",
            "feedback": "Цель сбора уже названа: помощь animal shelter. В данном контексте вопрос повторяет её."
          }
        ],
        "correctOptionId": "a",
        "explanation": "Связь темы с животными не разрешает заменить вопросы о походе вопросами о любых питомцах.",
        "apply": "Проверь, что ассоциация с темой не увела тебя к другому предмету разговора."
      },
      {
        "id": "rq-a4",
        "phase": "checkA",
        "familyId": "rq-checka-school-garden-work-roles",
        "kind": "choice",
        "context": "“Our gardening club planted trees beside the school.” Инструкция: “Ask three questions about the tree-planting day.” Уже написано: “How many people helped?”",
        "prompt": "Выбери вопрос о другой неизвестной детали.",
        "options": [
          {
            "id": "a",
            "text": "Were there more than twenty helpers?",
            "feedback": "Это снова количество помощников. Новый предел в вопросе не создаёт отдельной детали."
          },
          {
            "id": "b",
            "text": "Did you plant the trees beside your school?",
            "feedback": "Место посадки уже сообщено прямо. Этот вопрос не добавляет неизвестного."
          },
          {
            "id": "c",
            "text": "What jobs did you do during the tree-planting day?",
            "feedback": "Да: вопрос о задачах друга дополняет вопрос о числе участников."
          }
        ],
        "correctOptionId": "c",
        "explanation": "Вопрос с числом и вопрос how many могут дублировать друг друга, хотя выглядят по-разному.",
        "apply": "Проверь вопросы с предположением: не повторяют ли они более общий вопрос, который ты уже написал?"
      },
      {
        "id": "rq-b1",
        "phase": "checkB",
        "familyId": "rq-checkb-robot-tournament-team-size",
        "kind": "choice",
        "context": "“Our team won a robot tournament last month.” Инструкция: “Ask three questions about the robot tournament.”",
        "prompt": "Какой вопрос запрашивает нужную новую информацию?",
        "options": [
          {
            "id": "a",
            "text": "Did your team win the tournament?",
            "feedback": "Результат уже сообщён: won. Вопрос просит подтвердить известное."
          },
          {
            "id": "b",
            "text": "How many teams competed?",
            "feedback": "Да: число участвовавших команд ещё неизвестно и относится к турниру."
          },
          {
            "id": "c",
            "text": "When was the robot tournament?",
            "feedback": "Время уже названо: last month. Оно не является новой деталью."
          }
        ],
        "correctOptionId": "b",
        "explanation": "Упоминание победы не сообщает состав или число соперников; это можно спросить отдельно.",
        "apply": "В своём задании отдели известный результат события от остальных ещё неизвестных деталей."
      },
      {
        "id": "rq-b2",
        "phase": "checkB",
        "familyId": "rq-checkb-video-course-tool-choice",
        "kind": "choice",
        "context": "“I’m taking a video-editing course online.” Инструкция: “Ask three questions about the course.” Уже написано: “How much does the course cost?”",
        "prompt": "Какой следующий вопрос добавляет новую деталь курса?",
        "options": [
          {
            "id": "a",
            "text": "Which program do you use on the course?",
            "feedback": "Да: инструмент обучения ещё не назван. Это отдельная деталь, отличная от стоимости."
          },
          {
            "id": "b",
            "text": "Is the course free?",
            "feedback": "Это снова вопрос о стоимости. Он дублирует уже написанный вопрос; проблема здесь в повторе, а не в запрете спрашивать о цене курса."
          },
          {
            "id": "c",
            "text": "Do you study online or in a classroom?",
            "feedback": "Формат известен: online. Читателю не нужно сообщать его повторно."
          }
        ],
        "correctOptionId": "a",
        "explanation": "Вопрос о цене курса уместен в этом контексте, но два вопроса о цене не дают двух разных деталей.",
        "apply": "Сверяй вопросы по смыслу. Не применяй универсальный запрет на цену; учитывай предмет разговора и уже заданные вопросы."
      },
      {
        "id": "rq-b3",
        "phase": "checkB",
        "familyId": "rq-checkb-astronomy-club-equipment",
        "kind": "choice",
        "context": "“I joined an astronomy club. We meet at school on Fridays.” Инструкция: “Ask three questions about the astronomy club.”",
        "prompt": "Какой вопрос лучше выполняет эту задачу?",
        "options": [
          {
            "id": "a",
            "text": "Where does the astronomy club meet?",
            "feedback": "Место встреч уже названо: at school. Это вопрос об известном."
          },
          {
            "id": "b",
            "text": "Does the club have a telescope?",
            "feedback": "Да: оборудование клуба относится к теме, а наличие телескопа ещё не сообщено."
          },
          {
            "id": "c",
            "text": "How do you get to school every morning?",
            "feedback": "Обычная дорога в школу сама по себе не запрашивает информацию об астрономическом клубе."
          }
        ],
        "correctOptionId": "b",
        "explanation": "Место проведения известно, но оно не сообщает, какое оборудование есть у клуба. Это отдельная деталь.",
        "apply": "Проверь, что связь каждого вопроса с темой понятна из самой фразы, а не только из твоего намерения."
      },
      {
        "id": "rq-b4",
        "phase": "checkB",
        "familyId": "rq-checkb-class-magazine-interviewee",
        "kind": "choice",
        "context": "“We published the first issue of our class magazine yesterday. It includes interviews.” Инструкция: “Ask three questions about the magazine.” Уже написано: “How many pages does it have?”",
        "prompt": "Выбери ещё один подходящий вопрос.",
        "options": [
          {
            "id": "a",
            "text": "Is the first issue longer than ten pages?",
            "feedback": "Длина выпуска в страницах уже запрашивается. Эта форма повторяет смысл первого вопроса."
          },
          {
            "id": "b",
            "text": "When did you publish the first issue?",
            "feedback": "Дата публикации уже названа: yesterday. Новая деталь не запрашивается."
          },
          {
            "id": "c",
            "text": "Who did you interview for the first issue?",
            "feedback": "Да: наличие интервью известно, но собеседники ещё не названы. Вопрос добавляет отдельную деталь."
          }
        ],
        "correctOptionId": "c",
        "explanation": "Общее упоминание интервью оставляет конкретных участников неизвестными; о них можно спросить.",
        "apply": "Найди в письме друга общее сообщение и сформулируй вопрос о действительно не названной подробности."
      }
    ]
  },
  {
    "id": "email-contact",
    "title": "Поддержать общение в письме",
    "selfcheckStep": "email",
    "objective": "Различить благодарность или радость от письма, надежду на ответ и уместные элементы личной переписки.",
    "lesson": {
      "rule": "У разных частей письма разные задачи: обращение к другу; благодарность за его письмо или радость от него; надежда на дальнейший контакт; дружеское завершение; подпись своим именем. Одно не заменяет другое. Формулы могут различаться. Причина, почему ты заканчиваешь письмо, и ссылка на прошлую переписку не обязательны.",
      "examples": [
        {
          "id": "ec-example-1",
          "familyId": "ec-worked-functions-opening-versus-ending",
          "context": "Начало: “Thanks for your email.” Конец: “Hope to hear from you soon.\nBest wishes,\nAlex”",
          "prompt": "Какую работу выполняют эти фразы?",
          "answer": "Начало благодарит за полученное письмо. Hope to hear from you soon выражает надежду на ответ. Best wishes — завершающая фраза, Alex — подпись автора.",
          "explanation": "Не считай любую вежливую фразу заменой всем остальным: здесь выражены разные функции.",
          "apply": "В своём письме найди отдельные слова для благодарности или радости, ожидания ответа, завершения и подписи."
        },
        {
          "id": "ec-example-2",
          "familyId": "ec-worked-first-exchange-no-past-history",
          "context": "Это первое письмо от нового друга. Начало ответа: “Hello Chris,\nGreat to hear from you!”",
          "prompt": "Нужно ли придумывать прошлую переписку?",
          "answer": "Нет. Радость от полученного письма уже выражена. Фразу “I enjoyed your last email too” добавлять ради шаблона не нужно.",
          "explanation": "Ссылка на прошлые контакты не обязательна. Письмо должно соответствовать ситуации, а не вымышленной истории общения.",
          "apply": "Удали выдуманные прошлые встречи или письма, если вставил их только ради заученного вступления."
        }
      ]
    },
    "items": [
      {
        "id": "ec-p1",
        "phase": "practice",
        "familyId": "ec-practice-gift-thanks-versus-email-thanks",
        "kind": "choice",
        "context": "Друг прислал письмо и раньше подарил тебе блокнот. В начале ответа ты написал: “Thanks for the notebook.”",
        "prompt": "Какая фраза добавит благодарность именно за полученное письмо?",
        "options": [
          {
            "id": "a",
            "text": "I use the notebook at school.",
            "feedback": "Это рассказ о подарке. Он не выражает благодарность за письмо."
          },
          {
            "id": "b",
            "text": "Thanks for your message.",
            "feedback": "Да: message в этом контексте относится к полученному письму, и благодарность направлена именно на него."
          },
          {
            "id": "c",
            "text": "The notebook was a lovely gift.",
            "feedback": "Подарок оценён, но получение письма всё ещё не отмечено."
          }
        ],
        "correctOptionId": "b",
        "explanation": "Благодарность за вещь и благодарность за сообщение имеют разные объекты. Проверь, за что именно благодаришь.",
        "apply": "Найди в своём вступлении объект благодарности. Это письмо друга или что-то другое?"
      },
      {
        "id": "ec-p2",
        "phase": "practice",
        "familyId": "ec-practice-future-contact-versus-good-luck",
        "kind": "choice",
        "context": "В конце письма о школьных экзаменах стоит: “Good luck with your exams!”",
        "prompt": "Какая фраза добавит надежду получить ответ от друга?",
        "options": [
          {
            "id": "a",
            "text": "I hope your exams go well.",
            "feedback": "Это ещё одно пожелание удачи на экзаменах. Оно не выражает ожидание дальнейшей переписки."
          },
          {
            "id": "b",
            "text": "Best wishes,",
            "feedback": "Это подходящая завершающая фраза, но сама по себе она не просит ответа и не выражает надежду на контакт."
          },
          {
            "id": "c",
            "text": "Email me when you have time.",
            "feedback": "Да: ты приглашаешь друга написать тебе, сохраняя дружеский тон."
          }
        ],
        "correctOptionId": "c",
        "explanation": "Пожелание удачи, надежда на ответ и завершающая фраза выполняют разные функции.",
        "apply": "В своём конце письма отдели пожелание другу от фразы о дальнейшей переписке. Проверь наличие второй."
      },
      {
        "id": "ec-p3",
        "phase": "practice",
        "familyId": "ec-practice-personal-signoff-versus-business",
        "kind": "choice",
        "context": "Друг написал: “I had a great holiday by the sea.” Ты заканчиваешь ответ ему. Перед подписью нужна завершающая фраза.",
        "prompt": "Какой вариант подходит для этого личного письма?",
        "options": [
          {
            "id": "a",
            "text": "All the best,",
            "feedback": "Да: это обычное дружеское завершение перед именем автора."
          },
          {
            "id": "b",
            "text": "Dear Sir or Madam,",
            "feedback": "Это официальное обращение к неизвестному адресату. Оно не подходит ни другу, ни месту перед подписью."
          },
          {
            "id": "c",
            "text": "Yours faithfully,",
            "feedback": "Это официальное завершение. Для заданного личного письма другу выбери дружескую формулу."
          }
        ],
        "correctOptionId": "a",
        "explanation": "Завершение соотносится с отношениями между адресатами: здесь это дружеская переписка.",
        "apply": "Проверь формулу перед своей подписью: подходит ли она письму знакомому другу?"
      },
      {
        "id": "ec-p4",
        "phase": "practice",
        "familyId": "ec-practice-signature-sender-identity",
        "kind": "choice",
        "context": "Тебя зовут Sasha. Ты отвечаешь на письмо от Jamie. Последние строки: “Best wishes,\n…”",
        "prompt": "Что поставить вместо многоточия?",
        "options": [
          {
            "id": "a",
            "text": "Sasha",
            "feedback": "Да: автор ответа — Sasha, поэтому в подписи стоит это имя."
          },
          {
            "id": "b",
            "text": "Jamie",
            "feedback": "Это имя получателя. В подписи нужно имя автора ответного письма."
          },
          {
            "id": "c",
            "text": "Your friend",
            "feedback": "Эта фраза сообщает отношение к адресату, но не заменяет имя автора в подписи."
          }
        ],
        "correctOptionId": "a",
        "explanation": "В обращении называют адресата, а в подписи — автора. Не переноси имя друга в обе позиции.",
        "apply": "Сверь обращение и подпись в своём письме: первое относится к другу, второе — к тебе."
      },
      {
        "id": "ec-a1",
        "phase": "checkA",
        "familyId": "ec-checka-writer-promise-versus-inviting-reply",
        "kind": "choice",
        "context": "Конец ответа о велопоездке: “I will write again after the trip.\nBest wishes,\nMisha”",
        "prompt": "Какое утверждение точно описывает фразу “I will write again after the trip”?",
        "options": [
          {
            "id": "a",
            "text": "Она уже выражает надежду получить ответ от друга.",
            "feedback": "Здесь автор обещает своё действие. Ожидание сообщения от друга не выражено."
          },
          {
            "id": "b",
            "text": "Она заменяет имя автора в подписи.",
            "feedback": "Предложение о будущей поездке не выполняет функцию подписи. Имя Misha в тексте уже стоит отдельно."
          },
          {
            "id": "c",
            "text": "Она обещает письмо от автора, но ещё не выражает надежду на ответ друга.",
            "feedback": "Да: I will write относится к действию автора. Для надежды на ответ нужна отдельная подходящая фраза, например Write back soon."
          }
        ],
        "correctOptionId": "c",
        "explanation": "Посмотри, кто должен написать: I will write — я напишу; write back — ответь мне.",
        "apply": "В своей фразе о дальнейшем общении проверь, выражена ли надежда на сообщение друга."
      },
      {
        "id": "ec-a2",
        "phase": "checkA",
        "familyId": "ec-checka-greeting-wrong-recipient-from-template",
        "kind": "choice",
        "context": "Письмо в задании начинается “From: Molly”. В твоём ответе осталось из старого черновика: “Dear Ben,\nThanks for your email.”",
        "prompt": "Что нужно исправить в приведённом фрагменте?",
        "options": [
          {
            "id": "a",
            "text": "Заменить Dear на обязательное Hello.",
            "feedback": "Dear — допустимое дружеское обращение. Ошибка не в этом слове."
          },
          {
            "id": "b",
            "text": "Заменить имя Ben на Molly.",
            "feedback": "Да: нужно обратиться к фактическому отправителю письма, а не к адресату прежнего черновика."
          },
          {
            "id": "c",
            "text": "Убрать благодарность за письмо.",
            "feedback": "Благодарность уместна. Её удаление не исправит ошибку в имени адресата."
          }
        ],
        "correctOptionId": "b",
        "explanation": "Заученное начало нужно сверять с конкретным заданием, особенно имя адресата.",
        "apply": "Сверь имя в своём обращении с полем From или подписью друга в задании."
      },
      {
        "id": "ec-a3",
        "phase": "checkA",
        "familyId": "ec-checka-receiving-news-hear-from",
        "kind": "choice",
        "context": "Автор хочет сказать, что рад полученному письму о школьном обмене. Он написал: “I was glad to hear you.”",
        "prompt": "Выбери подходящую правку для нужного смысла.",
        "options": [
          {
            "id": "a",
            "text": "I was glad to hear your voice.",
            "feedback": "Это радость от того, что услышал голос. В условии речь о полученном письме, а не разговоре."
          },
          {
            "id": "b",
            "text": "I was glad about my school.",
            "feedback": "Здесь изменён предмет радости: собственная школа вместо письма друга."
          },
          {
            "id": "c",
            "text": "I was glad to hear from you.",
            "feedback": "Да: hear from you передаёт получение сообщения от друга. From сохраняет нужный смысл."
          }
        ],
        "correctOptionId": "c",
        "explanation": "Hear you относится к тому, чтобы услышать человека; hear from you — получить от него весточку.",
        "apply": "Если ты используешь hear во вступлении или в надежде на ответ, проверь нужную формулу hear from you."
      },
      {
        "id": "ec-a4",
        "phase": "checkA",
        "familyId": "ec-checka-ending-without-invented-departure",
        "kind": "choice",
        "context": "Письмо заканчивается: “Hope to hear from you soon.\nBest wishes,\nNina” Автор не объяснил, почему заканчивает писать.",
        "prompt": "Как поступить с этим завершением?",
        "options": [
          {
            "id": "a",
            "text": "Можно оставить: причина окончания письма не обязательна.",
            "feedback": "Да: здесь есть надежда на ответ, дружеская завершающая фраза и имя. Выдуманная срочная причина не нужна."
          },
          {
            "id": "b",
            "text": "Обязательно добавить, что пора делать домашнее задание.",
            "feedback": "Такое предложение допустимо, если уместно, но оно не обязательно. Не придумывай причину ради шаблона."
          },
          {
            "id": "c",
            "text": "Заменить надежду на ответ фразой о нехватке времени.",
            "feedback": "Причина завершения не заменяет надежду на контакт. Эта замена уберёт уже выполненную функцию."
          }
        ],
        "correctOptionId": "a",
        "explanation": "Проверяй требуемые функции завершения, а не наличие каждой строки из заученного образца.",
        "apply": "Посмотри на конец своего письма. Сохрани надежду на ответ и завершение; объяснение ухода добавляй только при необходимости."
      },
      {
        "id": "ec-b1",
        "phase": "checkB",
        "familyId": "ec-checkb-anticipatory-thanks-versus-received-message",
        "kind": "choice",
        "context": "В письме об обмене школьными фотографиями ты просишь прислать новый снимок и пишешь: “Thanks in advance for the photo.”",
        "prompt": "Что нужно добавить, если пока нигде не отмечено получение письма друга?",
        "options": [
          {
            "id": "a",
            "text": "Please send a clear photo.",
            "feedback": "Это уточнение просьбы о будущем снимке, а не реакция на уже полученное письмо."
          },
          {
            "id": "b",
            "text": "It was great to get your email.",
            "feedback": "Да: фраза выражает радость от полученного письма. Благодарность заранее за будущий снимок делала другую работу."
          },
          {
            "id": "c",
            "text": "I will send my photo tomorrow.",
            "feedback": "Это обещание автора, которое не выражает реакцию на полученное письмо друга."
          }
        ],
        "correctOptionId": "b",
        "explanation": "Проверь и объект, и время: благодарность за будущую помощь не сообщает радость от уже пришедшего письма.",
        "apply": "Если во вступлении есть благодарность, проверь, относится ли она к уже полученному письму."
      },
      {
        "id": "ec-b2",
        "phase": "checkB",
        "familyId": "ec-checkb-full-forms-in-personal-email",
        "kind": "choice",
        "context": "Начало ответа: “Hi Alex,\nThank you for your email. I am happy to hear from you.”",
        "prompt": "Что верно об этом вступлении?",
        "options": [
          {
            "id": "a",
            "text": "Благодарность отсутствует, потому что написано Thank you вместо Thanks.",
            "feedback": "Thank you for your email прямо выражает благодарность. Короткая форма Thanks не является единственной допустимой."
          },
          {
            "id": "b",
            "text": "Нужно убрать I am, иначе личное письмо недопустимо.",
            "feedback": "Полная форма I am сама по себе не делает письмо неправильным по стилю. Сокращение возможно, но не обязательно."
          },
          {
            "id": "c",
            "text": "Благодарность и радость от письма выражены; сокращения не обязательны.",
            "feedback": "Да: благодарность и радость понятны. Для отклика на полученное письмо достаточно одного из этих способов; полные формы сами по себе не требуют исправления."
          }
        ],
        "correctOptionId": "c",
        "explanation": "Не подменяй проверку смысла требованием одного заученного варианта. Полные формы не запрещены.",
        "apply": "Проверь смысл своего вступления. Не меняй правильные полные формы только ради обязательного сокращения."
      },
      {
        "id": "ec-b3",
        "phase": "checkB",
        "familyId": "ec-checkb-greeting-hi-alternative-valid",
        "kind": "choice",
        "context": "Подруга подписала своё письмо “Ella”. Ты начал ответ: “Hi Ella,\nThanks for writing to me.”",
        "prompt": "Какое решение подходит для этого обращения?",
        "options": [
          {
            "id": "a",
            "text": "Оставить Hi Ella: это подходящее обращение к подруге.",
            "feedback": "Да: Hi с правильным именем подходит для личной переписки. Dear — возможный вариант, но не обязательная замена."
          },
          {
            "id": "b",
            "text": "Обязательно заменить Hi на Dear во всех личных письмах.",
            "feedback": "Hi и Hello также допустимы. Универсального требования начинать только с Dear нет."
          },
          {
            "id": "c",
            "text": "Обязательно добавить фамилию подруги для вежливости.",
            "feedback": "Для дружеского обращения достаточно имени; добавление фамилии здесь не нужно."
          }
        ],
        "correctOptionId": "a",
        "explanation": "Уместность определяется функцией и личным характером общения, а не одним обязательным словом.",
        "apply": "Проверь своё обращение: оно дружеское, имя верное, и ты не добавил фамилию ради официальности."
      },
      {
        "id": "ec-b4",
        "phase": "checkB",
        "familyId": "ec-checkb-ending-contact-present-signoff-missing",
        "kind": "choice",
        "context": "После всех ответов и вопросов письмо заканчивается: “Keep in touch.\nDima”",
        "prompt": "Какую функцию стоит добавить между этими строками?",
        "options": [
          {
            "id": "a",
            "text": "Ещё одну надежду на контакт: “Write back soon.”",
            "feedback": "Надежда поддерживать общение уже выражена Keep in touch. Её повтор не добавляет отсутствующую завершающую фразу."
          },
          {
            "id": "b",
            "text": "Дружескую завершающую фразу: “Best wishes,”.",
            "feedback": "Да: контакт уже выражен, подпись есть. Best wishes добавит отдельную функцию завершения перед именем."
          },
          {
            "id": "c",
            "text": "Новое обращение: “Dear friend,”.",
            "feedback": "Обращение служит началу письма. Перед подписью нужна завершающая фраза."
          }
        ],
        "correctOptionId": "b",
        "explanation": "Надежда на дальнейший контакт и формула перед подписью — разные элементы. Ищи отсутствующую функцию.",
        "apply": "В своём завершении проверь пару: фраза о контакте плюс дружеская завершающая фраза перед подписью."
      }
    ]
  }
];

export default meaningGoals;
