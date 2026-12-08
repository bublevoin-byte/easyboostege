# 13 — Реализовать registry, разрешение версий и выбор свежих форм

Status: ready-for-agent
Blocked by: 11, 12
Spec: .scratch/grammar-missions-sol6/spec.md
Executor: Sol 6, один свежий контекст

## Наблюдаемый результат

Потребитель получает точную immutable revision задания и полную допустимую форму либо понятную причину недоступности, без фиктивной новизны.

## Прочитать до работы

- contracts.md C1–C2,C4,C8
- content.md K4–K7
- Результаты issues/11-domain-schema.md и issues/12-structured-grader.md

## Что сделать

- Создать resolveItem(ref), resolveForm(ref), validatePack и selectForm с injected registry/exposure snapshot. В этом тикете маленькие fixtures, production54items авторят следующие задачи.
- Проверять role eligibility, objective-specific intent/facet taxonomy, полные quotas, approval/revision и semantic families. expectedIntention из темы 3 не зашивать глобальным enum для будущих 20 тем.
- Вернуть CONTENT_EXHAUSTED/content_not_approved/quota_unavailable без повторного выбора знакомого. Серверная reservation/transaction появится позже, selector остаётся чистым.

## Границы и файлы

- public/grammar-mission-content.js — новый registry/selector.
- test/grammar-mission-content-registry.test.js — свежесть, версии, quota, approval и детерминизм.
- Не добавлять API, полный контент или запись exposures напрямую.

## Definition of Done

- [ ] Все канонические fixture ответы проверяются настоящим grader из 12.
- [ ] НовыеID со старымfamily не проходят novelty; восстановление той же reservation не расходует другую форму.
- [ ] Неполная форма или неподходящая quota недоступна; нет random fallback на старое.
- [ ] Историческаяrevision разрешается отдельно от текущей; test fixture approval не изменяет production review.

## Проверка

- node --test test/grammar-mission-content-registry.test.js
- acceptance.md A01,A18,A31; полные проверки AGENTS перед коммитом.

## Правила выполнения

Один тикет — один свежий контекст Sol 6. Применимые AGENTS обязательны. Сохранить чужие изменения, не выполнять соседний тикет. Перед code commit: npm run lint, npm run check, npm test и точечные проверки. Никаких production/paid calls. Записать commands/results, commit, ограничения и handoff по ../handoff-template.md. Обновить status/map/прогресс.

## Comments

2026-09-28: задача добавлена после независимой проверки полноты пакета; реализация не начата.
