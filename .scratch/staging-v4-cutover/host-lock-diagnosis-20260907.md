# Аварийная блокировка: результат ограниченной диагностики

Дата: 2026-09-07. Начало: 00:09 UTC. Короткое воспроизведение и причинные сравнения
завершены примерно за 15 минут. Это диагностика, не выполненный ремонт и не разрешение на деплой.

## Что подтверждено

В отдельном локальном опыте после SIGKILL внешнего процесса установки:

1. Исчезает доступный через него проверенный исполняемый файл Node.
2. Очистка не может получить подтверждение ROLLOVER/DISARM. Предоставление доступного Node
   само по себе не решает проблему: обрабатывавший запросы контроллер уже завершён.
3. Владелец host-lock завершается, но сохранённый каталог блокировки остаётся. Следующий
   процесс получает HOST_OPERATION_LOCKED / 75 даже после освобождения отдельного flock.

Обычное завершение в том же опыте успешно: подтверждение приходит, host-lock освобождается.
Значит, ремонт должен охватывать восстановление после смерти контроллера, а не только
путь к Node. Увеличение ожидания или удаление каталога не являются доказанным безопасным решением.

## Воспроизводимый сигнал

Используются реальные скопированные production-модули, public transaction/common-shell API,
настоящие процессы и файловые блокировки. Python захватывает fd8 и делает exec Node,
сохраняя живого владельца ядровой блокировки. Production-код и его проверки не подменяются.
Сценарий использует точный начальный участок deploy cleanup, но не весь установленный deploy.

| Вариант | Исходная проверка после 5 секунд | После завершения владельца | Наблюдение |
| --- | --- | --- | --- |
| Descriptor runtime, SIGKILL, early cleanup; повторён | 75 | 75 | Node недоступен, DISARM не подтверждён |
| Доступный developer runtime, SIGKILL, early cleanup | 76 | 75 | DISARM опубликован, подтверждение не пришло |
| Descriptor runtime, SIGKILL, recovery prefix; повторён | 75 | 75 | Node недоступен, ROLLOVER не подтверждён |
| Доступный developer runtime, SIGKILL, recovery prefix | 76 | 75 | ROLLOVER опубликован, подтверждение не пришло |
| Нормальное завершение; оба cleanup-варианта | 0 | 0 | Блокировка удалена штатно, ошибок нет |

76 — только диагностическое обозначение занятого отдельного release flock, не успешное
восстановление. Первая исследовательская developer-проверка ошибочно допускала этот код,
проверяя только «не 75». Диагностическое утверждение исправлено и сценарий повторён;
та первая проверка не считается GREEN. Исходное пятисекундное окно не увеличивалось.

Координатор независимо повторил замороженный `descriptor recovery kill`: RED за 6689 ms,
оба contender-наблюдения 75; точный PID/start-time владельца отсутствует, байты и inode
host-lock неизменны, shell exit125. Public inspectPosixSession сообщает отсутствие обеих
исходных групп (outer и leaf), при этом host-lock сохраняется.

Команда координатора (каждому повтору нужно отдельное имя контейнера; не перезаписывать evidence):

```powershell
docker --context desktop-linux run --name easyboost-ci141-hostlock-root-confirmation --network none --user 1000:1000 --init --mount 'type=bind,source=C:/Users/Ригер/Desktop/Repetotor/Приложение репетитор/server,target=/repo,readonly' --mount 'type=bind,source=C:/Users/4FE4~1/AppData/Local/Temp/easyboost-ci124-linux-runtime-08f4c66031ef4de6ab02c402b93fd3d6/node,target=/runtime/node,readonly' --env PATH=/runtime:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin --env BASH_ENV= --env ENV= --workdir /repo --entrypoint /usr/bin/timeout 44f22c911346 60 /runtime/node .scratch/staging-v4-cutover/debug/ci141-host-lock-diagnosis.mjs descriptor recovery kill
```

## Сохранённые свидетельства

- Диагностика: `debug/ci141-host-lock-diagnosis.mjs`, SHA256
  `52453f5b5694785dd152e2056acbe998557de858fee203c5155a36d6b9a2939a`.
- Корневой повтор: контейнер `easyboost-ci141-hostlock-root-confirmation`,
  fixture `/tmp/easyboost-ci141-host-lock-pwegy4` внутри остановленного контейнера.
- Замороженный descriptor/recovery RED: `easyboost-ci141-hostlock-recovery-b`
  (`f5d0e4edd13a`), 6480 ms.
- Developer/recovery RED: `easyboost-ci141-hostlock-recovery-developer`
  (`976aee56db12`), 6154 ms.
- Descriptor/recovery normal GREEN: `easyboost-ci141-hostlock-recovery-normal`
  (`e4d26ce92629`), 2046 ms.
- Остальные локальные исследовательские контейнеры с префиксом `easyboost-ci141-hostlock-`
  сохранены остановленными. Их приватные control records/authority не публиковались.

## Пределы вывода

- Это public transaction/common-shell reproduction, не полный установленный deploy/rollback.
  Требуемый исходным native-тестом переход rollback к коду 70 ещё не проверен после ремонта.
- В опыте нет приложения, PostgreSQL, изменений release-store или protected runtime authority.
  Ошибка сохранения recovery marker здесь не доказывает её наличие на настоящем сервере.
- Отсутствие процессов не доказывает согласованность journal и не разрешает удаление host-lock.
- Linux Node22.23.1 — доступный диагностический runtime, не pinned22.23.2 native acceptance.
- Ни один production-helper не изменён; полноценная интеграция старой задачи05 не начата.

## Отдельная ошибка тестовой подмены

Тест `current launcher keeps one private Node...` локально исправлен: восстановлен export,
маркер nested создаётся только при прямом запуске; прежние assertions сохранены и усилены.
Два RED и GREEN подтверждены загрузчиком Node22.23.2; lint/check, secret scan и независимые
Standards/Spec прошли. Полный локальный Linux-тест затем остановился на fd8 precondition125.

Отдельный скопированный fd8 preflight подтвердил причину в Docker Desktop: ядро вернуло
`FLOCK ADVISORY WRITE 0`, при совпадающих device/inode. Нулевой holder отвергается существующим
контрактом. Это не повод менять production verifier или объявлять Linux-тест пройденным.
Полное принятие исправления требует настоящего native CI. Нового commit/push не было.

## Предлагаемая следующая граница ремонта — пока не реализована

Нужен явный безопасный переход от прерванной операции к восстановлению новым процессом:

1. Durable связь host-lock с точным владельцем, операцией и журналом до защищаемых мутаций.
2. Проверка отсутствия старых исполнителей и принятие точной recovery authority новым процессом
   без подтверждения от уже погибшего контроллера и без окна для конкурирующего deploy.
3. Согласованное поведение deploy/rollback/restart, recovery и installer, включая существующее
   legacy evidence. Не угадывать владельца по возрасту каталога или одному PID.
4. Проверки SIGKILL, нормального завершения, конкурента/foreign-state и неизменённый native
   сценарий; затем обязательные полные gates перед публикацией и owner-only деплоем.

Текущий legacy marker содержит только PID и не даёт всей необходимой связи. Существующий
отложенный typed-lease модуль может быть кандидатом на повторное использование, но его
интеграция не считается автоматически проверенной. Это отдельный ремонт механизма;
разрешение на ограниченную диагностику не заменяет согласование его объёма.
