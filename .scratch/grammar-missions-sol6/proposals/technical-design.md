> Рабочее предложение, не нормативная спецификация. Числа, правила и решения ниже могут быть заменены; для реализации действуют spec.md, contracts.md, content.md, ux.md и текущий тикет.

# Технический проект грамматических миссий

Статус: предложение для общего плана, 2026-09-28. Реализация не начата. Документ опирается на текущие интерфейсы репозитория и выполненный аудит; он не утверждает, что предложенные проверки уже пройдены. Файл предназначен для исполнения плана Sol 6; специальных предположений о возможностях модели нет.

## 1. Решение и граница изменений

Добавить один ограниченный объект **миссии** и одну серверную операцию завершения. Миссия содержит выданный набор заданий, небольшой журнал ответов/помощи, текущую ревизию и итоговую квитанцию. Это не общая система event sourcing: нет брокера, универсальной шины, отдельного сервиса начислений или переписывания всех разделов.

`completeGrammarMission(owner, envelope)` внутри одной транзакции сохраняет:

1. Неизменяемый принятый результат с исходными ответами и серверной проверкой.
2. Каноническое доказательство по теме и совместимое представление `grammarMastery`.
3. Одну запись `module_attempts` и её `progress_summary`.
4. Привязку к запущенному блоку плана, если она ещё действительна, либо явное состояние непривязки.
5. Квитанцию со статусами всех последствий; при необходимости — устойчивое намерение завершить переход блока плана.

Баллы сейчас вычисляет `calculateLearningRewards` из сохранённых фактов, а не отдельная операция начисления. Сохранить это: один факт завершения = один источник участия, проверка дневного ограничения происходит при вычислении. История миссий читает квитанции. Прогресс и профиль читают только подтверждённые серверные факты. Для обновления персонального плана допускается короткое **явное** `pending`, но никогда молчаливый второй клиентский запрос, от успеха которого зависит сохранность результата.

Новые миссии не вызывают отдельно `gReportEvidence`, `saveGrammarMasteryEvent` и `completeAdaptiveModuleActivity`. Старые пути остаются для старого runner и разделов вне включённых тем. Общие инфраструктурные исправления выполняются точечно, без замены native ES modules/Vite.

## 2. Реальные места встраивания

| Сейчас | Что использовать / изменить |
|---|---|
| `public/screens/grammar.js:538` отдельно сообщает activity и затем mastery | Ветка mission runner отправляет единый envelope; текущий runner нужен для совместимости и восстановления старых черновиков |
| `public/learning-activity-recorder.js:114` / `:145` выбирает plan или ordinary и возвращает вложенный статус | Исправить игнорирование отказа для legacy до пилота. Миссии этот путь не вызывают |
| `public/sync.js:6`, `:271`, `:559`, `:575` — отдельные очереди по20 | Добавить специализированную очередь квитанций, переиспользуя owner incarnation, Web Locks и BroadcastChannel; не класть новый результат сразу в обе прежние очереди |
| `storage/file-repository.js:719`, `:5342`, `:5363` | Извлечь внутренние чистые/locked helpers без вложенного `persist()`; новая операция делает один coordinated mutation и один persist |
| `storage/postgres-repository.js:477`, `:5802`, `:5846` | Аналогичные helpers принимают общий transaction client; нельзя вызывать публичные методы, каждый из которых открывает свою транзакцию |
| `routes/adaptive-learning.js:794` и `storage/*:advanceAdaptiveLearningSession` | Выделить существующую orchestration advance в вызываемый серверный сервис. Использовать его для устойчивого plan intent; не копировать правила перехода в Grammar |
| `services/vocabulary-rewards.js:26`, `:74` | Сохранить канонический activityId темы и cap1/day, чтобы missionId или contentRevision не обнуляли защиту от повторных наград |
| `public/grammar-catalog.js`, validation/grammar-mastery.js | Существующий каталог/ID не менять задним числом. Новый authoring pack и server grader должны использовать неизменяемую ревизию и точные проверенные варианты |
| `routes/progress.js:47`, public/store.js, public/sync.js | Новые mission authority поля исключить из generic progress writes так же, как существующие `grammarMastery`/`grammarRunner` |

Предлагаемые новые файлы — будущие цели реализации, не уже созданные модули:

