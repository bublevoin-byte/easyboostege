# Handoff: 03 — доказанные варианты ответа и честная диагностика текста

Status: done после отдельного коммита задачи 03.
Commit: `git log -1 --format=%H -- .scratch/grammar-missions-sol6/issues/03-accepted-answers.md` после фиксации.
Дата: 2026-09-28.
Исходная точка: `07b4d5e675adbb719492683039a53ae942b67201`; обычный Git index содержал 126 ранее подготовленных файлов владельца, а `public/screens/grammar.js`, `docs/openapi.yaml` и `PROGRESS.md` имели его незакоммиченные правки.

## Результат для ученика

Восемь доказанных стандартных ответов больше не отклоняются: например, «We're not waiting for anyone.» принимается наряду с полной формой и остаётся видимым как **верный ответ ученика**. При этом «We is not waiting…» по-прежнему отклоняется. Если ученик пишет `watchse`, тренажёр отмечает возможную опечатку; `watch` и `is watching` имеют разные описанные редактором причины; `banana` остаётся неизвестным случаем без выдуманной точной слабости и без точечного transfer по ней.

## Изменения

- `public/grammar-tenses-content.js` и `public/grammar-verb-constructions-content.js`: восемь конкретных альтернатив без глобального раскрытия сокращений или удаления пунктуации.
- `public/grammar-catalog-content.js` и `public/grammar-catalog.js`: v4 заморожен как адресуемый снимок; v5 содержит новые ключи и версионированную модель диагностики. Изменённые ключи и один новый authored diagnostic получают item revision 5; прежние v3/v4 занятия разрешаются своими версиями.
- `public/modules/grammar.js`: `known_error`, `possible_typo`, `unclassified`; возможная опечатка не засчитывается правильной. Исторические задания без новой модели сохраняют старое поведение.
- `public/screens/grammar.js`: неизвестному тексту не назначается fallback `errorSkill`, а подтверждённый вариант ученика показывается как правильный. `docs/openapi.yaml` описывает текущую v5 и архивную v4 для сохранённых сессий.
- Тесты содержания, каталога, прогресса и браузерного пути проверяют принятие/отклонение, старые версии, отсутствие ложных `independentError` и принятый вариант на экране. `test/learning-activity-recorder.test.js` теперь использует authored choice для точной слабости и отдельно проверяет отсутствие точной слабости у произвольного текста.

## Проверки

| Команда или сценарий | Результат и exit code | Доказательство |
|---|---|---|
| Grammar unit, включая новый набор принятия и диагностики | PASS, 189/189, exit 0 | `evidence/03/grammar-unit-main.log` локально |
| `node --test test/learning-activity-recorder.test.js` | PASS, exit 0 | `evidence/03/learning-recorder-main.log` локально |
| `node --test test/voice-tutor-core-catalog.test.js` | PASS, exit 0 | `evidence/03/voice-main.log` локально |
| `npm run openapi:grammar:check` | PASS, exit 0 | `evidence/03/openapi-main.log` локально |
| `npm run build:frontend` | PASS, 693 assets; artifact `0ddb77debed2a90aee9b463f6f9c56cf4d0ac061306445dad938adb61cd07f17` | `evidence/03/build-main.log` локально |
| Браузер: четыре неверных ввода + принятый вариант | PASS, exit 0; синтетический ученик, 390×844 | `evidence/03/triage-browser-main.log`, `accepted-variant.png` |
| Браузер: v5 вопросы, архив v3, восстановленный v3 пробник | PASS, exit 0 | `evidence/03/response-format-main.log` локально |
| Финальные `npm run lint` / `npm run check` после правки старых тестов | PASS / PASS, оба exit 0 | `evidence/03/lint-final.log`, `check-final.log` локально |
| Старый диагностический `probes.mjs` | exit 1 по всему историческому набору; **8/8** доказанных альтернатив PASS. Три ответа, подразумевавшие старый формат двух пропусков, намеренно не принимаются после задачи 02 | `evidence/03/legacy-probes-main.log`, `probe-results-now.json` локально; исходный untracked результат восстановлен по SHA-256 |
| Первый полный `npm test`, concurrency 4 | Остановлен после трёх устаревших ожиданий точной ошибки от произвольного текста | `evidence/03/npm-test-main.log` локально |
| Финальный полный `npm test`, concurrency 4 | PASS, 3800 PASS, 0 FAIL, 199 SKIP, 3999 tests, exit 0; 3 806 975,7 ms | `evidence/03/npm-test-final.log` локально |
| Явные кандидаты, включая PNG-кадр | Secret scan PASS, exit 0 | `evidence/03/capture-secret-scan.log` локально |
| Физические устройства, PostgreSQL, production, платный ИИ, реальные ученики | НЕ ПРОВЕРЕНО | Не входят в тикет |

## Решения и ограничения

Новые варианты дописаны только к восьми названным ID; контрастные ошибки защищены тестами. Модель `text-triage-v2` версионирована каталогом v5 и применяется к новым заданиям. `known_error` требует конкретного authored ответа и причины; близкий по написанию ответ только `possible_typo`, прочие неверные ответы `unclassified`. Ни один из последних двух случаев не создаёт точного диагностического указателя. Старые каталоги не мигрируют задним числом. Правила терминальной пунктуации пока наследуются от действующего нормализатора; этот тикет не меняет их для всего банка.

`public/screens/grammar.js` и `docs/openapi.yaml` содержали правки владельца. Для будущего коммита подготовлены только изменения задачи 03 поверх чистого HEAD в отдельном Git index; текущее рабочее дерево владельца сохраняется.

## Следующая задача

После закрытия 03 первый свободный тикет по числу — `issues/04-choice-identity.md`. Перед началом проверить актуальный `map.md` и конфликтующие пути.
