# Handoff: 07 — восстановление после сохранённого «Далее»

Status: done после отдельного коммита задачи 07.
Commit: `git log -1 --format=%H -- .scratch/grammar-missions-sol6/issues/07-checkpoint-recovery.md` после фиксации.
Дата: 2026-09-30.
Исходная точка: `f0862c7bb66272127c99821a1e7fbea8e9bbf277` после тикета 06. Обычный Git index основного checkout содержит 126 прежних файлов владельца; его не менять. В основном `public/screens/grammar.js` есть его незакоммиченные правки соседнего review-restore, сохранённые при точечном переносе.

## Результат для ученика

Если приложение закрывается сразу после нажатия «Следующее задание», оно вновь открывает следующий неотвеченный вопрос. Последнее «Завершить подход» сохраняет все ответы и запускает завершение ровно с последнего checkpoint. Старые снимки v4/v5 в фазе `advance` используют ту же семантику.

## Изменения

- `public/screens/grammar.js`: сохранённый `advance` уже имеет увеличенный индекс; restore меняет только фазу, проверяет индекс относительно числа подтверждённых ответов и допускает терминальный `advance` на границе очереди.
- `test/learning-activity-recorder.test.js`: контролируемое прерывание на обеих записях `advance`, на последующей записи `question`, на первом и последнем переходах; повторное восстановление, v4/v5 и повреждённый индекс.
- Новый `e2e/grammar-next-recovery.test.js`: локальный браузерный сценарий с двумя reload после сохранённого checkpoint.

## Проверки

| Команда или сценарий | Результат и exit code | Доказательство |
|---|---|---|
| VM-тест реальных границ `save()` в отдельном worktree | PASS, 3/3, exit 0 | `evidence/07/PRELIMINARY.md` |
| `test/grammar-active-runner.test.js`, `test/frontend-grammar.test.js`, `test/learning-activity-recorder.test.js` в основном checkout | PASS, 86/86, exit 0 | `evidence/07/focused-main.log` локально |
| Адаптированная A09 probe в основном checkout | PASS, два reload, exit 0 | `evidence/07/probe-next.mjs`, `probe-next-main.log` |
| `npm run lint` / `npm run check` в основном checkout | PASS / PASS, оба exit 0; syntax 705 файлов, inline 188 | `evidence/07/lint-main.log`, `check-main.log` локально |
| Свежая frontend-сборка в основном checkout | PASS, 693 verified assets, artifact `dc2721be72fa1d01b49ed90725cba80b4acaedc75a6341efb4eaae0217f7a50f`, exit 0 | `evidence/07/build-main.log` локально |
| Новый браузерный путь с двумя reload | PASS, exit 0, отдельный синтетический ученик | `evidence/07/next-browser-main.log` локально |
| Браузерные regression: bounded review, option ID, participation | PASS / PASS / PASS, все exit 0 | `evidence/07/grammar-review-bound.test.js.log`, `grammar-choice-order.test.js.log`, `grammar-participation.test.js.log` локально |
| Полный `npm test` с concurrency 4 | PASS, 4008 total, 3809 pass, 0 fail, 199 skip, exit 0; 2968459 мс | `evidence/07/npm-test-main.log` локально |
| Физические устройства, PostgreSQL, production, платный ИИ, реальные ученики | НЕ ПРОВЕРЕНО | Не входят в тикет |

## Решения и ограничения

Переход `advance` — уже сохранённое следующее положение, а не команда увеличить индекс при чтении. Повреждённые несогласованные снимки отвергаются. Проверка не меняет server-owned mastery, содержание заданий или политику наград. Оригинальный аудитный probe использует старый числовой выбор ответа; нужен изолированный адаптированный прогон без изменения исходного аудитного артефакта.

## Следующая задача

После завершения 07 проверить map; зависимый тикет 08 касается повторной отправки истории при `queue_full`.