- `grammar/mission-catalog.js`: registry immutable packs; authored objectives, item revisions, вариант проверки, recovery mate, группы независимых примеров.
- `grammar/mission-policy.js`: чистый evaluator педагогической последовательности, помощи, новизны, допустимого продвижения и его причин.
- `grammar/mission-service.js`: выдача/сохранение/завершение, проверка manifest/envelope, запрос repository, reconciliation квитанции.
- `grammar/mission-dto.js`, `validation/grammar-mission.js`, `routes/grammar-missions.js`.
- `public/grammar-mission-state.js`: чистый reducer состояний и serializable checkpoint.
- `public/grammar-mission-sync.js`: owner-bound журнал/очередь и восстановление; использует existing owner-incarnation/lock API.
- `public/screens/grammar-mission.js`: отображение, вызывает reducer/API, не рассчитывает авторитетный mastery.
- `storage/grammar-mission-contract.js` только если нужен общий pure mapping; методы записи остаются в двух существующих repository adapters.
- `test/support/grammar-mission-contract.js`: одна контрактная suite для file и PostgreSQL; серверные и browser-specific тесты отдельно.

Не создавать по модулю на каждую тему. Темы подключаются данными к одному проверяемому runner.

## 3. Авторитетность и неизменяемые данные

**Manifest** — выданное сервером разрешение на конкретную миссию, а не обещание зачёта. `POST /api/v1/grammar/missions` выдаёт `missionId`, `contractVersion`, `catalogVersion`, `contentRevision`, `gradingPolicyVersion`, `learningPolicyVersion`, `manifestHash`, `issuedAt`, `expiresAt`, `objectiveId`, выбранные item refs и bounded branching rules. В БД сохраняется полный доверенный content snapshot с ответами/диагностикой; клиент получает только нужное публичное представление.

Предлагаемый TTL выдачи —7 суток. Срок проверяется сервером при принятии completion. Если TTL истёк, исходные ответы и участие всё равно сохраняются; `promotion.reason=manifest_expired`, новая проверка выдаётся позже. Нельзя удалять труд ученика из-за срока, перезапуска приложения или новой версии банка.

Выдача делает снимок `owner/account epoch`, `objective progressRevision`, `eligibleReviewStep`, `eligibleAt` и `issuedAt`. Повторение может двигать этот шаг только если **на момент выдачи** `issuedAt >= eligibleAt`. Предварительно скачанная до срока миссия не становится доказательным повторением из-за перевода часов или поздней отправки.

Manifest подписывается HMAC существующим серверным секретом через отдельный purpose/key-version; передаётся только signature, не секрет. Основной источник истины — сохранённая серверная строка и её snapshot/hash. Подпись нужна для проверки пакета и журнала; она не заменяет lookup владельца, access policy и проверку DB mission. Catalog registry не должен принимать присланные клиентом правильные ответы.

**Доверительная граница:** сервер повторно проверяет raw answers, допустимость выбранной ветки и объединённый журнал помощи. Он не доверяет `correct`, `score`, `masteryStage`, `assisted=false`, клиентскому времени, начислению баллов и заявленной уникальности примера. Отсутствие зарегистрированной помощи не доказывает отсутствие внешней подсказки — ни онлайн, ни офлайн. Термин независимости означает «без зарегистрированной помощи в этом задании»; это не прокторинг. Статические ключи текущего приложения доступны пользователю; не обещать античит-защиту только из-за HMAC.

## 4. Офлайн и помощь — точный контракт

- Существующая cached training остаётся доступна. Старт без выданного manifest — тренировка с локальным сохранением, без повышения независимого mastery.
- Новая доказательная миссия требует онлайн-выдачи manifest. Уже выданную миссию можно закончить офлайн; интерфейс сообщает «Сохранено на этом устройстве, ждёт проверки сервером».
- После синхронизации валидная preissued миссия может получить зачёт, если серверная выдача была вовремя, TTL не истёк, содержание/ответы/ветка валидны и журнал не содержит дисквалифицирующей помощи. Сохраняется `observations.offlineDeclared=true`; это не превращается в утверждение, будто сервер наблюдал выполнение.
- Каждая встроенная помощь имеет семантический тип: `rule_opened`, `hint_opened`, `translation_opened`, `answer_revealed`, `asya_requested`. Авторский worked example и начальное объяснение — отдельные узлы instruction, не scored answers. Не снимать независимость со всей миссии из-за любого объяснения: affected scope и subsequent new-probe policy определяет manifest/policy.
- Перед показом помощи клиент сначала устойчиво пишет событие в checkpoint. Online endpoint подтверждает этот журнал; Asya endpoint сам записывает `asya_requested` в той же owner/item scope **до** внешнего вызова и не зависит от добровольного client boolean. При недоступной записи помощи клиент не показывает ответ и не обещает сохранность; предлагает восстановление/режим тренировки.
- Сервер хранит объединение всех ранее полученных help entries; поздний envelope не может удалить помощь. Произвольные ответы Аси/аудио не копируются в mission ledger: только type/ref и при необходимости existing conversation ID.
- Для офлайн-журнала сервер проверяет допустимые типы/узлы/порядок, но не объявляет отсутствие записей доказанным отсутствием действий. В receipt — `helpObservation=server_recorded | client_declared | mixed` и `independence=no_recorded_support | supported | not_evaluable`.
- Учебное решение о том, сколько новых независимых примеров требуется после помощи, должно быть в versioned learning policy. Технический код не выводит его из количества кликов или длительности.

