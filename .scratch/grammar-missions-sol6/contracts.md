# Технические контракты v1

Нормативное дополнение к spec.md. Имена новых модулей ниже — **предлагаемые места**, их ещё нет. Тикет 1 проверяет текущие seams и сохраняет соответствия; изменение пути допустимо, изменение поведения — через decision-log. Не создавать второй параллельный framework или универсальную event-sourcing платформу.

## C1. Модули и реальные точки интеграции

| Module / небольшая interface | Что скрывает | Место |
|---|---|---|
| Content: resolveItem(ref), selectForm(input) | immutable версии, семейства, готовность, формат | public/grammar-mission-content.js + authored packs |
| Grading: grade(ref,answer) | безопасную нормализацию, допустимые ответы, известные ошибки | public/grammar-mission-domain.js либо выделенный общий модуль, импортируемый клиентом и сервером |
| Learning policy: reduceEvidence(current,canonicalReceipt,serverNow) | stage, due, quotas, помощь, ограничения | public/grammar-mission-domain.js; чистая функция |
| Runner: transition(snapshot,action,content) → snapshot/effects | фазы, счётчики, repair, checkpoint | public/grammar-mission-runner.js; clock/rng/IO снаружи |
| Client persistence: saveDraft/enqueueReceipt/flush | owner, local durable writes, queue caps, retries, multi-tab | public/grammar-mission-outbox.js; интеграция public/sync.js |
| Server orchestration: issue/complete/getReceipt | server authority, recompute, content/policy versions | services/grammar-missions.js; thin routes |
| Repository: issueGrammarMission/completeGrammarMission | одинаковый atomic contract file и PostgreSQL | storage/file-repository.js, storage/postgres-repository.js, db.js |
| Views | DOM, focus, язык, keyboard, смысл сообщений | public/screens/grammar.js + небольшие grammar mission view modules |

Существующие public/modules/grammar.js, validation/grammar-mastery.js, services/grammar-recommendation.js, learning-activity-recorder.js, adaptive contracts, rewards не обходить. Старый путь сохраняется для незатронутых тем/версий. Не разносить одну новую policy по screen, file-repository и PostgreSQL: обе adapters вызывают один чистый reducer.

## C2. Идентичность и данные

Все IDs сервер проверяет по авторизованному owner. Username из payload не задаёт owner. Идентичность owner generation на клиенте обязательна для поздних ответов и queues.

```text
ItemRef = { catalogVersion, itemId, itemRevision }
ObjectiveRef = { objectiveId, objectiveRevision }
PolicyRef = { policyVersion: "grammar-missions-v1" }

MissionManifest = {
  schemaVersion: 1, missionId, objectiveRef, topicId,
  policyVersion, catalogVersion, mode: guided|initial|delayed|maintenance,
  checkpointKind: initial|delayed|maintenance|null,
  stageAtIssue, expectedObjectiveRevision,
  issuedAt, expiresAt, eligibleAt,
  roleAssignments: [{ itemRef, familyId, role, order, optionIdsInOrder? }],
  manifestDigest, serverToken
}

AnswerRecord = {
  answerId, itemRef, questionInstanceId, role, ordinal,
  rawAnswer: string | {slotId:string},
  selectedOptionId?, supportEvents: [{eventId,kind,questionInstanceId}],
  action: answered|dont_know, localSequence
}

CompletionEnvelope = {
  schemaVersion:1, missionId, completionId, manifestDigest, serverToken?,
  terminalReason: completed|partial|assisted_checkpoint|expired,
  answers, supportEvents, localStartedAt?, localFinishedAt?
}

CanonicalReceipt = {
  receiptId, missionId, completionId, payloadDigest,
  acceptedAt, objectiveRef, catalogVersion, policyVersion,
  resultKind: independent_pass|independent_fail|guided|partial|expired_practice,
  canonicalOutcomes, participationFactId?, objectiveRevision,
  evidenceStage, reviewStatus, eligibleAt,
  rewardFacts, unlockedCriteria,
  planSync: not_applicable|pending|applied|conflict
}
```

rawAnswer ограничен 500 символами на полное предложение,100 на слот, максимум 4 слота; только ожидаемые slotIds. Ответы на choice — optionId, не индекс. Bound миссии: максимум 6guided+2repair+4checkpoint=12 answer records; раздельные fast-track4 и delayed3. Дополнительные события поддержки ограничены 64, дубли eventId схлопываются. Payload limit64KiB; не обрезать текст так, чтобы незаметно изменить ответ: явная ошибка ввода.

