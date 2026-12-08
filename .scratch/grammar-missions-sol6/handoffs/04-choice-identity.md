# Handoff: 04 — стабильный вариант ответа при перемешивании

Status: done после отдельного коммита задачи 04.
Commit: `git log -1 --format=%H -- .scratch/grammar-missions-sol6/issues/04-choice-identity.md` после фиксации.
Дата: 2026-09-28.
Исходная точка: `1089c2f516dc4abe0e8b03960b077971b2ada532`; обычный Git index содержал 126 ранее подготовленных файлов владельца. В `public/screens/grammar.js` оставались его незакоммиченные изменения, в том числе owner-bound сохранение повторения.

## Результат для ученика

В новом подходе ответы на выбор показываются в перемешанном порядке. Выбор, вердикт и причина неверного ответа относятся к стабильному `optionId`, поэтому перестановка кнопок не меняет смысл. После перезагрузки видны тот же порядок и выбранный вариант; разбор также сохраняет порядок. Старый сохранённый снимок с числовым индексом открывается в исходном авторском порядке и переводится на `optionId` без смены ответа.

## Изменения

- `public/grammar-catalog.js`: вычисляемые `optionIds` и `correctOptionId` привязаны к ID и revision задания и авторскому слоту. Они не сериализуются в неизменяемый каталог; fingerprint текущей v5 остаётся `fnv1a32:5e6f0cc8`.
- `public/modules/grammar.js`: checker принимает `optionId`, сохраняет старый числовой путь для архивных вызовов; порядок строится детерминированно из seed экземпляра вопроса.
- `public/screens/grammar.js`: локальный снимок практики `grammar-runner-v6` хранит порядок каждого choice и выбранный ID. Новые и старые снимки валидируются и восстанавливаются без повторного перемешивания. В рабочем дереве также адаптирован существующий owner-bound review-код владельца; его прежние изменения в будущий коммит не включаются.
- `public/modules/practice.js`: раздел «Практика» распознаёт v6 как незавершённую работу.
- `test/grammar-choice-identity.test.js`, `test/frontend-aisy-practice.test.js`, `test/learning-activity-recorder.test.js`, `e2e/grammar-choice-order.test.js`: инвариант вердикта и диагностики при перестановках, четыре предсказуемые темы, reload, архивный v4 индекс, UI и переход «Продолжить».

## Проверки

| Команда или сценарий | Результат и exit code | Доказательство |
|---|---|---|
| Связанные unit (`choice`, active, mixed, recorder, Practice, recovery) | PASS, 110/110, exit 0 | `evidence/04/focused-main.log` локально |
| Grammar unit | PASS, 191/191, exit 0 | `evidence/04/grammar-unit-main.log` локально |
| `npm run build:frontend` до/после локальной правки подсказки | PASS / PASS, 693 assets; финальный artifact `33b6f54b330e2decc4ea25f76b22d1462e5f5f7668f02d2ea6f348552f5ce85a` | `evidence/04/build-main.log`, `build-final.log` локально |
| Браузер: ID, выбранный ответ, порядок и диагноз до/после reload, архивный v4 | PASS, exit 0; пять повторов на реально выданном вопросе прошли | `evidence/04/choice-browser-main.log`, `choice-shuffled.png`, `choice-shuffled-other.png` |
| Браузер: Grammar release, формат вопроса, текстовая диагностика | PASS, все exit 0 до локальной правки подсказки | `evidence/04/release-browser-main.log`, `response-browser-main.log`, `triage-browser-main.log` локально |
| Финальный browser-повтор после локальной правки подсказки | Choice E2E PASS; release E2E первый запуск FAIL на геометрии 720×320, отдельный повтор PASS | `evidence/04/choice-browser-final.log`, `release-browser-final.log`, `release-browser-final-retry.log` локально |
| `npm run lint` / `npm run check` после локальной правки подсказки | PASS / PASS, оба exit 0 | `evidence/04/lint-after-help.log`, `check-after-help.log` локально |
| Полный `npm test` с concurrency 4 | PASS, 3803 PASS, 0 FAIL, 199 SKIP, 4002 tests, exit 0; 3 628 632,6 ms | `evidence/04/npm-test-main.log` локально |
| Secret scan новых артефактов | PASS, exit 0 | `evidence/04/capture-secret-scan.log` локально |
| Физические устройства, PostgreSQL, production, платный ИИ, реальные ученики | НЕ ПРОВЕРЕНО | Не входят в тикет |

## Решения и ограничения

Содержимое каталога не менялось и новая content revision не нужна: ID вариантов — вычисляемое представление авторского порядка. Версия локального runner повышена до v6, потому что его данные теперь содержат проверяемый порядок. Архивные v4/v5 runner-снимки интерпретируют прежний индекс в авторском порядке. Серверное mastery-свидетельство по-прежнему хранит вердикт и диагностический ID, без текста ответа; выбранный option ID сохраняется в локальном черновике текущего вопроса. Персональные данные не использовались.

В локальном owner-bound EnglishTextHelp прежний список вариантов также приведён к видимому порядку. Эта правка остаётся вместе с пользовательским незакоммиченным кодом экрана; изолированный коммит содержит только чистые изменения задачи 04. Единичный отказ release E2E при 720×320 не воспроизвёлся при повторе; причина нестабильного измерения не установлена и не выдается за исправленную.

## Следующая задача

После закрытия 04 первый свободный тикет по числу — `issues/05-bounded-legacy-review.md`; сверить актуальную `map.md` и фактические пересечения файлов.