## 5. Минимальная модель хранения

Две новые сущности; нового журнала глобальных доменных событий не требуется.

### `grammar_missions`

Одна строка на миссию, PK UUID, FK owner с `ON DELETE CASCADE`. Поля:

`id`, `username`, `account_epoch`, `contract_version`, `catalog_version`, `content_revision`, `grading_policy_version`, `learning_policy_version`, `objective_id`, `topic_id`, `status(active|completed|ended_partial)`, `revision`, `writer_epoch`, `manifest_hash`, `manifest_signature_version`, `manifest_snapshot jsonb`, `issued_at`, `expires_at`, `checkpoint jsonb`, `accepted_help jsonb`, `completion_hash`, `completion_envelope jsonb`, `result jsonb`, `receipt jsonb`, `created_at`, `completed_at`, `updated_at`.

`receipt` содержит `receiptId` (в v1 = missionId), `receiptRevision`, `coreAcceptedAt`, `grading`, `participation`, `promotion{applied,reason,objectiveRevisionBefore,objectiveRevisionAfter,reviewStep}`, `history{status,missionId}`, `moduleAttempt{id,status}`, `rewards{status,activityId,ruleVersion}`, `plan{status,pendingReason,sessionId?,blockId?,attemptId?,operationKey?}`. Completion payload/hash/result после принятия неизменяемы; изменяться могут только monotone projection statuses и receiptRevision. GET всегда возвращает текущую ревизию квитанции, а не разные вычисленные результаты проверки.

Индексы: owner+updated_at+id для cursor history; partial unique(owner) WHERE status='active' для одной активной миссии; pending plan projection индекс; уникальный completion receiptId. Подтверждённые попытки не складывать только в bounded64 masteryHistory — это summary cache, не надёжное хранилище точного ученического ответа.

### `grammar_mission_progress`

PK(owner, objectiveId), отдельная authoritative запись для новой учебной модели: `schema_version`, `policy_version`, `revision`, `activity_state(not_started|learning|practised)`, versioned mastery status, eligibleAt/reviewStep, ссылки на засчитанные независимые и отложенные квитанции, ограниченный перечень exposure groups/last exposure timestamps, legacy origin, updatedAt. Конкретные учебные пороги определяет pedagogical policy, не SQL.

Сохранять доказательство по `objectiveId` и `exposureGroup`, не по уникальности missionId. Новый missionId, перестановка вариантов, опечатка контента или рост contentRevision не делают тот же пример новым. Authored item имеет стабильную `exposureGroup`/`equivalenceGroup` для связанных поверхностных вариантов. Ограниченный банк не создаёт «новый пример» искусственно.

Существующий `grammarMastery` v2 остаётся **совместимой проекцией**, обновляемой той же транзакцией для enrolled topics. Не подменять `masteryVersion=3`, пока нынешний `migrateMasteryRecord` умеет только v2: это незаметно сбросит смысл данных у старых читателей. Не хранить единственный новый ledger во вложенных произвольных полях v2, которые текущие migrators выкидывают. Новая UI читает mission progress; old UI получает консервативную проекцию. Mapping статусов зафиксировать отдельными контрактными fixtures, а не переиспользовать старый reducer с выдуманными16 правильными ответами.

File adapter: аналогичные два словаря в state, явная load migration пустых значений, inclusion в export/delete. Schema migration PostgreSQL аддитивна, новый номер выбирается по текущей последовательности в момент реализации. Не использовать выдуманный заранее номер миграции.

## 6. API и идемпотентность

Все маршруты `/api/v1/grammar/missions`, существующие auth/access middleware, expected-owner header и response-owner binding. У client-generated mission UUID нет права создавать результат чужого владельца. Account epoch берётся сервером; client owner generation — только дополнительный локальный fence, не токен авторизации.