Draft schema хранит mode, phase, currentQuestionInstanceId, nextOrdinal, answers, currentDraft, stable option order, owner binding, manifest, receipt queue reference. `nextOrdinal = число реально зафиксированных ответов в текущем блоке`, переход вычисляется один раз. Для guided repair существуют явные questionInstanceId и роли; не использовать один линейный индекс как одновременно «текущий» и «следующий».

Family exposure хранится отдельно от 64 последних mastery-events: выдача manifest резервирует семейства этому owner. Повтор этого же manifest не считается новой выдачей. Консервативно новое задание, уже выданное в брошенном independent manifest, не переиспользуется как впервые увиденное. Возобновление того же блока разрешено. Actual help/seen signals полезны для истории, но не могут расширить novelty за счёт недоверенного client claim.

Онлайн guided manifest может включать 6guided+до 2repair+опциональный initial checkpoint из 4 вопросов; тогда mode=guided,checkpointKind=initial. Помощь обучающим ролям не дисквалифицирует отдельный initial, помощь внутри checkpoint — дисквалифицирует. При недоступности initial по лимиту/контенту manifest содержит checkpointKind=null и причину; guided остаётся доступен. Fast-track initial содержит только 4 контрольных, delayed/maintenance — только 3. Результат определяется реально завершёнными ролями, не одним mode. Отказ от optional checkpoint закрывает guided receipt; частично начатый checkpoint не даёт продвижения.

## C3. Фазы и инварианты переходов

```text
intro → worked → guided_question → guided_feedback
                    ↑                 │
                    └── next/repair ──┘
guided_complete → checkpoint_intro → checkpoint_question → checkpoint_recorded
                                             ↑                    │
                                             └──── next ──────────┘
checkpoint_complete → checkpoint_review → result
любая обучающая фаза → paused либо partial_result
```

Persistence state ортогонален phase: local_saved / queued / syncing / confirmed / blocked. Network state отдельно: online/offline/unknown. Не плодить отдельную несовместимую phase на каждую комбинацию.

- Коммит ответа атомарен для draft: answerId записан + следующий смысловой checkpoint; одно действие не подтверждает ответ и не нажимает Next на заменённой кнопке.
- Любая phase восстанавливается в то же действие/ответ; renderer не увеличивает учебные счётчики.
- В checkpoint feedback до конца блока отсутствует, включая aria-live, DOM с ключом, tooltip и панель помощи. Это UX-политика, не security boundary: клиентский каталог не секретный.
- Помощь до раскрытия текста сначала получает **durable assistance fence** для missionId: сохранённый local snapshot/fence. In-memory flag недостаточен: после crash он исчезает. V1 не использует terminal server partial как прозрачную замену локальной записи — это закрыло бы миссию и запретило сохранение последующих ответов. При отказе local записи показать «Не удалось сохранить переход к тренировке» с повтором/выходом; не раскрывать содержательную помощь внутри остающегося scored checkpoint. После надёжного перевода в assisted помощь свободно доступна. Кнопка помощи не штрафует ученика; это явно объяснённый отказ хранения, не потеря жизни. Проверить crash непосредственно после reveal.
- Transition не вызывает сеть сам; возвращает effects. UI исполняет effect через persistence interface. Late response проверяет missionId + owner generation + current view.

## C4. Выдача, срок, новизна, multi-tab

Предлагаемые маршруты, только /api/v1:

- POST `/grammar/missions` — начать/вернуть тот же manifest по requestId; authenticated owner, mode/objective, expected revision, явный resume.
- GET `/grammar/missions/:missionId` — manifest/status/подтверждённый receipt своего owner; не чужой и не обещание remote draft.
- POST `/grammar/missions/:missionId/complete` — immutable completion envelope, один terminal receipt.
- POST `/grammar/missions/:missionId/abandon` — authenticated owner + expected mission revision закрывает миссию при UNKNOWN_LOCAL_HISTORY без original token; terminal partial/unknown-history receipt, без новых ответов, XP и продвижения. Повтор идемпотентен. Уже известные серверу факты не стираются; поздний ответ прежнего устройства получает existing receipt/conflict и сохраняет собственную локальную копию.
- GET `/grammar/missions/:missionId/receipt` — определить исход при потере ответа на POST.
- GET `/grammar/missions/history?cursor=...` — ограниченные summary; details отдельным GET по missionId.
- GET `/grammar/objectives` — canonical цель/stage/due/reason/availability, без чувствительных raw answers.

Не добавлять endpoint только ради каждой картинки/кнопки. Номер поля и wire schema фиксирует тикет 11; OpenAPI обновляется с API, не задним числом.

