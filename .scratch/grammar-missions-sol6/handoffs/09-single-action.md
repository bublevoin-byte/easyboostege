# Handoff: 09 — разбор сохраняется после двойного нажатия

Status: done после отдельного коммита задачи 09.
Commit: `git log -1 --format=%H -- .scratch/grammar-missions-sol6/issues/09-single-action.md` после фиксации.
Дата: 2026-09-30.
Исходная точка: `16f607325332b2c0c700863f9cfe0761a36a3627`. Обычный индекс основного checkout сохраняет 126 staged-файлов владельца; `public/screens/grammar.js` и `e2e/grammar-2-release.test.js` имели его прежние незакоммиченные изменения, сохранённые при точечном переносе.

## Результат для ученика

Реальный быстрый двойной клик по «Проверить ответ» проверяет ответ один раз и оставляет разбор видимым. Отдельное нажатие «Следующее задание» работает мышью, касанием, Enter и Space без таймерной блокировки.

## Изменения

- `public/screens/grammar.js`: событие клика передаётся в `gAfterExplain`; второе mouse-like событие с `detail>1` не переводит на следующий вопрос. Touch определяется по `pointerType` или `sourceCapabilities`, поэтому быстрый отдельный touch tap не блокируется.
- `e2e/grammar-2-release.test.js`: физический Playwright `mouse.dblclick` на Check, счётчики и видимость разбора, затем отдельные mouse/Enter/Space действия; отдельный `hasTouch:true` контекст нажимает Check и Next касанием.

## Проверки

| Команда или сценарий | Результат и exit code | Доказательство |
|---|---|---|
| Красный браузерный сценарий до исправления | FAIL по ожидаемому дефекту: `click(detail=2)` активировал Next, индекс перескочил с 1 на 2, разбор исчез | `evidence/09/PRELIMINARY.md`, `evidence/08/preliminary-09-red.log` в отдельном worktree |
| Свежая сборка, полный Grammar 2 release E2E после предварительного исправления | PASS, exit 0 в отдельном worktree; 590 assets там | `evidence/09/preliminary-final.log` |
| Lint/check после предварительного исправления | PASS/PASS, exit 0 в отдельном worktree | `evidence/09/PRELIMINARY.md` |
| Связанные Grammar unit в основном checkout | PASS, 90/90, exit 0 | `evidence/09/related-main.log` локально |
| Свежая frontend-сборка в основном checkout | PASS, 693 verified assets, artifact `de55a39ed16daec0ffaf486e1ef94d2de7f4bd0ad1d1469e349885934d474a5e` | `evidence/09/build-main.log` локально |
| Grammar 2 release E2E на основном checkout | PASS, exit 0, включая реальный dblclick, мышь, Enter, Space и touch | `evidence/09/release-browser-main.log` локально |
| Next recovery, history retry, option ID E2E | PASS / PASS / PASS, exit 0 | `evidence/09/grammar-*.test.js.log` локально |
| `npm run lint` / `npm run check` в основном checkout | PASS / PASS, оба exit 0; syntax 706 файлов, inline 188 | `evidence/09/lint-main.log`, `check-main.log` локально |
| Полный `npm test` с concurrency 4 | PASS, 4013 total, 3814 pass, 0 fail, 199 skip, exit 0; 2982724 мс | `evidence/09/npm-test-main.log` локально |
| Физические устройства, PostgreSQL, production, платный ИИ, реальные ученики | НЕ ПРОВЕРЕНО | Не входят в тикет |

## Решения и ограничения

Блокировка опирается на метаданные нативного события, а не на задержку. `detail=2` у двух отдельных быстрых touch tap наблюдался в Chromium, поэтому универсальный запрет `detail>1` был отклонён. Физический телефон здесь не проверялся.

## Следующая задача

После закрытия 09 проверить map: зависимый тикет 10 касается принадлежности строк каталога и языковой разметки.