| Метод | Назначение / обязательный контракт |
|---|---|
| `POST /missions` | `{missionId,objectiveId,mode,adaptiveLaunch?}`; Idempotency-Key=missionId; сервер выбирает content. Повтор same ID+same normalized request возвращает тот же manifest; same ID+different request →409. При другой активной миссии →409 + безопасный own resume ref |
| `GET /missions/active` | Только собственная активная mission; snapshot server revision, receivedThrough, writerEpoch. Не выдаёт unsynced local work другого устройства |
| `GET /missions/:id` | Resume/checkpoint/current receipt; чужой/удалённый ID →404 без раскрытия владельца |
| `PUT /missions/:id/checkpoint` | `{requestId,expectedRevision,writerEpoch,journalPrefix,draft,uiPhase}`; принимает только append-only совместимое продолжение. Возвращает revision+receivedThrough+server owner. Идентичный повтор ничего не дублирует |
| `POST /missions/:id/help` | Запись help intent для online-помощи; `{requestId,nodeId,answerOrdinal,type,writerEpoch,expectedRevision}`. Ответ помощи может выдаваться после подтверждения записи. Событие с тем же ID и другим содержимым →409 |
| `POST /missions/:id/claim-writer` | Явное продолжение на другом устройстве с expectedRevision; повышает writerEpoch. Старый writer теряет право менять draft. Нельзя автоматически захватывать writer при каждом focus/reload |
| `POST /missions/:id/complete` | Устойчивый completion envelope, ID=missionId, hash сервер считает сам. Принимает неизвестный финальный suffix журнала и объединяет ранее принятую помощь; возвращает201 core accepted либо200 exact replay + receipt |
| `GET /missions/:id/receipt` | Разрешает неизвестный исход запроса и показывает projection pending; не запускает новую попытку. Допустим один ограниченный read-trigger reconciliation |
| `POST /missions/:id/reconcile` | Идемпотентно повторяет pending plan projection только для этой квитанции; не проверяет ответы снова и не создаёт новые баллы |
| `GET /missions?before=cursor&limit=20` | История с точным owner-scoped cursor, максимум50; canonical raw answer/feedback с безопасным экранированием |

Обычное прекращение — `complete` с `completionKind=ended_partial`, а не destructive delete. Оно сохраняет ответы, поддержку и участие без mastery-продвижения; можно начать следующую mission после core acceptance. Это сохраняет правило одной активной серверной mission и не загоняет ошибающегося ученика в бесконечную очередь.

Для complete стабильный hash включает mission/manifest ref, ordered raw answer/help data, completionKind и policy refs; не включает случайные сетевые retry timestamps. Одинаковая миссия с другим финальным hash после completion →`409 GRAMMAR_COMPLETION_CONFLICT`, квитанция первой принятой версии остаётся неизменной. При неизвестном исходе нельзя генерировать новый missionId или переписывать envelope.

Checkpoint revision и topic progressRevision — разные вещи. Первую использовать для конфликта редактирования; вторую — чтобы две миссии не продвинули один шаг повторения. Не требовать, чтобы произвольный устаревший global progress revision делал выполненную работу несохраняемой.

## 7. Bounded envelope и инварианты runner

V1 limits, которые должны быть константами в shared contract и OpenAPI: ≤24 scored answer entries, ≤96 help entries, ≤500 Unicode characters/raw answer, ≤128KiB normalized completion, ≤20 pending completions/device-owner. Max24 — техническая граница, не обещанная длина занятия: учебный manifest задаёт короткий маршрут с ограниченным восстановлением. При превышении cap показать явное завершение с поддержкой; не обрезать ответы через `.slice()` и не считать обрезанный ответ исходным.

Минимальные answer поля: `nodeId`, `itemId`, `itemRevision`, `answerOrdinal`, `rawAnswer` или stable `selectedOptionId`, `submissionId`, `helpRefs`, `displayedFeedbackRef?`. Для выбора хранить authored optionId, а не позицию после перемешивания. `seq`/submissionId уникальны в миссии. Повтор exact submission не увеличивает счётчик; исправление после feedback — новый ответ с новым ordinal, никогда замена прежнего независимого ответа.

Состояния reducer: `instruction`, `answering`, `feedback`, `recovery`, `checkpoint`, `completion_pending`, `receipt_pending_projection`, `result`. Отдельного устойчивого `advance` с двусмысленным индексом не должно быть.

Инварианты:

1. `nextNodeId` — следующий реально неотвеченный узел. Вычисляется из manifest+accepted ordered answers; не увеличивается повторно при restore.
2. Видимый feedback соответствует конкретным submissionId/raw answer/verdict. Следующее действие не заменяет исходный ответ.
3. Перед изменением видимого узла проверенный transition сохраняется атомарно в локальном checkpoint. Reload любой сохранённой фазы восстанавливает тот же вопрос/feedback.
4. Один физический gesture даёт одну семантическую операцию: nonce действия/phase lock переживает replacement кнопки. Второй click старого gesture не попадает в новую кнопку Next. Не ограничиваться guard против повторного вызова функции submit.
5. Помощь сохраняется до её раскрытия. После отказа durable write UI не пишет «сохранено».
6. Completion envelope замораживается и сохраняется до первого POST. Unknown response означает retry/receipt lookup того же envelope.
7. Clear draft/outbox происходит только после проверки own receipt, manifestHash и completionHash. `queued=false`/wrapped failure никогда не равно подтверждению.
8. Успех поддержки не повышает independent metric; новый authored probe может быть независимым согласно policy, а не глобальному assisted=false всей сессии.

## 8. Серверное завершение по шагам

В service сначала выполняется строгая schema/body-cap validation, owner/access и загрузка immutable manifest. Итоговая grading/policy проверка должна быть повторена/подтверждена под lock с актуальной миссией, помощью и topic progress — не использовать stale предварительный результат как authority.

