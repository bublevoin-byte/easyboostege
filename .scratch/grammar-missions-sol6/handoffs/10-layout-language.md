# Handoff: 10 — строки каталога и языковая разметка

Status: done после отдельного коммита задачи 10.
Commit: `git log -1 --format=%H -- .scratch/grammar-missions-sol6/issues/10-layout-language.md` после фиксации.
Дата: 2026-09-30.
Исходная точка: `214c861e98bf54ef49aaa1a2446d0dbf59bf3c88`. В обычном индексе 126 ранее подготовленных файлов владельца; в `public/screens/grammar.js` и `e2e/grammar-2-release.test.js` были его другие незакоммиченные изменения, сохранённые при переносе.

## Результат для ученика

Подпись длинного завершённого подхода и другая статистика остаются внутри своей строки каталога на телефоне и планшете. Английский текст темы, задания, ответа и экзамена помечен `lang=en`; русские подсказки и состояние остаются русскими. Доступное имя кнопки темы теперь берётся из её видимого, языково размеченного содержимого вместо смешанной `aria-label`.

## Изменения

- `public/screens/grammar.js`: безопасный вывод английских отрезков внутри смешанного текста, включая разрешённые `<b>/<br>` в теории; языковая разметка заголовков, каталога, выбора, ввода, разбора и экзамена. У общей кнопки темы и заголовка упражнения убрана смешанная `aria-label`; невидимое русское слово «пропуск» сохраняет смысл пробела, а экзаменационный label сохраняет русское назначение и английское слово. Прогресс-бар сообщает `aria-valuetext` по-русски.
- `e2e/grammar-2-release.test.js`: containment каждой строки на 320/375/720/1024 CSS px и обеих темах, DOM/accessible-name язык темы, задания, ответа и экзамена.
- CSS не изменён: предыдущее `display:block` у прогресс-бара уже устраняло измеренный выход подписи; текущие размеры и скриншоты это подтвердили. Иллюстрации и `englishTextHelpMarkup` владельца сохранены.

## Проверки

| Команда или сценарий | Результат и exit code | Доказательство |
|---|---|---|
| Связанные unit после итоговой правки | PASS, 76/76, exit 0 | `evidence/10/related-final.log` локально |
| `npm run build:frontend` | PASS, 693 verified assets, artifact `3c554dd5a62150bbc0c848fd08094795b68d1cd6dedcf368d2916f5442725afb` | `evidence/10/build-main.log` локально |
| Grammar 2 release E2E, ответный формат, text triage, participation, bounded review | PASS, все exit 0 | `evidence/10/release-browser-main.log`, `grammar-*.test.js.log` локально |
| Визуальный осмотр текущего стиля | длинный статус внутри строки, результат без видимой регрессии | `evidence/10/participation-catalog.png`, `participation-result.png` |
| Impeccable layout detector | PASS, `[]`, exit 0 | запуск после редактирования main UI |
| `npm run lint` / `npm run check` | PASS / PASS, оба exit 0; syntax 706 файлов, inline 188 | `evidence/10/lint-final.log`, `check-final.log` локально |
| Полный `npm test` с concurrency 4 | PASS, 4013 total, 3814 pass, 0 fail, 199 skip, exit 0; 3019321 мс | `evidence/10/npm-test-main.log` локально |
| Чистый candidate 10 в отдельном worktree | lint/check/build/Grammar release E2E PASS, exit 0 | `evidence/10/clean-*.log` там |
| Физические устройства, PostgreSQL, production, платный ИИ, реальные ученики | НЕ ПРОВЕРЕНО | Не входят в тикет |

## Решения и ограничения

Это refinement существующего Paper-мира без новой визуальной концепции. Согласно [W3C APG](https://www.w3.org/WAI/ARIA/apg/practices/names-and-descriptions/) `aria-label` заменяет доступное имя из дочернего содержимого, а [W3C H58](https://www.w3.org/WAI/WCAG21/Techniques/html/H58.html) рекомендует `lang` для смены языка внутри страницы. Поэтому смешанная `aria-label` удалена там, где она скрывала языковые узлы. Геометрия проверена в CSS viewport и по текущему снимку; это не проверка физического Pad 7 или 200% системного масштаба.

## Следующая задача

После завершения 10 сверить map; независимо доступен тикет 11 с доменной моделью миссий. Перед ним снова прочитать CONTEXT/ADR и соответствующие контракты.
