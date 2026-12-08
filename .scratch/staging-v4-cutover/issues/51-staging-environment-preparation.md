# 51 — Строгий staging environment согласован с обязательными voice-настройками

Status: in-progress
Label: ready-for-agent
Blocked by: exact full CI and accepted replacement helper authority before any owner environment migration
Spec: .scratch/staging-v4-cutover/spec.md

## Что сделать

Согласовать строгий staging environment contract ровно с двумя уже обязательными production voice-настройками, сохранив все остальные guards. После отдельного приёма helper authority подготовить owner-only миграцию `.env.staging`: добавить только отсутствующие безопасные значения из принятого публичного образца, сохранить существующие параметры и секреты побайтно, не включать функции и не перезапускать старое приложение. Root расширил эту же issue51 до узкого code alignment; issue50 явно передал общие файлы после freeze, и исправление теперь реализовано локально. Эта запись не является готовой owner-командой или выполненной миграцией.

## Подтверждённое расхождение

В переданном root read-only наблюдении 2026-09-08T14:17:04Z verifier ожидает 29 имён, Docker model содержит 22. Отсутствуют девять имён: `ADAPTIVE_LEARNING_ENABLED`, `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION`, `GROQ_MODEL`, `SPEAKING_PRONUNCIATION_ENABLED`, `SPEAKING_PRONUNCIATION_MAX_AUDIO_BYTES`, `SPEAKING_PRONUNCIATION_MAX_AUDIO_SECONDS`, `SPEAKING_PRONUNCIATION_TIMEOUT_MS`, `XAI_MODEL`.

Два имени вне allowlist — `XAI_VOICE_MODEL`, `XAI_VOICE_NAME` — **не мусор**. Они читаются и безусловно проверяются при production startup в принятом `config.js`; те же проверки присутствуют в legacy `8e8d4aa3d22362903fbbc7f97e8aae835b26627d`. Их удаление ради прохождения verifier сломает следующий startup даже при выключенной голосовой функции. Сначала требуется узкое согласование исходного allowlist/публичного образца с реальным контрактом, не снятие строгой проверки и не owner-only обход.

## Границы

- Входит: оценка девяти отсутствующих имён и двух voice-имён; источник безопасных defaults; требования к будущей закрытой owner-only миграции; ровно два разрешённых voice-имени, startup-consistent validation и fixture/sample inventory после последовательной передачи issue50.
- Всегда вне scope: чтение настоящего `.env`, server/SSH действия, вывод значений сервера, скрипт миграции, upload, запуск owner block, helpers/install/cutover/deploy, ротация ключей, активация Azure/Voice/Adaptive/VK и платные вызовы. `config.js`/production startup behavior не изменяются.
- Ни helper/source authority, ни accepted CI не считаются обновлёнными этой документацией.

## Файлы

- `.scratch/staging-v4-cutover/debug/issue51-env-plan.md` — source-backed оценка, изолированный config contrast и узкий следующий план.
- `.scratch/staging-v4-cutover/issues/51-staging-environment-preparation.md` — текущая запись; root владеет общей сводкой.
- `.scratch/staging-v4-cutover/debug/issue51-environment-contract.probe.mjs` — clearly marked local fixture RED/GREEN diagnostic; затем расширен и перенесён в постоянный regression test.
- `scripts/verify-staging-compose.js` — только exact31 names и грамматика двух обязательных voice-полей.
- `.env.staging.example` — два пустых owner-required поля и комментарии, не тестовые значения/default enablement.
- `test/staging-environment-contract.test.js` — 10 новых regression/privacy/config-parity tests, только fresh public fixture env с отключённым dotenv.
- `test/staging-deploy.test.js`, `test/staging-rollback.test.js`, `test/staging-release-lock.integration.test.js`, `test/staging-compose-contract.test.js` — только два дополнительных public fixture значения в четырёх builders; issue50 assertions сохранены.

## Definition of Done

- [x] Проверены AGENTS/domain rules; отсутствие CONTEXT не принято за blocker; релевантный ADR0003 прочитан.
- [x] Все девять defaults сопоставлены с принятым образцом и `config.js`; старые model defaults отдельно сверены с legacy source.
- [x] Реальная необходимость обеих voice-настроек подтверждена изолированным production config import, без настоящего `.env`/сети/сервера.
- [x] Зафиксировано: новая Azure subscription/key не нужны при сохранении выключенной функции; существующие ключи и voice-настройки не заменять.
- [x] Root утвердил точный patch plan; issue50 дал явную последовательную передачу source после сохранения pre51 patch authority.
- [x] Узкий exact31 repair реализован; executed RED → GREEN на actual verifier и production config-only seam.
- [x] Новые10 regression tests, original debug10 и существующие focused inventory/capability/source-backed проверки прошли; Windows symlink privilege skip явно сохранён как ограничение.
- [x] Root combined review0 и обязательные локальные lint/check/full npmtest прошли:3384total/3221pass/163skip,0fail/0cancel, frozen source unchanged. Linux focused19pass/1no-Docker skip; source symlink проверен успешно.
- [ ] Отдельный source contract fix принят с необходимыми тестами и helper/CI authority; issue50 отдельно завершён.
- [ ] После повторного read-only preflight подготовлен и проверен точный owner-only план миграции, безопасно сохраняющий старую конфигурацию.
- [ ] Владелец выполнил миграцию; подтверждены unchanged app/DB/volume/readiness и полная проверка согласованного model без вывода значений.

## Проверки и ограничения

Code frozen, independent review and full gates owned by root. Публичные fixture строки не являются рекомендацией серверных значений. `npm test`/lint/check этим агентом не запускались и не заявляются; отдельного коммита нет. Подробности всех scoped runs и frozen SHA находятся в debug-плане. Будущая env миграция остаётся owner-only и не выполнялась.

Root выполнил полный combined gate issue50-51-r2, terminal exit0, verified15:48UTC.
Receipt: `../artifacts/issue50-51-local-gate-success.json`; focused/review:
`../artifacts/issue50-51-focused-review.json`. Это не fullCI/helper/deploy acceptance.