Транзакция:

1. Lock owner row → mission row → objective progress row → связанный adaptive claim/session в общем принятом порядке. File adapter — один coordinated mutation. Учесть delete/tombstone и изменение access.
2. Если completion уже принят: exact hash возвращает существующий результат, mismatch409. Replay проверяется до expiry текущего access, чтобы уже принятая работа была доступна владельцу; доступ к новым заданиям регулируется отдельно. Чужой owner никогда не проходит replay.
3. Проверить manifest snapshot/hash, contract/policy versions и журнал: известные items/revisions, узлы/ветки, отсутствие пропусков/переписанной помощи, bounded attempts, exact option IDs.
4. Объединить help; recompute каждый raw answer через authored grader; вывести ошибки/alternative match/typo class из policy. Не повышать учебный результат по значениям клиента. Generated/unreviewed items всегда training-only.
5. Рассчитать participation и evidence на текущем objective progress. Проверить due eligibility на issuedAt, TTL, novelty/exposure groups и eligible step. При stale progress сохранить работу; `promotion.applied=false, reason=step_already_confirmed` вместо потери всего результата. Старый полученный позже ответ не откатывает более новое доказательство автоматически.
6. Создать неизменяемый result/history. Обновить objective progress и compatible v2 projection. Создать ровно один module_attempt с id, детерминированно выведенным из missionId (лучше тот же UUID при отсутствии collision), canonical activityId и server-calculated score/maxScore. Отдельно хранить raw independent/support counters; aggregate score не заменяет их.
7. Обновить progress_summary. Если есть связанный ещё действительный claim, выполнить locked bind/consume в этой транзакции и сохранить plan intent; иначе сохранить `not_attached` с причиной, не закрывая произвольный текущий блок. Неверный/чужой claim — security rejection; истёкший собственный claim — работа сохраняется как свободная практика с явным статусом.
8. Сохранить receipt и commit. До commit нельзя отправлять201 или очищать локальный envelope.
9. Ограниченно попытаться выполнить плановый intent через существующий advance service. Ошибка оставляет durable pending; core receipt не откатывается и пользователю виден статус. Повтор не создаёт новый module attempt и не повышает mastery ещё раз.

File `persist()` уже использует temp+rename, durableStateSnapshot и writeEpoch recovery (`storage/file-repository.js:505`). Не ломать это и не выполнять вложенные public mutations. Ошибка rename/write оставляет старый durable state, следующий restart видит либо полный core receipt, либо ничего. PostgreSQL transaction должен иметь такой же observed contract. Repositories возвращают typed result, не произвольную смесь false/объектов.

Для общего adaptive profile в пилоте оставить существующий `evidence_quality='client_reported'`, добавив canonical metadata `summaryVersion='grammar-mission-summary-v1'`, `missionId`, `grading='server_recomputed'`, `independence`, `helpUsed` и отдельные correct/total counters для independent/support/delayed. Это консервативная совместимость с текущей глобальной шкалой доверия: нельзя автоматически переименовать результат в `server_verified_unassisted` только потому, что совпадение строки пересчитал сервер. Mission-specific mastery использует свои явные evidence fields. Изменение глобального веса/enum качества — отдельная проверяемая интеграционная задача; неизвестный summaryVersion не должен превратиться в более сильное доказательство по умолчанию.

## 9. Восстановление персонального плана

Текущий adaptive runtime делает две операции: module attempt и затем advance. Новым миссиям нельзя повторить эту уязвимость под другим названием.

В receipt хранится bounded `planIntent`: exact own sessionId/blockId/claim ref, stable advance idempotency key, expected execution identity, bound module attemptId, status pending/applied/not_attached. Никаких client-supplied баллов или текста ответа для повторной проверки здесь нет. Service переиспользует existing advance rules и replay snapshots. Если block уже закрыт **той же** attempt — applied replay; если другой попыткой или plan поменялся — not_attached, учебная работа сохраняется.

Reconciliation запускается: после completion, при GET receipt/overview (одна ограниченная попытка), через существующий lifecycle maintenance hook с ограниченной выборкой pending receipts. Если общего maintenance hook подходящего назначения нет, добавить маленький mission-specific sweeper в server lifecycle; не внешний cron и не универсальную очередь. Batch≤20, retry exponential backoff с jitter, max delay15min; операционная ошибка не очищает intent. После24ч pending — operational alert без raw learner content. Клиент может инициировать retry, но не является единственным механизмом восстановления.

Обновление широкого adaptive profile/plan может быть derived и последовать за core commit. UI не рисует новый план до его server revision; квитанция явно сообщает «Результат сохранён; план обновляется». Acceptance требует eventual agreement либо понятную terminal reason, а не синхронного совпадения процентов двух разных моделей.

