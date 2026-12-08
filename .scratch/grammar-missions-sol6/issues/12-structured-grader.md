# 12 — Реализовать общий checker структурированных ответов

Status: ready-for-agent
Blocked by: 03, 11
Spec: .scratch/grammar-missions-sol6/spec.md
Executor: Sol 6, один свежий контекст

## Наблюдаемый результат

Новые choice/slots/sentence задания получают одинаковую честную оценку на клиенте и сервере через одну interface.

## Прочитать до работы

- contracts.md C1–C2,C5
- content.md K2–K4
- Результаты issues/03-accepted-answers.md и issues/11-domain-schema.md

## Что сделать

- Создать общий grade(ref,answer,{catalog}) с явным injected resolver; до появления полного registry использовать маленькие immutable fixtures через ту же interface. Проверять optionId, целые slot tuples и полные предложения.
- Реализовать ограниченную нормализацию, принятые варианты, known_error/possible_typo/unclassified и facet not_established. Не расширять ответы эвристикой, которая стирает отрицание/время.
- Вернуть структуру для цельного разбора, не считать UI или серверные effects внутри checker.

## Границы и файлы

- public/grammar-mission-grading.js — новый чистый модуль.
- test/grammar-mission-grading.test.js — публичная interface, реальные позитивные и отрицательные случаи.
- Не создавать storage, API, целый authored pack или evidence reducer в этом тикете.

## Definition of Done

- [ ] Одни inputs/ref/revision дают одинаковый результат при клиентском и серверном импорте.
- [ ] Правильные сокращения принимаются, неверное отрицание/время отвергается; кортеж нельзя собрать из несовместимых частей разных вариантов.
- [ ] Typo не автозачёт; unknown не объявляется точной grammar weakness.
- [ ] Нормализация не портит raw answer истории; альтернативный верный ответ не называется ошибочным.

## Проверка

- node --test test/grammar-mission-grading.test.js
- acceptance.md A01,A02,A04; полные проверки AGENTS перед коммитом.

## Правила выполнения

Один тикет — один свежий контекст Sol 6. Применимые AGENTS обязательны. Сохранить чужие изменения, не выполнять соседний тикет. Перед code commit: npm run lint, npm run check, npm test и точечные проверки. Никаких production/paid calls. Записать commands/results, commit, ограничения и handoff по ../handoff-template.md. Обновить status/map/прогресс.

## Comments

2026-09-28: задача добавлена после независимой проверки полноты пакета; реализация не начата.