Минимальный default-off server flag, objective allowlist и проверка approval реализуются одновременно с issue API, а не откладываются до финального rollout. Для unit/API/E2E разрешена **инъекция тестового catalog registry через локальный test bootstrap** (NODE_ENV=test, loopback, отдельные данные). Она маркирует выбранные реальные draft packs как fixture-approved только внутри процесса; не меняет production content review и не принимает override из HTTP/client flag. Нормальный production path по-прежнему отвергает draft, это отдельный отрицательный тест. Human approval не блокирует написание и реальные локальные API/E2E, но блокирует выдачу этих draft packs ученикам.

GET активной миссии возвращает read-only summary/план ролей, **не новый completionToken для пустого прохождения**. Продолжение независимого блока требует исходного device journal + original manifest/token. Если journal потерян/очищен или используется другое устройство, показать `UNKNOWN_LOCAL_HISTORY`: можно закрыть как partial/practice-only и получить свежую форму по обычным квотам, но нельзя восстановить пустой «unassisted» runner из одного GET. Original device offline ответы не обещаны на другом устройстве. Потерянный ответ на issue восстанавливается exact retry исходного requestId только пока локально сохранён request intent; это не универсальное восстановление любого старого блока.

Один активный server-issued manifest на owner. Повтор запроса с тем же requestId возвращает его; новый конфликтующий запрос → ACTIVE_MISSION_EXISTS с безопасным summary. Чтобы начать другой, завершить текущий partial (или получить его уже сохранённый receipt). Локально offline partial можно надёжно поставить в очередь и начать **cached training**; новый server manifest выдаётся после приёма предыдущего partial. Несколько завершённых envelopes могут ожидать синхронизации, активный UI draft один.

Одна вкладка владеет изменяемым draft через существующий Web Locks contract. Plain localStorage read/compare/write **не считается атомарным CAS**. V1 при отсутствии требуемого coordination API не запускает новую scored mission и не делает конкурирующие writes: показывает историю/совместимую тренировку и объяснение неподдерживаемого режима. Вторая вкладка показывает «Занятие открыто в другой вкладке» и чтение/явный takeover. Takeover меняет generation только при полученном lock; старый writer не перезаписывает snapshot. Между устройствами серверный optimistic revision предотвращает два продвижения; latest unsent text другого устройства не обещан. Конфликт не удаляет исходные ответы. Возможный IndexedDB transactional fallback — отдельная задача с 2-tab тестами, не подразумеваемая гарантия v1.

Server issuedAt >= eligibleAt обязателен для delayed/maintenance. Новизна определяется owner exposure + reserved form inventory, не Math.random без истории. Manifest TTL7 суток. Pending completion после истечения принимается как expired_practice, не выбрасывается. Состояние подписки/owner определяет обычный auth contract; если доступ прекратился, сохранить локальный envelope, показать access_required, не обходить подписку и не стирать ответы.

Checkpoint initial в guided и fast-track делит quota: не более одного выданного checkpoint цели за 24 ч; resume той же выдачи не расходует её снова. Если guided только что прочитан, это не запрещает initial. Для delayed/maintenance сервер дополнительно берёт max(scheduleDueAt,lastRecordedTeachingAt+24 ч,retryNotBefore). LastRecordedTeachingAt — acceptedAt последнего receipt с worked/guided/repair/содержательной помощью; успешный неассистированный checkpoint не считается teaching. Перед issue клиент обязан flush pending teaching поцели либо остаться training-only. Late пришедшее teaching не позволяет задним числом переиграть уже выданный receipt; сохраняется как конфликт порядка/низкая определённость, новый delayed не продвигается на основании спорного порядка. Exact replay уже принятого receipt неизменяем.

Offline cached guided не имеет serverToken. Он закрывается через тот же complete endpoint с `offlineTraining:true`, новым missionId и localManifest, ссылающимся на approved training form/version. Сервер принимает только authored worked/guided/repair этой формы, заново проверяет их и создаёт закрытую practice-only mission/receipt. Existing mission с этимID не подменяется; unique owner+ID обязательны. Никаких checkpoint-ролей/повышения/новых independent stamps в таком envelope. Этот путь может записать partial/completed участие независимо от оставшегося active server manifest, но не создаёт вторую активную server миссию. Raw user counters не authority даже здесь.

## C5. Canonical completion и атомарность