## 10. Вкладки, устройства, порядок и часы

- **Одна active server mission/owner**, один device-local active draft. Новая выдача при существующей active возвращает own resume ref. Ученик выбирает resume либо явное сохранение partial. Pending completed envelopes не считаются active draft и не выбрасываются ради следующей миссии.
- Web Locks — краткий критический участок local journal write, не блокировка на всё занятие. BroadcastChannel сообщает owner-generation-scoped receipt/revision; получатель сверяет owner и manifest.
- writerEpoch нужен для явного takeover другим устройством. Онлайн checkpoint/ответ устаревшего writer получает409 и не перезаписывает server draft. Уже замороженный completion старого writer не теряется: first accepted wins; если второй результат отличается, сохранить локальный конфликтный envelope и предложить историю принятой миссии/экспорт незачтённых ответов. Не сливать несовместимые ветки автоматически.
- На другом устройстве доступен только последний серверно подтверждённый prefix. Несинхронизированные ответы остаются на исходном устройстве; UI прямо сообщает это. Не обещать cross-device instant resume офлайн-данных.
- Append prefix проверяется по content hash/seq. Пропущенный prefix →409 `CHECKPOINT_GAP`, клиент отправляет полный небольшой bounded prefix; различные данные на одной позиции →409 conflict; повтор идентичного prefix — no-op.
- Миссии, принятые не в порядке выполнения, сохраняются в истории отдельно. Один eligible review step продвигается максимум один раз. Поздняя старая ошибка не вызывает автоматическую регрессию доказательства, выданного/подтверждённого позже; сохранить её как stale observation. Для новой ошибки нужна новая policy/review decision.
- issuedAt/expiry/due определяет сервер. durationMs клиента — bounded telemetry, не источник eligibility, антифарма или зачёта. Rewards day берётся из server acceptedAt; это означает, что пачка офлайн-работ может попасть под один дневной cap — объяснить, не доверять переведённым часам.

## 11. Очередь и точные состояния ошибок

Локальный journal v1 хранит active draft и immutable completed envelopes в одном owner/account-epoch scope. ≤20 pending; never evict unsynced work. При cap нельзя начинать новую доказательную миссию до синхронизации; доступ к чтению правил/тренировке без обещания зачёта остаётся. Existing old mastery queue не сливается с новой и должна доотправляться совместимым transport.

| Код | Повтор/поведение |
|---|---|
| `GRAMMAR_ACTIVE_MISSION_EXISTS`409 | Resume own mission или явно закончить partial; не автоматически уничтожать draft |
| `GRAMMAR_OWNER_CHANGED`401/409 | Остановить отправку и скрыть предыдущий account state. Не переносить очередь под нового пользователя |
| `GRAMMAR_MISSION_NOT_FOUND`404 | Не раскрывать чужие ID; сохранить own local envelope для безопасного восстановления/экспорта |
| `GRAMMAR_CHECKPOINT_GAP`409 | Переслать bounded prefix с тем же mission/writer, после GET own revision |
| `GRAMMAR_WRITER_CONFLICT`409 | Показать серверную версию и требовать явного выбора продолжения; не LWW |
| `GRAMMAR_COMPLETION_CONFLICT`409 | Same ID different payload, original receipt wins; не повторять с новым ID автоматически |
| `GRAMMAR_MANIFEST_INVALID`422 | Ответы сохранить локально; показать безопасное восстановление, не считать completed |
| `GRAMMAR_ENVELOPE_TOO_LARGE`413 | Не обрезать; показать recovery/export; fixture должно предотвращаться UI caps |
| `GRAMMAR_JOURNAL_FULL` local | Existing20 envelopes сохраняются; новая scored mission не начинается |
| `GRAMMAR_STORAGE_UNAVAILABLE` local | Не обещать сохранение. Предложить повтор/освободить место/онлайн ограниченный режим; не терять уже введённый visible text |
| `GRAMMAR_LOCK_UNAVAILABLE` local | Fail closed для авторитетных offline writes; не заменять Web Locks небезопасным таймером |
| `GRAMMAR_PLAN_PENDING` receipt | Core accepted; серверное восстановление + явный статус, никаких новых баллов |
| `GRAMMAR_POLICY_UNAVAILABLE`503 | Временно нет grader для pinned policy; хранить envelope и retry. Не grade по новой политике молча |
| network/429/5xx/response lost | Сохранить same frozen envelope, Retry-After/backoff, receipt lookup, безопасный replay |

Expiry, exhausted-new-items, stale review step и support-used — **не транспортные ошибки**: receipt принимается с `promotion.applied=false` и человеческой причиной. Кнопка «Повторить сохранение» не должна обещать, что повтор запроса превратит обучающую попытку в independent mastery.

## 12. Совместимость, миграция и ограниченный банк

