import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('.',import.meta.url));
const names=(await fs.readdir(path.join(root,'issues'))).filter(n=>/^\d\d-.*\.md$/.test(n)).sort();
const rows=[];
for(const name of names){const s=await fs.readFile(path.join(root,'issues',name),'utf8');rows.push({name,id:name.slice(0,2),title:s.match(/^# \d\d — (.+)$/m)[1],status:s.match(/^Status: (.+)$/m)[1],deps:s.match(/^Blocked by: (.+)$/m)[1]});}
const done=new Set(rows.filter(r=>r.status==='done').map(r=>r.id));
const available=rows.filter(r=>r.status==='ready-for-agent'&&(r.deps==='—'||r.deps.split(',').every(d=>done.has(d.trim()))));
const working=rows.filter(r=>r.status==='in-progress').map(r=>r.id);
const frontierLine=available.length?`Текущая frontier: ${available.map(r=>r.id).join(', ')}. Исполнителю брать один тикет в свежем контексте.`:working.length?`Сейчас в работе: ${working.join(', ')}. Следующая frontier появится после закрытия зависимостей.`:'Нет готового автоматического тикета; посмотреть Blocked by и человеческие задачи.';
const table=rows.map(r=>`| ${r.id} | [${r.title}](issues/${r.name}) | ${r.deps} | ${r.status} |`).join('\n');
const text=`# Карта работ для Sol 6

Version:1.0. Всего42задачи; выполнено ${done.size}, в работе ${working.length}. Источник статуса — отдельный тикет. Таблица обновляется из него командой refresh-map.mjs, без изменения реализации.

## Порядок этапов

| Этап | Тикеты | Что становится готово |
|---|---|---|
| Исходная точка |01| Текущий checkout, воспроизведения, реальные seams |
| Исправления тренажёра |02–10| Ответы, помощь, повторение, сохранение, базовый UX |
| Домен и контент |11–19| Схема, checker, registry, policy, четыре ограниченные партии контента и независимая проверка |
| Данные и исполнение |20–26| File/PG, выдача и завершение, очередь, runner |
| Интерфейс и интеграции |27–35| Миссия, результат, каталог, история, повторение, награды, план, privacy, совместимость |
| Приёмка и пилот |36–41| Браузер/PG, языковой редактор, устройства, протокол и наблюдение учеников |
| Расширение |42| Следующие небольшие партии по результатам пилота |

**${frontierLine}** Числовой порядок — безопасная последовательность; dependencies определяют фактическую готовность.

Человеческие задачи:38,39,41. Они не блокируют разработку кода под выключенным rollout. Issue API имеет отдельный injected test catalog для настоящих локальных E2E без ложной отметки teacher-approved. Для42 нужен не только done41, но и фактический GO пилота; при NO-GO сначала адресные исправления.

| ID | Результат | Blocked by | Status |
|---|---|---|---|
${table}

## Параллельность и свежий контекст

По умолчанию задачи идут последовательно. После01 допустимы независимые полосы: legacy02–10 и новые contracts11–14 при непересекающихся фактических файлах. После14 repository20 может готовиться параллельно контенту15–19. Все authors15–18 идут последовательно из-за общего inventory/family/test registry. Reviewer19 должен быть новым контекстом относительно авторов.

Нельзя одновременно редактировать общий screen, sync, repositories, checker/contract, OpenAPI, content registry или один test-файл. Перед параллельным запуском сверить фактический write-set, не только номера задач. При пересечении работать последовательно либо сначала разделить задачу.

Один тикет — один агент в свежем контексте — один отдельный коммит. После handoff исполнитель останавливается. Новый тикет не означает обязательно новый пользовательский чат: можно использовать отдельный разрешённый контекст исполнителя. Автоматическое создание чатов этим пакетом не разрешено.

## Статусы и прогресс

Используются статусы server/docs/agents/issue-tracker.md: ready-for-agent, ready-for-human, in-progress, done, failed, needs-info и остальные по его определениям. Не вводить параллельно root-wayfinding claimed/resolved для той же записи. Взятие → in-progress; done только с результатом, проверками и commit по tracker.

После тикета обновить его файл, эту таблицу и краткую строку в корневом PROGRESS.md; подробности остаются в handoff тикета. Не переписывать чужую историю прогресса.
`;
await fs.writeFile(path.join(root,'map.md'),text.replace(/([А-Яа-яЁё])([0-9])/g,'$1 $2').replace(/([0-9])([А-Яа-яЁё])/g,'$1 $2'));
console.log('Map refreshed from42ticket files.');