В complete сервер:
1. Аутентифицирует owner, проверяет manifest, версию, payload bounds, identity и exact replay.
2. Проверяет ровно ожидаемые записи/роли/порядок; восстановленные help events не могут уменьшаться. Клиентские `correct`, score, stage, XP, dueAt игнорируются/отклоняются.
3. Повторно оценивает ответы общим checker по сохранённой версии контента. Проверяет independence/quota/eligibility/expiry, вычисляет результат.
4. В **одной repository mutation/transaction** сохраняет receipt, history detail, objective evidence/exposure, participation/module-attempt fact и unlock facts. Прогресс не появляется раньше receipt.
5. Возвращает canonical receipt и запускает существующее безопасное обновление плановых проекций. Если оно отдельно, хранит durable planSync=pending; повторяемый server reconciliation с детерминированным receiptId. Не полагаться на новую вкладку ученика для завершения.

Rewards выводятся из одного participation fact и уникальных unlock facts. Для summary `grammar-mission-summary-v1` сервер вычисляет `rewardEligible` по spec§09; partial и неполный блок всегда false. Калькулятор наград обязан явно фильтровать такой typed fact: существующее правило «любая grammar row сduration/maxScore» иначе начислит 10 даже за один partial ответ. Этот флаг и typed origin запрещены к созданию через generic client-reported module-attempt endpoint; только canonical service. Legacy facts сохраняют прежний контракт. Не отправлять второй moduleAttempt из gReportEvidence для этой же mission. Все receipts присутствуют в истории независимо от rewardEligible; partial не потребляет дневную reward bucket. Unlock unique(owner,objective,stableCriterionId), policyVersion только provenance, без повторной выдачи при миграции.

File adapter: одна существующая serialized mutation с atomic file replace; crash до replace не виден, после replace виден весь receipt. Не выполнять сетевой adaptive-вызов под file lock. PostgreSQL: одна transaction с unique constraints и row/version lock; failure inject до commit отменяет все части. Не решать parity копированием бизнес-правил в SQL/JS по-разному.

Idempotency: (owner,missionId) ровно один terminal receipt; (owner,completionId) exact payloadDigest. Повтор тех же bytes/канонической структуры → тот же receipt, без повторной награды/продвижения. Тот же ID с другим ответом →409 PAYLOAD_CONFLICT. Different completionId для уже закрытой mission → вернуть существующий receipt либо 409 ALREADY_COMPLETED с его ID, **никогда** второе прохождение. Fingerprint по canonical JSON с стабильным порядком, не неустойчивому stringify входных object keys.

Две свежие попытки одного этапа не дают два этапа. expectedObjectiveRevision/stageAtIssue проверяются; устаревшая сохраняется как факт практики с явным stale outcome, независимое продвижение ровно у одной. Не превращать conflict в generic success.

## C6. Ответы API и поведение клиента

| Сигнал | Данные сохраняются? | Действие |
|---|---|---|
| 200/201 canonical receipt | Да, сервер | Подтвердить, очистить только соответствующий pending envelope |
| Timeout/network/5xx/429 | Да, локально | retry того жеID, exponential backoff+jitter/Retry-After; проверить receipt после неизвестного исхода |
| 401/403 OWNER_MISMATCH | В старом изолированном owner storage | остановить отправку; не присваивать новому owner |
| ACCESS_REQUIRED | Да, локально | профиль/доступ; автоматическая отправка после разрешённого входа |
| 409 ACTIVE_MISSION_EXISTS | Да | показать resume/partial-close; не создать вторую активную |
| 409 PAYLOAD_CONFLICT | Да, карантин копии | показать конфликт, canonical receipt отдельно; не бесконечный retry |
| STALE_EVIDENCE | Да, receipt практики | показать сохранённую работу и актуальный следующий шаг; без лишней награды |
| CONTENT_EXHAUSTED | Текущий черновик не трогается | guided или другая цель; никакой fake-new формы |
| CATALOG_UNAVAILABLE/UNSUPPORTED_VERSION | Envelope сохраняется | предложить обновление, серверный history доступен; не считать новым текущим каталогом |
| LOCAL_QUEUE_FULL / STORAGE_UNAVAILABLE | Существующий draft остаётся | явное сообщение, повтор/освободить синхронизацией; не обещать сохранение |
| 400 VALIDATION_ERROR | Да, диагностическая локальная копия | actionable error без секретов, не бесконечная очередь |

Legacy catch(error) и resolved `{status:'queue_full'}` — разные формы отказа; adapter нормализует обе в единый result, которого caller обязан дождаться.

`reported` у старого recorder означает durable принятие локальной очередью **или** сервером, не обязательно сетевую доставку. Это отличается от `confirmed`, которое требует canonical server receipt. Full queue и ошибка записи не считаются durable принятием; эти два смысла запрещено смешивать в UI и тестах.

## C7. Offline-queue и PWA