1. Feature flag server-side: глобальный kill switch + список pilot topic IDs из утверждённого curriculum plan + account cohort. Клиентский flag лишь отображает capabilities. Пилот ровно3 темы; данные/метрики разделять по policyVersion/cohort.
2. Миграция аддитивная. Existing mastery не объявлять новым independent evidence. При первом enrollment создать `legacyImported` reference и сохранить старое значение для истории; UI пишет «Ранее изучалось; проверим на новом примере». Новые awarded milestones не выдавать за импорт.
3. У пользователей без флага current20-topic route продолжает работать. У enrolled pilot topics canonical promotion принадлежит mission service. Legacy mastery-events для этих тем сохраняют activity/legacy evidence либо возвращают явный compatibility code согласно выбранному контракту, но **не могут повышать/перезаписывать mission projection**. Старому runner сохранить возможность закончить открытый snapshot; не ломать его schema/runtime registry.
4. До включения пилота выбрать один backward-compatible response для legacy completion (предпочтение: accepted as practice с существующей обёрткой результата и неизменным canonical mastery; добавить machine reason для нового UI). Старый UI не должен получить fake `applied=true` будто произошло mastery-повышение. Если старый UI не способен правдиво показать такой ответ, enrollment требует минимальную версию клиента, а legacy runner остаётся training-only вне нового flow. Это release gate, не незаметный fallback.
5. Signed snapshots старых миссий содержат grading material и policy ref; retain grader versions для всех ещё принимаемых manifests/receipts. Изменение authored решения создаёт новую itemRevision; прошлый ответ не переоценивается автоматически. Нужна отдельная audited correction операция при обнаружении ошибки банка, не переписывание replay результата.
6. Ограниченный банк: при отсутствии неиспользованной exposure group вернуть `promotion.reason=no_new_items`, предложить поддерживающую практику/позднее повторение. Не генерировать фиктивное доказательство новизны перестановкой ответов или помощью LLM. Generated items остаются extra training и не продвигают mastery.
7. Развёртывание всех20 тем — партиями после авторской/альтернативной/переносной проверки банка и прохождения техконтрактов каждой темы. Flags позволяют отключить одну тему без выключения истории/receipt sync.

## 13. Rollback и приватность

Rollback — выключить новые выдачи, сохранить чтение истории, принятие уже выданных manifests и reconciliation. Не удалять новые таблицы, не откатывать applied receipts, не «возвращать» использованные награды повторным начислением. Не запускать старую версию сервера, которая не знает обязательных pending receipt форматов; нужен совместимый recovery build. Если новый grader недоступен, показывать queued +503, а не старый более мягкий verifier.

Хранить raw answers необходимо для понятной истории, но только bounded grammar responses; UI/HTML всегда экранировать, не исполнять user text. Help ledger содержит виды действий и refs, не произвольные Asya conversations/аудио. Не добавлять fingerprint устройства; writer token — случайный ограниченный идентификатор, не паспорт браузера.

Account export включает свои mission raw answers, verdicts, support, policy refs, receipt status и legacy origin. Account delete атомарно удаляет missions/progress/связанные refs и tombstones локальную очередь; поздний completion не воскресит удалённый аккаунт. Private event data не попадает в логи/analytics: operational counters только codes/revisions/durations/hashed IDs. Retention raw history должен совпасть с утверждённой политикой хранения приложения; технический план не вводит произвольный новый срок вместо политики владельца. После удаления подробных ответов нельзя сохранять их в replay fingerprints/логах; оставлять минимальный idempotency tombstone/hash лишь в пределах той же политики и never после account deletion.

## 14. Порядок реализации и gates

### До пилота: текущие P1/потеря труда

- Исправить truthful started state: помощь/ошибка не превращают выполненную практику в «Не начата», но не дают independent mastery.
- Ограничить spaced-review ошибки; сохранить частичный итог и следующую учебную попытку, не бесконечное добавление того же item.
- Исправить persisted Next checkpoint double advance и physical doubleclick feedback skip.
- Исправить legacy activity queue refusal: reported только после durable acceptance, отдельная pending receipt не теряется при mastery success.
- Добавить соответствующие red regression fixtures из аудита на реальном seam; не ослаблять existing тесты ради зелёного статуса.

### Затем технический vertical slice на одной из трёх пилотных тем

1. Shared manifest/envelope/errors/policy contracts и server-side immutable grader; authored sample fixtures.
2. Additive schema + file/PG repository atomic completion; failure injection до UI.
3. Routes/API/OpenAPI, owner/idempotency/access/version compatibility.
4. Local reducer/journal и UI одной миссии: help → repair → new probe → receipt; browser reload/offline/doubleclick.
5. История точного ответа + progress projection + rewards same-fact + plan intent reconciliation.
6. Compatibility gate, old-draft recovery, privacy export/delete, feature flags/rollback rehearsal.
7. Три pilot topics; потом batch rollout остальных17 с content gates. Не включать все20 только потому, что один fixture проходит.

