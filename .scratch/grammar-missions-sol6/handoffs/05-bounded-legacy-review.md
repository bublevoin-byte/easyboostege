# Handoff: 05 — ограниченное восстановление в текущем повторении

Status: done после отдельного коммита задачи 05.
Commit: `git log -1 --format=%H -- .scratch/grammar-missions-sol6/issues/05-bounded-legacy-review.md` после фиксации.
Дата: 2026-09-28.
Исходная точка: `4a5b07a43b19f54c4c5ead4d291fcdb22c92e69d`; обычный индекс содержал 126 ранее подготовленных файлов владельца, а экран Grammar и `PROGRESS.md` оставались изменёнными в его рабочем дереве.

## Результат для ученика

После ошибки в due-review ответ объясняется и тот же вопрос может появиться ещё один раз как учебный повтор. Вторая ошибка не добавляет третий вопрос. Даже если повтор дан верно, первая самостоятельная ошибка остаётся в результате, поэтому показанный ответ не повышает освоение. Итог говорит, доступен следующий обучающий подход сейчас или запланирован позже.

## Изменения

- `public/modules/grammar.js`: review-ветка `applyAnswer` считает экземпляры item ID в самой очереди и добавляет не больше одной копии. Эта граница переживает сериализацию без дополнительного счётчика.
- `public/screens/grammar.js`: разбор различает первый промах, учебный повтор и исчерпание попыток; итог явно описывает доступность следующего обучающего повторения. Прежний owner-bound review-код владельца сохранён; коммитный снимок содержит только изменения задачи 05 на чистом HEAD.
- `test/grammar-mastery.test.js`, `test/frontend-grammar.test.js`, `test/learning-activity-recorder.test.js`, `e2e/grammar-review-bound.test.js`: 12 исходных ошибок, правильный ответ после показа ключа, сохранение/возобновление очереди, assisted-свидетельство, конечный результат и браузерный путь на синтетическом ученике.

## Проверки

| Команда или сценарий | Результат и exit code | Доказательство |
|---|---|---|
| Unit модуля, экрана и owner-bound review | PASS, 86/86, exit 0 | `evidence/05/focused-final.log` локально |
| Grammar unit | PASS, 192/192, exit 0 | `evidence/05/grammar-unit-main.log` локально |
| `npm run build:frontend` | PASS, 693 assets; artifact `a81fbaa11681fe70b1bbdf66a99958de5b7b6ea6db5e5047825b2068ca7b8fda` | `evidence/05/build-main.log` локально |
| Браузер: due-review, reload после ошибки, конечная очередь и результат | PASS, exit 0; синтетический локальный ученик, 390×844 | `evidence/05/review-browser-capture-final.log`, `review-first-error.png`, `review-result.png` |
| Браузер: Grammar release и option ID | PASS / PASS, exit 0 | `evidence/05/release-browser-main.log`, `choice-browser-main.log` локально |
| `npm run lint` / `npm run check` | PASS / PASS, оба exit 0 | `evidence/05/lint-main.log`, `check-main.log` локально |
| Оригинальный `reliability/probe.mjs` | Остановлен: зацикливается на удалённом числовом API выбора; исходный audit-result восстановлен по SHA-256 | `evidence/05/reliability-probe.log` локально |
| Локально адаптированная копия probe | A06 PASS; общий exit 1 на других известных случаях | `evidence/05/reliability-probe-adapted.log`, `probe-results.json` локально; оригинал не менялся |
| Первый полный `npm test` с concurrency 4 | Остановлен после одного FAIL в нестабильном Windows PID-тесте, не относится к грамматике | `evidence/05/npm-test-main.log` локально |
| PID-тест отдельно | PASS, exit 0 | `evidence/05/pid-reuse-targeted.log` локально |
| Повторный полный `npm test` с concurrency 4 | PASS, 3805 PASS, 0 FAIL, 199 SKIP, 4004 tests, exit 0; 3 257 850,2 ms | `evidence/05/npm-test-final.log` локально |
| Secret scan новых снимков и E2E | PASS, exit 0 | `evidence/05/capture-secret-scan.log` локально |
| Физические устройства, PostgreSQL, production, платный ИИ, реальные ученики | НЕ ПРОВЕРЕНО | Не входят в тикет |

## Решения и ограничения

Новый счётчик попыток не хранится: восстановленная очередь сама содержит исходный экземпляр и максимум один повтор. Это сохраняет детерминированность при reload. `errT` остаётся выставленным после первого промаха, а показ правильного ответа отмечает помощь. Серверный график mastery не менялся; результат использует подтверждённый `eligibleAt`. Если неудачная assisted-проверка остаётся due, экран честно говорит, что следующий **обучающий** подход доступен сейчас, без обещания роста освоения.

Адаптированный probe хранится только как локальное диагностическое свидетельство. Его другие FAIL относятся к отдельным задачам по Next, очереди истории и рекомендациям; не интерпретировать общий exit 1 как падение A06 или как полный PASS тренажёра.

## Следующая задача

После закрытия 05 первый свободный тикет по номеру — `issues/06-truthful-participation.md`; перед работой сверить `map.md` и фактические пути.