Использовать существующие owner/generation, Web Locks и подход ограниченных queues. New mission envelopes — один bundle на mission, максимум 20,64KiB каждый; писать одним атомарным локальным record до обещания «Сохранено на устройстве». Если выбран IndexedDB, транзакция и upgrade path обязательны; если существующий storage обеспечивает контракт, не вводить IndexedDB ради самого инструмента. Реальный quota failure обязателен в тесте.

Прогнозировать место перед началом; при исчерпании в середине сохранить текущий draft при возможности и дать экспорт собственного ответа/повтор записи, без необоснованного обещания. Не чистить автоматически unsent работу ради новой миссии.

Чередование partial-close→new start сохраняет причинный порядок. Flush идёт oldest-first для одногоowner; подтверждённый receipt удаляется поID, не очисткой всей очереди. Logout не отправляет старые данные новомуowner. Account delete чистит серверные данные и соответствующий local owner namespace при следующем безопасном контакте.

PWA кэширует approved authored packs и renderer по release version. Новое cache-version не удаляет исходники для незавершённой совместимой миссии до миграции; server сохраняет допустимые предыдущие item revisions для pending envelopes. Список поддержанных legacy manifests явно в compatibility tests. Прототипы/аудитные файлы не попадают в assets.

## C8. Миграция и rollout

Аддитивные `grammarMission...` данные; старые grammarMastery/runner/history читаются без изменения смысла. Для legacy runner завершение использует прежний snapshot/catalog. Новый экран предлагает его закончить, не теряет ответ при первом визите после релиза.

Rollout задаётся server config: feature enabled + allowlist topic/objective + approved content revision. Default off. Начальная allowlist ровно pilot objective. Клиентский флаг не authority. Не вкладывать секреты/пользовательские IDs в commit.

Старый клиент не может через legacy mastery-events подтвердить новую objective. Его legacy evidence сохраняется как legacy; summary не объединяет его с новой independent печатью. Обновление rollout не меняет семантику уже выданного manifest (pinned policy).

Generic progress save/merge и generic module-attempt endpoints не могут создавать или перезаписывать server-owned manifests, objective evidence, receipts, exposures и reward eligibility. В file adapter держать эти данные вне свободно объединяемого client progress либо явно исключить их на всех путях merge; PostgreSQL предоставляет ту же защиту. Проверять подстановку этих полей отдельными отрицательными API-тестами.

Rollback: выключить выдачу новых manifests; завершение/синхронизация/history уже выданных продолжают работать. Не откатывать destructive migration, не удалять receipts/answers/награды. Перед необратимым legacy removal нужен отдельный этап, отсутствующий в этом пакете.

## C9. История, privacy, retention

Raw answer нужен для объяснения, но не для вечных reward-dedupe. Предлагаемая продуктовая политика: detail с raw answers90 суток с acceptedAt; после — summary, item revisions/вердикты/assistance и canonical receipt без текста. Незавершённый локальный draft не стирать фоново только потому, что прошёл срок; показывать его дату и дать осмысленное закрытие.

Hash для idempotency не должен служить бессрочным хранилищем низкоэнтропийных ответов: хранить keyed digest/receipt tombstone в рамках существующего server secret management; никаких значений ключей в коде. Dedupe mission/reward IDs сохраняются до удаления аккаунта; поздний повтор после raw purge возвращает summary receipt, не повторяет начисление.

owner data export включает новые details/summaries/награды/exposures; delete удаляет их и server-issued tokens. Не менять общую privacy policy бессодержательным шаблоном: тикет 34 согласует заявленный срок с текущим документом/механизмом retention, фиксирует новый контракт и тесты. Это предлагаемая политика продукта, не юридическое заключение.

## C10. Диагностика и проверяемость

Логи: requestId,missionId,receiptId,resultCode,version,duration,queue status; без текста ответа/token/cookie. Аналитика отделяет guided/independent/delayed/assisted и впервые выданное family; не суммирует их в красивый общий accuracy.

В широком adaptive/module-attempt контракте evidence_quality остаётся `client_reported`; добавить версионированное summary metadata `grading=server_recomputed`, independent/support/delayed counters. Не переименовывать его в «server_verified_unassisted»: сервер пересчитал текст, но отсутствие помощи не доказал. Новый objective reducer использует собственные явно ограниченные recorded-help факты. Изменение глобального веса adaptive evidence не входит в этот rollout.

Публичные interfaces тестируются через реальный entrypoint. Не подменять module под тестом тем же алгоритмом, не тестировать сохранение через fake API success без настоящего repository. UI E2E обязан использовать fresh build + isolated local account + real server. File и Postgres проходят одинаковые contract scenarios. Машинные проверки и human/learning gates различны; полный набор в acceptance.md.