## 15. Контрактные проверки — обязательные для file и PostgreSQL

Один `assertGrammarMissionContract(repository, fixtureClock)` запускается на file adapter и настоящем изолированном PostgreSQL. In-memory/file green не подтверждает PostgreSQL. Тесты не касаются production и не вызывают платный AI.

| Сценарий | Проверяемый результат |
|---|---|
| Same completion дважды и10 concurrent retries | Одна receipt, одна module_attempt/summary increment, один mastery step, один reward source, same grading hash |
| Same UUID + different raw answer/help/manifest |409, первая квитанция неизменна, не новая попытка |
| Network потеря после commit до response | GET receipt и exact replay возвращают accepted; клиент очищает queue только после own hash match |
| Ошибка после каждого core write до commit | После restart нет partial mastery/history/attempt; полный rollback/старый durable snapshot |
| Ошибка plan advance и process restart | Core receipt сохранена, plan pending видим, sweeper/retry переводит тот же intent один раз |
| Claim expired/current block changed/чужой claim | Own expired work остаётся practical receipt, plan not_attached; чужой claim reject, чужие детали не раскрыты |
| Два tabs/writer takeover + delayed packet | Устаревший writer не перезаписывает draft, exact replay safe, conflict не уничтожает local work |
| Две миссии на один due step / out of order | Только одно повышение шага; обе работы в истории; старое наблюдение не уничтожает новое доказательство |
| Client time±год / manifest issued before due | Нет раннего delayed promotion; server time authoritative |
| Preissued finish offline / TTL expiry | Valid issued-at checkpoint может зачесться после sync; expired сохраняет answers/participation с no promotion |
| Подмена correct/score/help=false/option index/catalog | Сервер пересчитывает; неправильные поля strict reject; прежняя помощь не удаляется |
| Generated/same example/new revision/reordered options | Нет фиктивной новизны/independence; exposureGroup и source контролируются сервером |
| Twenty outbox +21st / quota failure / missing locks | Нет eviction, нет false saved, явный блок новой scored mission |
| Reload на каждом checkpoint/дважды click | Тот же следующий unanswered node и исходный feedback; одна семантическая операция |
| Raw alternative/contraction/punctuation/typo | По утверждённому authored fixture; correct alternative не отвергается, typo не считается незнанием автоматически |
| Старые v2 drafts/API/client + flag toggle + rollback | No lost draft, no promotion bypass, новые receipts продолжают восстанавливаться |
| Export/delete/recreate same username | Старый account epoch не может восстановить/показать данные новому аккаунту |
| Rewards repeat same topic/day/catalog bump | Same canonical activity cap сохраняется; participation отделено от mastery milestone |

Дополнительно browser E2E на свежей сборке: телефон с длинным correction text и открытой клавиатурой, портрет/ландшафт планшета; responsive emulation отдельно от фактической проверки Xiaomi Pad. На реальном ученике проверить понятность статусов и исправлений: тесты кода не заменяют эту проверку.

## 16. Решения, которые родительскому плану нужно согласовать между разделами

Это перечень внутренних конфликтов проектирования, не просьба остановить работу или получить разрешение на написание плана.

1. **Учебные статусы/пороги.** Технически нужны separate participation/independent/delayed fields; точные имена, количество новых примеров и mapping в legacy v2 берутся из педагогического документа. Не смешать «готов к проверке» с «изучено» и не выдумать mastery проценты.
2. **Legacy accepted practice.** При пилотном enrollment старый frontend обязан получать правдивый совместимый итог. Если существующий result renderer нельзя безопасно использовать, включать missions только после client version gate, а старую draft completion оставить отдельно training-only. Обязателен реальный e2e этого перехода.
3. **Одна active mission/owner.** Предложение уменьшает conflicts и совместимо с одним локальным черновиком, но требует онлайн для смены темы при active preissued миссии. Тренировка без зачёта остаётся доступной офлайн; новые scored manifests офлайн не выдаются.
4. **Preissued offline independence.** Принято: можно зачесть после sync по серверной выдаче/TTL и recorded-help policy. Нельзя называть это доказательством отсутствия внешней помощи; game/research тексты должны использовать ту же границу.
5. **Rewards.** Пилот сохраняет текущие10/day activity и20/exam как участие. Коллекции за independent/delayed milestones используют receipt evidence и unique objective milestone; новые числовые бонусы вводятся только после отдельной продуктовой спецификации, иначе возникнет незаметная инфляция.
6. **Plan eventual consistency.** В ядре всё atomic, переход существующего adaptive block recoverable. В UI обязателен явный pending, server reconciliation и terminal detached reason. Нельзя в другом разделе плана обещать «все экраны обновляются мгновенно».
