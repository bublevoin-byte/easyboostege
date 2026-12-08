import { createGrammarMissionRegistry } from './grammar-mission-content.js';
import { createGrammarMissionSnapshot, grammarMissionCompletionEnvelope,
  restoreGrammarMissionSnapshot, transition } from './grammar-mission-runner.js';
import { grade } from './grammar-mission-grading.js';
import { OWNER_TEST_GRAMMAR_CATALOG_VERSION } from './grammar-mission-review-policy.js';
import { loadAdaptiveSessionRuntime } from './adaptive-session-loader.js';
import { runtimeFetch } from './android-runtime.js';

const OBJECTIVE = 'g3.finished_past_vs_present';
const OWNER_TEST_NOTICE = '<p class="grammar-copy" role="note"><strong>Тестовое содержание.</strong> Языковая редакторская проверка ещё не завершена.</p>';
// Matches the digest of the server's frozen source for this owner-test version.
const OWNER_TEST_SOURCE_SHA256 = '7fac090edc1e64da177cdfb923357a21337ece41555f643d996101c2484dd7b5';
// The issue repository checks for a replay of this request ID before these rejections.
const ISSUE_CONFLICT_REJECTIONS = new Set(['ACTIVE_MISSION_EXISTS', 'CATALOG_UNAVAILABLE', 'STALE_EVIDENCE',
  'INITIAL_QUOTA', 'ALREADY_INDEPENDENT', 'NOT_DUE', 'CONTENT_EXHAUSTED', 'quota_unavailable']);
const escape = (value) => String(value ?? '').replace(/[&<>"']/gu, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const outbox = () => window.EasyBoostGrammarMissionOutbox;
let session = null;
let visit = 0;
let chain = Promise.resolve();
let listing = 0;
const restricted = () => document.body.dataset.learningAccess === 'grammar-only';
let beginning = null;

function owner() {
  const binding = restricted() ? window.EasyBoostGrammarContinuation?.current?.()
    : window.EasyBoostSync?.currentOwnerBinding?.();
  return binding && { name: binding.username, generation: binding.generation,
    ...(restricted() ? { missionId: binding.missionId } : {}) };
}
function sameOwner(left) {
  const right = owner();
  return left && right && left.name === right.name && left.generation === right.generation
    && left.missionId === right.missionId;
}
function visible() { return document.getElementById('scr3')?.classList.contains('on'); }
function live(state) { return session === state && state.visit === visit && sameOwner(state.owner) && visible(); }
function area() { return document.getElementById('g_area'); }
function dock() { return document.getElementById('g_action_dock'); }
function status(message) {
  const slot = document.getElementById('gm_status');
  if (slot) slot.textContent = message;
}
async function originalPlanBinding(bound) {
  const runtime = await loadAdaptiveSessionRuntime();
  const state = runtime.adaptiveRuntimeSnapshot();
  const active = state?.active;
  if (!sameOwner(bound) || state.owner !== bound.name || state.ownerGeneration !== bound.generation
    || active?.launchKind !== 'grammar_mission' || active.module !== 'grammar'
    || active.activityId !== 'grammar_forms_topic_3' || active.pending) return null;
  return { sessionId: active.sessionId, blockId: active.blockId,
    expectedRevision: active.expectedRevision, executionClaim: active.executionClaim };
}
async function confirmOriginalPlanBinding(bound, missionId) {
  const inspection = await outbox().inspect();
  if (!inspection.ok || inspection.active?.draft.missionId !== missionId) throw Error('CONFLICT');
  const pending = inspection.active.planBinding;
  if (!pending || pending.status === 'bound' || pending.status === 'standalone') return;
  if (pending.status !== 'pending' || !pending.request) throw Error('CONFLICT');
  let response;
  try {
    response = await request(`/api/v1/grammar/missions/${encodeURIComponent(missionId)}/plan-binding`,
      'POST', pending.request, bound, 15_000);
  } catch (error) {
    if ([400, 403, 404, 409].includes(error.status)
      && ['PLAN_BIND_CONFLICT', 'ALREADY_COMPLETED', 'MISSION_NOT_FOUND',
        'ADAPTIVE_EXECUTION_CLAIM_EXPIRED', 'ADAPTIVE_EXECUTION_CLAIM_INVALID'].includes(error.message)) {
      throw Error('PLAN_BIND_CONFLICT');
    }
    throw Error('PLAN_BIND_PENDING');
  }
  if (!sameOwner(bound) || response?.binding?.sessionId !== pending.request.sessionId
    || response.binding.blockId !== pending.request.blockId
    || response.binding.expectedRevision !== pending.request.expectedRevision) throw Error('PLAN_BIND_PENDING');
  const confirmed = await outbox().confirmPlanBinding(missionId, inspection.revision);
  if (!confirmed.ok) throw Error(confirmed.code);
}
function saveLabel(state) {
  return state.draftError ? 'ответ пока не сохранён'
    : state.editRevision > state.savedRevision ? 'сохраняем ответ…' : 'сохранено на этом устройстве';
}
function updateSaveLine(state) {
  const summary = document.getElementById('g_sumline');
  if (summary && live(state)) summary.textContent = `${state.title || 'Тренировка'} · ${saveLabel(state)}`;
}
function draftFailure(state) {
  state.draftError = true;
  if (live(state)) render(state);
}
async function request(path, method, body, bound, timeoutMs = 0) {
  const controller = new AbortController();
  const timeout = timeoutMs ? setTimeout(() => controller.abort(), timeoutMs) : null;
  let response;
  try {
    response = await runtimeFetch(path, { method, credentials: 'same-origin', cache: 'no-store',
      headers: { 'X-EasyBoost-Expected-Owner': bound.name,
        ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      ...(timeoutMs ? { signal: controller.signal } : {}) });
    if (response.headers.get('x-easyboost-response-owner') !== bound.name) throw Error('OWNER_MISMATCH');
    const data = await response.json();
    if (!response.ok) throw Object.assign(Error(data.error?.code || `HTTP_${response.status}`),
      { status: response.status });
    return data;
  } finally { if (timeout !== null) clearTimeout(timeout); }
}
function itemFor(state) {
  const row = state.snapshot.manifest.roleAssignments.find((entry) =>
    `${state.snapshot.missionId}:${entry.role}:${entry.order}` === state.snapshot.currentQuestionInstanceId);
  return row && { row, item: state.catalog.resolveItem(row.itemRef) };
}
function total(state, role) { return state.snapshot.manifest.roleAssignments.filter((row) => row.role === role).length; }
const checkpointRoles = new Set(['initial', 'delayed', 'maintenance']);
function checkpointRows(state) { return state.snapshot.manifest.roleAssignments.filter((row) => checkpointRoles.has(row.role)).sort((a, b) => a.order - b.order); }
function pinnedCatalog(response, manifest) {
  if (!response || !manifest || response.version !== manifest.catalogVersion || !Array.isArray(response.items)) return null;
  const refs = manifest.roleAssignments.map((row) => row.itemRef);
  const items = refs.map((ref) => response.items?.find((item) => item.itemId === ref.itemId
    && item.itemRevision === ref.itemRevision && ref.catalogVersion === response.version));
  if (items.some((item) => !item)) return null;
  return { version: response.version, objectives: [], forms: [],
    items: [...new Map(items.map((item) => [`${item.itemId}@${item.itemRevision}`, item])).values()] };
}
async function frozenOwnerTestCatalog() {
  const { pilotGrammarMissionPack } = await import('./grammar-mission-packs/index.js');
  const source = pilotGrammarMissionPack();
  const bytes = new TextEncoder().encode(JSON.stringify(source));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  if (Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('') !== OWNER_TEST_SOURCE_SHA256)
    return null;
  return { version: OWNER_TEST_GRAMMAR_CATALOG_VERSION, objectives: source.objectives,
    items: source.items.map((item) => ({ ...item, review: { machine: 'passed', independentLanguage: 'pending',
      status: 'owner_test', reviewedRevision: item.itemRevision } })) };
}
async function loadPinnedCatalog(manifest, bound, reservedCatalog) {
  const pin = (catalog) => Array.isArray(catalog?.objectives) && catalog.objectives.some(({ objectiveId, objectiveRevision }) =>
    objectiveId === manifest.objectiveRef.objectiveId
    && objectiveRevision === manifest.objectiveRef.objectiveRevision) ? pinnedCatalog(catalog, manifest) : null;
  const reserved = pin(reservedCatalog);
  if (reserved) return reserved;
  if (manifest.catalogVersion === OWNER_TEST_GRAMMAR_CATALOG_VERSION) {
    const frozen = pin(await frozenOwnerTestCatalog().catch(() => null));
    if (frozen) return frozen;
  }
  const current = pin(await request('/api/v1/grammar/catalog', 'GET', null, bound, 15_000));
  if (!current) throw Error('UNSUPPORTED_VERSION');
  return current;
}
function reviewRows(state) {
  const answers = state.snapshot.answers.filter((answer) => checkpointRoles.has(answer.role));
  if (!answers.length) return '<p class="grammar-copy">В проверке пока нет отправленных ответов.</p>';
  return `<ol class="gm-review-list">${answers.map((answer, index) => {
    const item = state.catalog.resolveItem(answer.itemRef);
    if (!item) return '';
    const value = answer.action === 'dont_know' ? null : item.responseKind === 'choice'
      ? { selectedOptionId: answer.selectedOptionId } : answer.rawAnswer;
    const result = value === null ? null : grade(answer.itemRef, value, { catalog: state.catalog });
    const raw = value === null ? 'Не знаю' : item.responseKind === 'choice'
      ? item.options.find((option) => option.optionId === value.selectedOptionId)?.textEn || value.selectedOptionId
      : typeof value === 'object' ? Object.values(value).join(' · ') : value;
    const label = result?.status === 'graded' && result.correct ? 'Верно' : 'Разберём ответ';
    return `<li class="gm-review-row"><h3>${index + 1}. ${label}</h3><p>${escape(item.promptRu)}</p><p lang="en">${escape(item.contextEn)}</p><p>Твой ответ: ${value === null ? 'Не знаю' : `<span lang="en">${escape(raw)}</span>`}</p><p>Как можно исправить: <span lang="en">${escape(item.feedbackRu.workedSentence)}</span></p><p>${escape(item.feedbackRu.contextClue)} ${escape(item.feedbackRu.principle)} ${escape(item.feedbackRu.change)}</p></li>`;
  }).join('')}</ol>`;
}
function resultCopy(state) {
  const receipt = state.receipt;
  if (!receipt) {
    if (state.queuePending) return ['Часть занятия пока не сохранена', state.queueMessage || 'Повтори запись результата на этом устройстве.'];
    if (state.syncCode === 'access') return ['Нужен доступ', 'Результат остаётся на этом устройстве. Войди в свой аккаунт и проверь доступ, затем повтори синхронизацию.'];
    if (state.syncCode === 'owner') return ['Сменился аккаунт', 'Синхронизация этой попытки остановлена. Вернись в исходный аккаунт, чтобы отправить его работу.'];
    if (state.syncCode === 'unknown') return ['Проверяем сохранение результата', 'Ответы сохранены на устройстве. Проверим квитанцию той же попытки после подключения.'];
    if (state.syncCode === 'blocked') return ['Нужна помощь с сохранением', 'Результат остался на устройстве. Обнови приложение или проверь доступ, затем повтори синхронизацию.'];
    return ['Ждём подтверждения', 'Результат сохранён на устройстве. Подтверждение и награды появятся после синхронизации.'];
  }
  if (receipt.resultKind === 'expired_practice') return ['Срок проверки истёк', 'Ответы сохранены как практика. Для самостоятельного подтверждения понадобится новая проверка.'];
  if (receipt.resultKind === 'partial') return state.snapshot.terminalReason === 'partial'
    ? ['Часть занятия сохранена', 'Отправленная работа сохранена. Продолжить тренировку можно в удобное время.']
    : ['Работа сохранена как практика', 'Нового самостоятельного подтверждения нет. Продолжи тренировку или проверь себя на новой форме позже.'];
  if (receipt.resultKind === 'guided') return ['Потренировались с помощью', 'Работа сохранена. Самостоятельную проверку можно пройти на новых примерах позже.'];
  if (receipt.resultKind === 'independent_fail') return ['Различие времён ещё нужно потренировать', 'Работа сохранена. Освежи правило, затем попробуй новую проверку, когда она будет доступна.'];
  const recall = state.snapshot.manifest.checkpointKind !== 'initial';
  return recall ? ['Проверили память на новых примерах', 'Сервер подтвердил самостоятельный результат после перерыва.']
    : ['Применил самостоятельно', 'Сервер подтвердил работу на новых примерах.'];
}
function helpText(item, kind) {
  if (kind === 'context_hint') return item.feedbackRu.contextClue;
  if (kind === 'rule') return item.feedbackRu.principle;
  return item.feedbackRu.change;
}
function helpMarkup(item, kind) {
  return kind === 'answer_reveal'
    ? `${escape(helpText(item, kind))} <span lang="en">${escape(item.feedbackRu.workedSentence)}</span>`
    : escape(helpText(item, kind));
}
function responseHtml(item, row, draft) {
  if (item.responseKind === 'choice') {
    const order = row.optionIdsInOrder || item.options.map((option) => option.optionId);
    return `<fieldset class="gm-options"><legend>Выбери один вариант</legend>${order.map((id) => {
      const option = item.options.find((candidate) => candidate.optionId === id);
      return `<label class="gm-choice"><input type="radio" name="gm-choice" value="${escape(id)}" ${draft?.selectedOptionId === id ? 'checked' : ''}><span lang="en">${escape(option?.textEn)}</span></label>`;
    }).join('')}</fieldset>`;
  }
  if (item.responseKind === 'slots') return `<div class="gm-slots">${item.slots.map((slot) =>
    `<label class="gm-slot"><span>${escape(slot.labelRu)}</span><input type="text" lang="en" autocomplete="off" data-slot="${escape(slot.id)}" value="${escape(draft?.[slot.id] || '')}"></label>`).join('')}</div>`;
  return `<label class="gm-sentence"><span>Всё предложение</span><textarea lang="en" rows="3">${escape(draft || '')}</textarea></label>`;
}
function answerValue(state) {
  const current = itemFor(state);
  if (!current?.item) return null;
  const root = area();
  if (current.item.responseKind === 'choice') return { selectedOptionId: root.querySelector('input[name="gm-choice"]:checked')?.value || '' };
  if (current.item.responseKind === 'slots') return Object.fromEntries([...root.querySelectorAll('[data-slot]')]
    .map((input) => [input.dataset.slot, input.value]));
  return root.querySelector('.gm-sentence textarea')?.value || '';
}
function nonempty(state, value) {
  const { item } = itemFor(state) || {};
  if (item?.responseKind === 'choice') return Boolean(value.selectedOptionId);
  if (item?.responseKind === 'slots') return item.slots.every((slot) => value[slot.id]?.trim());
  return Boolean(value.trim());
}
function answerError(state, value) {
  const { item } = itemFor(state) || {};
  if (item?.responseKind === 'slots' && item.slots.some((slot) =>
    (value[slot.id] || '').length > Math.min(slot.maxLength || 100, 100)))
    return 'Слишком длинный ответ для пропуска. Сократи его до ограничения поля.';
  if (item?.responseKind === 'sentence' && value.length > 500)
    return 'Предложение длиннее 500 символов. Сократи его перед проверкой.';
  return null;
}
function primary(label, action, disabled = false) {
  const target = dock(); if (!target) return;
  target.hidden = false;
  target.innerHTML = `<button type="button" id="g_primary_action" class="aisy-button grammar-primary" data-gm-action="${action}" ${disabled ? 'disabled' : ''}>${escape(label)}</button>`;
}
function render(state) {
  if (!live(state)) return;
  const snapshot = state.snapshot;
  const phase = snapshot.phase;
  const current = itemFor(state);
  const part = current?.item;
  const visibleDraft = state.visibleDraftQuestion === snapshot.currentQuestionInstanceId
    ? state.visibleDraft : snapshot.currentDraft;
  const role = current?.row.role;
  const count = role === 'worked' ? snapshot.workedIndex + 1 : role === 'guided' ? snapshot.guidedIndex + 1
    : role === 'repair' ? snapshot.repairUsed : snapshot.checkpointIndex + 1;
  const title = phase === 'intro' ? 'Разберём правило на примерах'
    : phase === 'worked' ? 'Готовый пример' : phase === 'repair_question' ? 'Ещё один пример'
      : phase.startsWith('checkpoint') ? snapshot.checkpointAssisted ? 'Тренировка с помощью' : 'Самостоятельная проверка' : 'Тренировка';
  const heading = document.getElementById('g_header_title');
  if (heading) heading.textContent = 'Past Simple и Present Perfect';
  const eyebrow = document.querySelector('#scr3 .grammar-route__eyebrow');
  if (eyebrow) eyebrow.textContent = 'Миссия · грамматика';
  const summary = document.getElementById('g_sumline');
  state.title = phase === 'result' ? state.receipt ? 'Результат подтверждён' : 'Результат ожидает синхронизации' : title;
  if (summary) summary.textContent = phase === 'result' ? state.title : `${title} · ${saveLabel(state)}`;
  const progressLabel = document.getElementById('g_today');
  if (progressLabel) progressLabel.textContent = phase === 'worked' ? `${count} из 2 примеров`
    : role === 'guided' ? `${count} из ${total(state, 'guided')} заданий`
      : role === 'repair' ? `Дополнительный пример ${snapshot.repairUsed} из 2`
        : phase === 'result' ? 'Результат' : 'Учебная миссия';
  const track = document.querySelector('#scr3 .grammar-route__progress');
  if (track) { track.hidden = true; track.setAttribute('aria-hidden', 'true'); }
  const notice = state.catalog.version === OWNER_TEST_GRAMMAR_CATALOG_VERSION
    ? OWNER_TEST_NOTICE : '';
  const shell = `<div class="grammar-view gm-view">${notice}<p id="gm_status" class="grammar-live" role="status" aria-live="polite">${state.draftError ? 'Не удалось сохранить ответ. Повтори попытку.' : ''}</p>`;
  let html = '';
  if (phase === 'intro') {
    html = `<section class="grammar-paper"><h2 class="grammar-title" tabindex="-1">${title}</h2><p class="grammar-copy">Когда действие относится к завершённому прошлому, а когда его результат важен сейчас?</p><p class="grammar-copy">Сначала увидишь готовые примеры, затем попробуешь сам.</p></section>`;
    primary('Разобрать пример', 'next');
  } else if (part && ['worked', 'guided_question', 'repair_question', 'checkpoint_question'].includes(phase)) {
    const question = phase !== 'worked';
    const checkPhase = phase === 'checkpoint_question';
    html = `<section class="grammar-paper gm-task"><p class="gm-progress">${role === 'repair' ? 'Разбор ошибки' : `${count} из ${role === 'worked' ? Math.min(2, total(state, role)) : total(state, role)}`}</p><h2 class="grammar-title" tabindex="-1">${escape(part.instructionRu)}</h2><p class="grammar-copy">${escape(part.promptRu)}</p><p class="gm-context" lang="en">${escape(part.contextEn)}</p>${question ? responseHtml(part, current.row, visibleDraft) : `<div class="gm-worked"><strong>Готовое решение</strong><p lang="en">${escape(part.feedbackRu.workedSentence)}</p><p>${escape(part.feedbackRu.contextClue)} ${escape(part.feedbackRu.principle)}</p></div>`}${question ? `<div class="gm-assistance"><button type="button" class="aisy-choice gm-help-toggle" data-gm-action="toggle-help" aria-expanded="${state.helpOpen}">Подсказка Аси</button>${state.helpOpen ? `<div class="gm-help-content"><p>Можно открыть подсказку по шагам.</p>${['context_hint', 'rule', 'answer_reveal'].map((kind, index) => `<button type="button" class="gm-help-step" data-gm-help="${kind}">${['1. На что обратить внимание', '2. Объяснить правило', '3. Показать разбор'][index]}</button>${snapshot.supportEvents.some((event) => event.questionInstanceId === snapshot.currentQuestionInstanceId && event.kind === kind) ? `<p>${helpMarkup(part, kind)}</p>` : ''}`).join('')}</div>` : ''}</div><button type="button" class="gm-secondary" data-gm-action="dont_know">Не знаю</button>${state.draftError ? '<button type="button" class="gm-secondary" data-gm-action="retry_draft">Повторить сохранение ответа</button>' : ''}` : ''}</section>`;
    primary(question ? 'Проверить' : 'Дальше', question ? 'check' : 'next', question && !nonempty(state, snapshot.currentDraft || (part.responseKind === 'choice' ? { selectedOptionId: '' } : part.responseKind === 'slots' ? {} : '')));
    if (!question) document.getElementById('g_primary_action')?.removeAttribute('disabled');
    if (checkPhase) html += `<p class="gm-checkpoint-note">Разбор появится после всего блока. Подсказка переведёт его в тренировку.</p>`;
  } else if (phase === 'guided_feedback') {
    const answer = snapshot.answers.at(-1);
    const correct = snapshot.feedback?.grade?.correct;
    const raw = answer?.rawAnswer;
    const selected = part.responseKind === 'choice' ? part.options.find((option) => option.optionId === raw)?.textEn : null;
    const explained = snapshot.feedback?.grade?.feedback;
    html = `<section class="grammar-paper gm-feedback" data-verdict="${correct ? 'correct' : 'incorrect'}"><h2 class="grammar-title" tabindex="-1">${correct ? 'Верно' : 'Разберём ответ'}</h2><p>Твой ответ: ${raw == null ? 'Не знаю' : `<span lang="en">${escape(selected || (typeof raw === 'object' ? Object.values(raw).join(' · ') : raw))}</span>`}</p><p>Как можно исправить: <span lang="en">${escape(explained?.workedSentenceEn || part.feedbackRu.workedSentence)}</span></p><p>${escape(explained?.contextClueRu || part.feedbackRu.contextClue)}</p><p>${escape(explained?.principleRu || part.feedbackRu.principle)} ${escape(explained?.changeRu || part.feedbackRu.change)}</p>${snapshot.feedback?.needsRepair ? '<p>Дальше попробуешь другой пример.</p>' : ''}</section>`;
    primary(snapshot.feedback?.needsRepair ? 'Попробовать другой пример' : 'Продолжить', 'next');
  } else if (phase === 'guided_complete') {
    html = '<section class="grammar-paper"><h2 class="grammar-title" tabindex="-1">Тренировка завершена</h2><p>Можешь перейти к проверке или закончить сейчас.</p></section>';
    primary('Продолжить', 'next');
  } else if (phase === 'checkpoint_intro') {
    html = `<section class="grammar-paper"><h2 class="grammar-title" tabindex="-1">Проверим себя</h2><p>${checkpointRows(state).length} новых задания. Разбор покажем после всех ответов. Помощь можно открыть — тогда это будет тренировка на всём блоке. После помощи самостоятельную проверку пройдём на других примерах.</p>${snapshot.manifest.mode === 'guided' ? '<button type="button" class="gm-secondary" data-gm-action="decline_checkpoint">Закончить без проверки</button>' : ''}<button type="button" class="gm-secondary" data-gm-action="partial">Завершить частично</button></section>`;
    primary('Начать проверку', 'next');
  } else if (phase === 'checkpoint_recorded') {
    html = `<section class="grammar-paper"><h2 class="grammar-title" tabindex="-1">Ответ записан</h2><p>${snapshot.checkpointIndex + 1} из ${checkpointRows(state).length} ответов записано на этом устройстве. Разбор покажем после блока.</p><button type="button" class="gm-secondary" data-gm-action="partial">Завершить частично</button></section>`;
    primary(snapshot.checkpointIndex + 1 === checkpointRows(state).length ? 'Проверить весь блок' : 'Следующее задание', 'next');
  } else if (phase === 'checkpoint_complete' || phase === 'checkpoint_review') {
    html = `<section class="grammar-paper"><h2 class="grammar-title" tabindex="-1">${phase === 'checkpoint_complete' ? 'Ответы записаны' : 'Разбор проверки'}</h2><p>${phase === 'checkpoint_complete' ? 'Теперь можно открыть разбор всех ответов.' : 'Ответы разобраны. Результат подтвердит сервер после синхронизации.'}</p>${phase === 'checkpoint_review' ? reviewRows(state) : ''}<button type="button" class="gm-secondary" data-gm-action="partial">Завершить частично</button></section>`;
    primary(phase === 'checkpoint_complete' ? 'Показать разбор' : 'Завершить', phase === 'checkpoint_complete' ? 'review' : 'next');
  } else if (phase === 'result') {
    const [resultTitle, detail] = resultCopy(state);
    const receipt = state.receipt;
    const planLine = state.planStatus === 'applied' ? 'План: обновлён по этому результату.'
      : state.planStatus === 'conflict' ? 'План: этот блок не удалось согласовать. Работа и результат сохранены.'
        : state.planStatus === 'not_applicable' ? 'План: эта миссия выполнена отдельно.'
          : 'План: ожидает подтверждения синхронизации.';
    const facts = receipt ? `<div class="gm-result-facts"><p>Работа: подтверждена сервером</p><p>Участие: ${receipt.participationFactId ? 'подтверждено' : 'факт участия не присуждён'}</p><p>Самостоятельное применение: ${receipt.resultKind === 'independent_pass' && state.snapshot.manifest.checkpointKind === 'initial' ? 'подтверждено' : 'нового подтверждения нет'}</p><p>Память после перерыва: ${receipt.resultKind === 'independent_pass' && state.snapshot.manifest.checkpointKind !== 'initial' ? 'подтверждена' : 'нового подтверждения нет'}</p>${receipt.rewardFacts.length ? `<p>Награда: ${receipt.rewardFacts.reduce((sum, fact) => sum + fact.points, 0)} баллов</p>` : ''}${receipt.eligibleAt ? `<p>Следующая проверка: ${escape(new Date(receipt.eligibleAt).toLocaleDateString('ru-RU'))}</p>` : ''}<p>${planLine}</p></div>` : '';
    html = `<section class="grammar-paper gm-result"><h2 class="grammar-title" tabindex="-1">${escape(resultTitle)}</h2><p>${escape(detail)}</p>${facts}${receipt ? '<p class="gm-receipt">Квитанция сервера получена.</p>' : ''}${reviewRows(state)}</section>`;
    primary(state.queuePending ? 'Повторить сохранение' : state.receipt ? 'К темам' : 'Проверить синхронизацию', state.queuePending ? 'retry_queue' : state.receipt ? 'exit' : 'retry_sync');
  } else {
    html = '<section class="grammar-paper"><h2 class="grammar-title" tabindex="-1">Продолжить работу</h2></section>';
    primary('Продолжить', 'resume');
  }
  if (['intro', 'worked', 'guided_question', 'repair_question', 'guided_feedback',
    'guided_complete', 'checkpoint_question'].includes(phase))
    html += '<button type="button" class="gm-secondary gm-partial" data-gm-action="partial">Завершить частично</button>';
  area().innerHTML = shell + html + '</div>';
  const action = document.getElementById('g_primary_action');
  if (action && action.dataset.gmAction === 'check') action.disabled = !nonempty(state, snapshot.currentDraft || answerValue(state));
  area().querySelector('h2[tabindex="-1"]')?.focus({ preventScroll: true });
}
function unlockAction(state) {
  const button = document.getElementById('g_primary_action');
  if (!button) return;
  button.disabled = button.dataset.gmAction === 'check'
    ? !nonempty(state, answerValue(state)) || Boolean(answerError(state, answerValue(state))) : false;
}
async function commit(state, result) {
  if (result.code) { status(result.code === 'INVALID_RESPONSE' ? 'Проверь формат ответа.' : 'Не удалось выполнить действие. Повтори попытку.'); unlockAction(state); return; }
  if (result.snapshot === state.snapshot && !result.effects.length) return;
  const save = result.effects.find((effect) => effect.type === 'saveDraft');
  if (result.snapshot.phase === 'result' && !result.snapshot.completionId) {
    result.snapshot.completionId = crypto.randomUUID();
    if (save) save.draft.completionId = result.snapshot.completionId;
  }
  if (save) {
    const inspection = await outbox().inspect();
    if (!inspection.ok || inspection.active?.draft.missionId !== state.snapshot.missionId) { status('Черновик недоступен. Вернись к темам и проверь доступ.'); unlockAction(state); return; }
    const written = await outbox().saveDraft(save.draft, inspection.revision);
    if (!written.ok) { status('Не удалось сохранить работу. Повтори попытку или выйди.'); unlockAction(state); return; }
  }
  state.snapshot = result.snapshot;
  if (state.snapshot.phase === 'result') {
    state.queuePending = true;
    await queueResult(state);
  }
  render(state);
}
async function syncResult(state) {
  if (!live(state) || state.queuePending || state.receipt) return;
  const missionId = state.snapshot.missionId;
  const completionId = state.snapshot.completionId;
  const outcome = await outbox().flushUntilIdle();
  if (!live(state)) return;
  if (outcome?.status === 'confirmed' && outcome.receipt?.missionId === missionId
    && outcome.receipt.completionId === completionId) state.receipt = outcome.receipt;
  const inspection = await outbox().inspect();
  if (!live(state) || !inspection.ok) return;
  const pending = inspection.pending.find((entry) => entry.envelope.missionId === missionId
    && entry.envelope.completionId === completionId);
  const blocked = inspection.quarantine.find((entry) => entry.envelope.missionId === missionId
    && entry.envelope.completionId === completionId);
  if (!state.receipt && !blocked && navigator.onLine) {
    const envelope = grammarMissionCompletionEnvelope(state.snapshot, completionId);
    const found = await outbox().lookupReceipt(envelope, state.snapshot);
    if (live(state) && found.ok) state.receipt = found.receipt;
  }
  if (state.receipt && navigator.onLine) {
    try {
      const payload = await request(`/api/v1/grammar/missions/${encodeURIComponent(missionId)}/plan-status`,
        'GET', null, state.owner, 15_000);
      if (live(state) && payload.plan?.receiptId === state.receipt.receiptId
        && ['not_applicable', 'pending', 'applied', 'conflict'].includes(payload.plan.status)) {
        state.planStatus = payload.plan.status;
      }
    } catch (_) { /* A receipt remains confirmed while its plan projection is unavailable. */ }
  }
  if (live(state)) { state.syncCode = outcome?.code === 'ACCESS_REQUIRED' ? 'access'
    : outcome?.code === 'OWNER_MISMATCH' ? 'owner'
      : blocked ? 'blocked' : pending?.state === 'unknown' ? 'unknown' : 'queued'; render(state); }
}
async function queueResult(state) {
  const envelope = grammarMissionCompletionEnvelope(state.snapshot, state.snapshot.completionId);
  const inspection = await outbox().inspect();
  if (!envelope || !inspection.ok || inspection.active?.draft.missionId !== state.snapshot.missionId) {
    state.queueMessage = 'Не удалось подготовить сохранение результата. Повтори попытку.';
    render(state); return;
  }
  const queued = await outbox().queueCompletion(envelope, inspection.revision);
  if (!queued.ok) {
    state.queueMessage = queued.code === 'LOCAL_QUEUE_FULL'
      ? 'На устройстве накопились результаты. Подключись, чтобы сохранить их и освободить место; текущая работа осталась здесь.'
      : 'Не удалось поставить результат в очередь. Повтори попытку.';
    render(state); return;
  }
  state.queuePending = false;
  state.queueMessage = '';
  void syncResult(state);
  render(state);
}
function enqueue(task) {
  chain = chain.then(task).catch((error) => { status(error.message === 'OWNER_MISMATCH' ? 'Доступ изменился. Открой грамматику заново.' : 'Не удалось сохранить работу. Повтори попытку.'); });
  return chain;
}
async function saveVisibleDraft(state, editRevision) {
  if (editRevision !== state.editRevision) return;
  if (!sameOwner(state.owner) || state.visibleDraftQuestion !== state.snapshot.currentQuestionInstanceId) return;
  const value = state.visibleDraft;
  const result = transition(state.snapshot, { type: 'draft', value });
  if (result.code) return;
  const inspection = await outbox().inspect();
  if (!sameOwner(state.owner)) return;
  if (!inspection.ok) { if (editRevision === state.editRevision) draftFailure(state); return; }
  const written = await outbox().saveDraft(result.snapshot, inspection.revision);
  if (written.ok) { state.snapshot = result.snapshot;
    if (editRevision === state.editRevision) { state.draftError = false; state.savedRevision = editRevision;
      status(''); updateSaveLine(state); area()?.querySelector('[data-gm-action="retry_draft"]')?.remove(); } }
  else if (editRevision === state.editRevision) draftFailure(state);
}
function action(state, type, value) {
  return enqueue(async () => {
    if (!live(state)) return;
    try {
      const result = transition(state.snapshot, { type, actionId: crypto.randomUUID(),
        answerId: ['check', 'dont_know', 'skip'].includes(type) ? crypto.randomUUID() : undefined,
        ...(value === undefined ? {} : { value }) }, state.catalog);
      await commit(state, result);
    } finally { state.busy = false; }
  });
}
async function help(state, kind) {
  const inspection = await outbox().inspect();
  if (!live(state)) return;
  if (!inspection.ok) { status('Не удалось сохранить переход к тренировке. Повтори попытку.'); return; }
  const event = { eventId: crypto.randomUUID(), questionInstanceId: state.snapshot.currentQuestionInstanceId, kind };
  const requested = transition(state.snapshot, { type: 'help', event, expectedRevision: inspection.revision });
  if (requested.code) return;
  const fenced = await outbox().fenceAssistance(state.snapshot.missionId, event, inspection.revision);
  if (!fenced.ok || !live(state)) { status('Не удалось сохранить переход к тренировке. Повтори попытку.'); return; }
  const confirmed = transition(state.snapshot, { type: 'help_confirmed', event, fence: fenced });
  if (!confirmed.code) { state.snapshot = confirmed.snapshot; state.helpOpen = true; render(state); }
}
function attach(state) {
  const target = area();
  const actionDock = dock();
  target.addEventListener('input', onInput);
  target.addEventListener('change', onInput);
  target.addEventListener('click', onClick);
  actionDock?.addEventListener('click', onClick);
  target.addEventListener('keydown', onKeydown);
  function onInput(event) {
    if (!live(state) || !event.target.matches('input,textarea')) return;
    const value = answerValue(state);
    state.visibleDraft = value;
    state.visibleDraftQuestion = state.snapshot.currentQuestionInstanceId;
    const editRevision = ++state.editRevision;
    state.draftError = false;
    updateSaveLine(state);
    const actionButton = document.getElementById('g_primary_action');
    if (actionButton?.dataset.gmAction === 'check') actionButton.disabled = !nonempty(state, value) || Boolean(answerError(state, value));
    status(answerError(state, value) || '');
    void enqueue(() => saveVisibleDraft(state, editRevision));
  }
  function onClick(event) {
    if (!live(state)) return;
    const button = event.target.closest('[data-gm-action],[data-gm-help]');
    if (!button) return;
    const kind = button.dataset.gmHelp;
    if (kind) { void enqueue(() => help(state, kind)); return; }
    const type = button.dataset.gmAction;
    if (state.busy) return;
    if (type === 'toggle-help') { void enqueue(() => { if (!live(state)) return;
      state.helpOpen = !state.helpOpen; render(state); state.helpOpen && area().querySelector('.gm-help-step')?.focus(); }); return; }
    if (type === 'exit') {
      if (restricted() && !window.EasyBoostGrammarContinuation?.exit?.()) {
        status('Не удалось закрыть ограниченный доступ. Повтори попытку.'); return;
      }
      leave(); document.dispatchEvent(new Event('grammar-mission-exit')); return;
    }
    if (type === 'retry_queue') { button.disabled = true; void enqueue(() => queueResult(state)); return; }
    if (type === 'retry_sync') { button.disabled = true; void enqueue(() => syncResult(state)); return; }
    if (type === 'retry_draft') { button.disabled = true; void enqueue(() => saveVisibleDraft(state, state.editRevision)); return; }
    const value = type === 'check' ? answerValue(state) : undefined;
    if (type === 'check' && answerError(state, value)) { status(answerError(state, value)); return; }
    if (type === 'check' && !nonempty(state, value)) { status('Заполни ответ или выбери «Не знаю».'); return; }
    state.busy = true;
    button.disabled = true;
    void action(state, type, value);
  }
  function onKeydown(event) {
    if (event.key === 'Escape' && state.helpOpen) { state.helpOpen = false; render(state); area().querySelector('.gm-help-toggle')?.focus(); }
    else if (event.key === 'Enter' && event.target.matches('.gm-slot input')) {
      event.preventDefault(); document.getElementById('g_primary_action')?.click();
    }
  }
  state.detach = () => { target.removeEventListener('input', onInput); target.removeEventListener('change', onInput);
    target.removeEventListener('click', onClick); actionDock?.removeEventListener('click', onClick);
    target.removeEventListener('keydown', onKeydown); };
}
function open(snapshot, catalog, bound, alreadyQueued = false) {
  session?.detach?.();
  const state = { snapshot, catalog, owner: bound, visit, helpOpen: false, detach: null,
    queuePending: snapshot.phase === 'result' && !alreadyQueued, queueMessage: '', draftError: false,
    visibleDraft: null, visibleDraftQuestion: null, editRevision: 0, savedRevision: 0 };
  session = state; attach(state); render(state);
  if (snapshot.phase === 'result' && !snapshot.completionId) { state.queueMessage = 'Не найден идентификатор сохранения. Завершение недоступно.'; render(state); }
  else if (snapshot.phase === 'result' && alreadyQueued) void enqueue(() => syncResult(state));
}
export function leave() { visit += 1; beginning = null; session?.detach?.(); session = null; }
export function resumeCurrent() { const bound = owner(); if (bound) void begin(bound, 0, 'guided'); }
export async function finishForLessonChange() {
  const bound = owner();
  if (!bound || restricted()) return { ok: false, message: 'Продолжи сохранённую миссию на этом устройстве.' };
  const inspection = await outbox()?.inspect();
  if (!inspection?.ok) return { ok: false, message: 'Не удалось проверить сохранённую работу. Повтори попытку.' };
  if (!inspection.active) return { ok: true };
  if (inspection.active.editorId !== outbox().editorId)
    return { ok: false, message: 'Занятие открыто в другой вкладке. Продолжи его там или выбери «Продолжить здесь».' };
  const snapshot = inspection.active.draft;
  let finished = snapshot;
  if (snapshot.phase !== 'result') {
    const partial = transition(snapshot, { type: 'partial' });
    if (partial.code || !partial.snapshot || !sameOwner(bound))
      return { ok: false, message: 'Не удалось подготовить частичный результат. Текущая миссия сохранена.' };
    finished = partial.snapshot;
    finished.completionId = crypto.randomUUID();
    const saved = await outbox().saveDraft(finished, inspection.revision);
    if (!saved.ok || !sameOwner(bound))
      return { ok: false, message: 'Не удалось сохранить частичный результат. Текущая миссия осталась открыта.' };
  }
  const current = await outbox().inspect();
  if (!current.ok || !sameOwner(bound))
    return { ok: false, message: 'Не удалось проверить очередь. Текущая миссия сохранена.' };
  const envelope = grammarMissionCompletionEnvelope(finished, finished.completionId);
  const queued = envelope && await outbox().queueCompletion(envelope, current.revision);
  if (!queued?.ok || !sameOwner(bound))
    return { ok: false, message: queued?.code === 'LOCAL_QUEUE_FULL'
      ? 'Очередь результатов заполнена. Подключись для синхронизации; миссия осталась здесь.'
      : 'Не удалось поставить частичный результат в очередь. Миссия осталась здесь.' };
  leave();
  void outbox().flush();
  return { ok: true };
}
export async function showRestrictedEntry() {
  if (!restricted() || !visible()) return;
  const bound = owner();
  const root = area();
  if (!bound) { window.EasyBoostGrammarContinuation?.exit?.(); return; }
  if (!root) return;
  const inspection = await outbox()?.inspect();
  const saved = inspection?.active?.draft || inspection?.pending?.find((entry) =>
    entry.sourceDraft?.missionId === bound.missionId)?.sourceDraft;
  if (!visible()) return;
  if (!sameOwner(bound) || !inspection?.ok || saved?.missionId !== bound.missionId) {
    window.EasyBoostGrammarContinuation?.exit?.(); return;
  }
  const heading = document.getElementById('g_header_title');
  if (heading) heading.textContent = 'Past Simple и Present Perfect';
  const summary = document.getElementById('g_sumline');
  if (summary) summary.textContent = 'Сохранённая миссия · без сети';
  const progress = document.querySelector('#scr3 .grammar-route__progress');
  if (progress) progress.hidden = true;
  const actionDock = dock(); if (actionDock) { actionDock.hidden = true; actionDock.replaceChildren(); }
  const notice = saved.manifest?.catalogVersion === OWNER_TEST_GRAMMAR_CATALOG_VERSION
    ? OWNER_TEST_NOTICE : '';
  root.innerHTML = `<div class="grammar-view"><section class="grammar-paper gm-entry" data-gm-entry>${notice}<h2 class="grammar-title">${saved.phase === 'result' ? 'Сохранённый результат' : 'Продолжить выданную миссию'}</h2><p class="grammar-copy">Ответы сохраняются на устройстве. Подтверждение появится после подключения.</p><button type="button" class="aisy-choice gm-entry-button">${saved.phase === 'result' ? 'Посмотреть результат' : 'Продолжить миссию'}</button></section></div>`;
  root.querySelector('[data-gm-entry] button')?.addEventListener('click', () => { void begin(bound, 0, 'guided'); });
}
export async function refreshEntry({ fromPlan = false } = {}) {
  const token = ++listing;
  const bound = owner(); if (!bound || !visible() || session) return;
  const inspection = await outbox()?.inspect();
  if (!inspection?.ok || token !== listing || !sameOwner(bound) || !visible()) return;
  if (!fromPlan && navigator.onLine) {
    void loadAdaptiveSessionRuntime().then((runtime) => runtime.reconcileGrammarMissionPlan()).catch(() => {});
  }
  let pilot = null;
  let remoteActive = null;
  let serverChecked = false;
  if (navigator.onLine && !inspection.active && !inspection.issueIntent) {
    try {
      const activeResponse = await request('/api/v1/grammar/missions/active', 'GET', null, bound);
      remoteActive = activeResponse.active;
      const response = await request('/api/v1/grammar/objectives', 'GET', null, bound);
      pilot = response.items?.find((row) => row.objectiveRef?.objectiveId === OBJECTIVE);
      serverChecked = true;
    } catch (_) { /* Local recovery remains available without a server response. */ }
  }
  const available = Boolean(inspection.active || inspection.pending.length || inspection.issueIntent
    || remoteActive || pilot?.issueEnabled && (pilot?.contentEligible ?? pilot?.contentApproved));
  if (token !== listing || !sameOwner(bound) || !visible() || session || !area()?.querySelector('#g_catalog_title')) return;
  const previous = area().querySelector('[data-gm-entry]');
  if (!available) {
    if (serverChecked && previous) document.dispatchEvent(new Event('grammar-mission-exit'));
    return;
  }
  previous?.remove();
  const entry = document.createElement('section');
  entry.className = 'grammar-paper grammar-paper--hero gm-entry'; entry.dataset.gmEntry = '';
  const pending = inspection.pending.at(-1);
  const due = pilot?.recommendation?.action === 'recall' && pilot?.recallAvailable === true;
  const mode = due ? pilot.recommendation.mode : 'guided';
  const nextDate = Number.isSafeInteger(pilot?.recallEligibleAt)
    ? new Date(pilot.recallEligibleAt).toLocaleDateString('ru-RU') : null;
  const recommendation = inspection.active
    ? { title: 'Продолжить: Past Simple и Present Perfect', reason: 'Сохранено на этом устройстве. Вернёшься к тому же месту и тем же заданиям.', label: 'Продолжить миссию', mode: 'guided' }
    : inspection.issueIntent
      ? { title: 'Восстановить начало миссии', reason: 'Проверим результат уже отправленной выдачи. Новую попытку не создаём.', label: 'Восстановить миссию', mode: 'guided' }
      : pending
        ? { title: 'Результат ожидает подтверждения', reason: pending.state === 'unknown' ? 'Проверяем, сохранился ли результат на сервере.' : 'Работа сохранена на этом устройстве. Подключись для синхронизации.', label: 'Посмотреть результат', mode: 'guided' }
        : remoteActive
          ? { title: 'Миссия начата на другом устройстве', reason: 'На этом устройстве нет истории её ответов. Пустую самостоятельную проверку восстановить нельзя.', label: 'Проверить состояние', mode: 'guided' }
        : due
          ? { title: 'Проверить память', reason: pilot.recommendation.reason === 'retry_after_practice'
            ? `После тренировки снова проверим память на новых примерах. Срок: ${nextDate}. Около 2–3 минут.`
            : pilot.recommendation.reason === 'maintenance_due'
              ? `Пора освежить устойчивый результат на новых примерах. Срок: ${nextDate}. Около 2–3 минут.`
              : `Проверим, что вспомнилось на новых примерах. Срок: ${nextDate}. Около 2–3 минут.`, label: 'Проверить память', mode }
          : pilot?.recommendation?.reason === 'recall_content_exhausted'
            ? { title: 'Новые примеры для проверки закончились', reason: `Проверка памяти назначена${nextDate ? ` на ${nextDate}` : ''}, но нового контрольного материала пока нет. Можно потренироваться; результат и срок сохраняются.`, label: pilot.guidedContentAvailable ? 'Потренироваться' : null, mode: 'guided' }
          : pilot?.recommendation?.reason === 'diagnosed_error'
            ? { title: 'Разобраться с выбором времени', reason: 'В последней самостоятельной проверке была ошибка, которую удалось распознать. Потренируем различие форм.', label: 'Потренироваться', mode: 'guided' }
          : pilot?.recommendation?.reason === 'retry_wait'
            ? { title: 'Освежить перед повторной проверкой', reason: `Повторная проверка будет доступна ${nextDate}. Пока можно потренироваться; подтверждённый этап сохраняется.`, label: pilot.guidedContentAvailable ? 'Потренироваться' : null, mode: 'guided' }
          : pilot?.recommendation?.reason === 'scheduled_early'
            ? { title: 'Проверка памяти ещё впереди', reason: `Следующая проверка доступна ${nextDate}. Пока можно потренироваться; подтверждённый этап сохраняется.`, label: pilot.guidedContentAvailable ? 'Потренироваться' : null, mode: 'guided' }
          : pilot?.evidenceStage === 'learning'
            ? { title: 'Продолжить разбор', reason: 'Вернёмся к различию времён и потренируемся на новых примерах.', label: 'Разобрать правило', mode: 'guided' }
            : pilot?.guidedContentAvailable === false
              ? { title: 'Новые примеры пока недоступны', reason: 'Для этой цели нужен новый подготовленный материал. Выбери другую тему.', label: null, mode: 'guided' }
              : { title: 'Разобрать правило', reason: 'Разберём, когда использовать Past Simple и Present Perfect на новых примерах.', label: 'Разобрать правило', mode: 'guided' };
  const notice = pilot?.contentReview === 'owner_test'
    || inspection.active?.draft?.manifest?.catalogVersion === OWNER_TEST_GRAMMAR_CATALOG_VERSION
    || pending?.sourceDraft?.manifest?.catalogVersion === OWNER_TEST_GRAMMAR_CATALOG_VERSION
    || remoteActive?.catalogVersion === OWNER_TEST_GRAMMAR_CATALOG_VERSION
    ? OWNER_TEST_NOTICE : '';
  entry.innerHTML = `${notice}<h2 class="grammar-title">${recommendation.title}</h2><p class="grammar-copy">${recommendation.reason}</p><div class="gm-entry__actions">${recommendation.label ? `<button type="button" class="aisy-choice gm-entry-button">${recommendation.label}</button>` : ''}${!inspection.active && !inspection.issueIntent && !pending && !remoteActive && !due && pilot?.initialAvailable ? '<button type="button" class="gm-secondary" data-gm-initial>Уже знаю — проверить себя</button>' : ''}${pending ? '<button type="button" class="gm-secondary" data-gm-sync>Повторить синхронизацию</button>' : ''}${remoteActive ? '<button type="button" class="gm-secondary" data-gm-abandon>Закрыть как частичную работу</button>' : ''}<button type="button" class="gm-secondary" data-gm-choose>Выбрать тему</button></div><p class="grammar-copy gm-entry__status" role="status"></p>`;
  const revision = pilot?.revision || 0;
  entry.querySelector('.gm-entry-button')?.addEventListener('click', () => {
    if (remoteActive) { entry.querySelector('.gm-entry__status').textContent = 'Для этой попытки нужна исходная история устройства. Можно закрыть её как частичную работу и затем получить новую форму по обычным правилам.'; return; }
    void begin(bound, revision, recommendation.mode, false, fromPlan);
  });
  entry.querySelector('[data-gm-abandon]')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await request(`/api/v1/grammar/missions/${encodeURIComponent(remoteActive.missionId)}/abandon`,
        'POST', { expectedMissionRevision: remoteActive.missionRevision }, bound, 15_000);
      if (entry.isConnected && sameOwner(bound) && visible()) {
        document.dispatchEvent(new Event('grammar-mission-exit'));
        const summary = document.getElementById('g_sumline');
        if (summary) summary.textContent = 'Частичная работа подтверждена сервером';
      }
    } catch (_) {
      if (entry.isConnected && sameOwner(bound) && visible()) entry.querySelector('.gm-entry__status').textContent = 'Не удалось закрыть попытку. Проверь подключение и повтори.';
    } finally { button.disabled = false; }
  });
  entry.querySelector('[data-gm-initial]')?.addEventListener('click', () => { void begin(bound, revision, 'initial'); });
  entry.querySelector('[data-gm-choose]')?.addEventListener('click', () => {
    area()?.querySelector('.grammar-topic')?.scrollIntoView({ block: 'start' });
    area()?.querySelector('.grammar-topic')?.focus({ preventScroll: true });
  });
  entry.querySelector('[data-gm-sync]')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await outbox().flush();
      if (!sameOwner(bound) || !visible()) return;
      await refreshEntry();
      if (entry.isConnected) entry.querySelector('.gm-entry__status').textContent =
        'Результат остаётся в очереди. Повтори синхронизацию после подключения.';
    } catch (_) {
      if (entry.isConnected && sameOwner(bound)) entry.querySelector('.gm-entry__status').textContent =
        'Не удалось проверить синхронизацию. Повтори после подключения.';
    } finally { button.disabled = false; }
  });
  area().querySelector('.grammar-recommendation').hidden = true;
  area().querySelector('.grammar-view')?.prepend(entry);
  const actionDock = dock();
  if (actionDock) {
    actionDock.hidden = !recommendation.label;
    actionDock.innerHTML = recommendation.label ? `<button type="button" id="g_primary_action" class="aisy-button grammar-primary">${recommendation.label}</button>` : '';
    actionDock.querySelector('button')?.addEventListener('click', () => entry.querySelector('.gm-entry-button')?.click());
  }
}
async function begin(bound, revision, mode = 'guided', allowTakeover = false, fromPlan = false) {
  if (!sameOwner(bound) || !visible()) {
    if (bound.missionId) window.EasyBoostGrammarContinuation?.exit?.();
    return;
  }
  if (beginning && beginning.visit === visit && sameOwner(beginning.owner)) return;
  const currentVisit = ++visit;
  const mapTitle = area()?.querySelector('#g_catalog_title');
  function rebuildCurrentMap() {
    if (mapTitle?.isConnected && currentVisit === visit && sameOwner(bound) && visible())
      document.dispatchEvent(new Event('grammar-mission-exit'));
  }
  const flight = { visit: currentVisit, owner: bound };
  beginning = flight;
  try {
    let inspection = await outbox().inspect();
    if (!inspection.ok || currentVisit !== visit || !sameOwner(bound)) throw Error('STORAGE_UNAVAILABLE');
    if (restricted() && inspection.active?.draft?.missionId !== bound.missionId
      && !inspection.pending.some((entry) => entry.sourceDraft?.missionId === bound.missionId))
      throw Error('UNKNOWN_LOCAL_HISTORY');
    const saved = inspection.active?.draft || (restricted()
      ? inspection.pending.find((entry) => entry.sourceDraft?.missionId === bound.missionId)?.sourceDraft
      : inspection.issueIntent ? null : inspection.pending.at(-1)?.sourceDraft);
    let savedCatalog = pinnedCatalog(saved?.catalogSnapshot, saved?.manifest);
    if (saved && !savedCatalog) {
      if (restricted() || !navigator.onLine) throw Error('CATALOG_UNAVAILABLE_OFFLINE');
      savedCatalog = await loadPinnedCatalog(saved.manifest, bound);
    }
    if (currentVisit !== visit || !sameOwner(bound) || !visible()) return;
    if (inspection.active) {
      if (inspection.active.editorId !== outbox().editorId) {
        if (!allowTakeover) {
          const card = area()?.querySelector('[data-gm-entry]');
          if (card) {
            card.querySelector('.gm-takeover')?.remove();
            const option = document.createElement('div'); option.className = 'gm-takeover';
            option.innerHTML = '<p>Миссия открыта в другой вкладке или была открыта до перезагрузки. Продолжение здесь остановит редактирование в той вкладке.</p><button type="button" class="aisy-choice gm-entry-button">Продолжить здесь</button>';
            option.querySelector('button').addEventListener('click', () => { void begin(bound, revision, mode, true, fromPlan); });
            card.append(option);
          }
          return;
        }
        if (currentVisit !== visit || !sameOwner(bound) || !visible()) return;
        const ownership = await outbox().takeover(inspection.active.draft.missionId, inspection.revision);
        if (!ownership.ok) throw Error(ownership.code);
        if (currentVisit !== visit || !sameOwner(bound) || !visible()) return;
        inspection = await outbox().inspect();
        if (!inspection.ok) throw Error(inspection.code);
      }
      const restored = restoreGrammarMissionSnapshot(inspection, inspection.active.draft.missionId);
      if (!restored.ok) throw Error(restored.code);
      if (!pinnedCatalog(restored.snapshot.catalogSnapshot, restored.snapshot.manifest)) {
        restored.snapshot.catalogSnapshot = savedCatalog;
        if (currentVisit !== visit || !sameOwner(bound) || !visible()) return;
        const stored = await outbox().saveDraft(restored.snapshot, inspection.revision);
        if (!stored.ok) throw Error(stored.code);
      }
      if (currentVisit !== visit || !sameOwner(bound) || !visible()) return;
      await confirmOriginalPlanBinding(bound, restored.snapshot.missionId);
      if (currentVisit !== visit || !sameOwner(bound) || !visible()) return;
      open(restored.snapshot, createGrammarMissionRegistry(savedCatalog), bound); return;
    }
    if (!inspection.issueIntent && saved?.phase === 'result') {
      open(saved, createGrammarMissionRegistry(savedCatalog), bound, true); return;
    }
    if (restricted()) throw Error('UNKNOWN_LOCAL_HISTORY');
    if (!inspection.issueIntent && !inspection.active) {
      const remote = await request('/api/v1/grammar/missions/active', 'GET', null, bound, 15_000);
      if (remote.active) { rebuildCurrentMap(); return; }
    }
    if (inspection.issueIntent && inspection.issueIntent.editorId !== outbox().editorId) {
      if (!allowTakeover) {
        const card = area()?.querySelector('[data-gm-entry]');
        if (card) {
          card.querySelector('.gm-takeover')?.remove();
          const option = document.createElement('div'); option.className = 'gm-takeover';
          option.innerHTML = '<p>Начало миссии открыто в другой вкладке или было начато до перезагрузки. Продолжение здесь остановит его в той вкладке.</p><button type="button" class="aisy-choice gm-entry-button">Продолжить здесь</button>';
          option.querySelector('button').addEventListener('click', () => { void begin(bound, revision, mode, true, fromPlan); });
          card.append(option);
        }
        return;
      }
      const ownership = await outbox().takeoverIssue(inspection.revision);
      if (!ownership.ok) throw Error(ownership.code);
      if (currentVisit !== visit || !sameOwner(bound) || !visible()) return;
      inspection = await outbox().inspect();
      if (!inspection.ok) throw Error(inspection.code);
    }
    if (currentVisit !== visit || !sameOwner(bound) || !visible()) return;
    if (!inspection.issueIntent) {
      let catalog;
      try { catalog = await request('/api/v1/grammar/catalog', 'GET', null, bound, 15_000); }
      catch (error) {
        if (error.status !== 409 || error.message !== 'CATALOG_UNAVAILABLE') throw error;
        rebuildCurrentMap(); return;
      }
      const { version, objectives, items } = catalog;
      if (!Array.isArray(objectives) || !objectives.some((objective) => objective.objectiveId === OBJECTIVE)
        || !Array.isArray(items) || !items.length)
        throw Error('CATALOG_UNAVAILABLE');
      const requestBody = { requestId: crypto.randomUUID(), objectiveId: OBJECTIVE,
        mode, expectedObjectiveRevision: revision, resume: false };
      const planBinding = fromPlan ? await originalPlanBinding(bound) : null;
      if (currentVisit !== visit || !sameOwner(bound) || !visible()) return;
      const reserved = await outbox().reserveIssue(requestBody, inspection.revision, planBinding, { version, objectives, items });
      if (reserved.code === 'ACTIVE_MISSION_EXISTS') { rebuildCurrentMap(); return; }
      if (!reserved.ok) throw Error(reserved.code);
      inspection = await outbox().inspect();
    }
    if (!inspection.ok || !inspection.issueIntent || inspection.issueIntent.editorId !== outbox().editorId)
      throw Error(inspection.code || 'CONFLICT');
    const intent = inspection.issueIntent;
    if (currentVisit !== visit || !sameOwner(bound) || !visible()) return;
    let issued;
    try {
      issued = await request('/api/v1/grammar/missions', 'POST', intent.request, bound, 15_000);
    } catch (error) {
      const rejected = error.status === 403 && error.message === 'ROLLOUT_DISABLED'
        || error.status === 409 && ISSUE_CONFLICT_REJECTIONS.has(error.message);
      if (!rejected || !sameOwner(bound)) throw error;
      const resolved = await outbox().rejectIssue(intent.request.requestId, inspection.revision);
      if (!resolved.ok) throw Error(resolved.code);
      rebuildCurrentMap(); return;
    }
    if (currentVisit !== visit || !sameOwner(bound) || !visible()) return;
    const snapshot = createGrammarMissionSnapshot(issued.manifest);
    if (!snapshot) throw Error('INVALID_MANIFEST');
    let closed = null;
    let receiptAbsent = false;
    try {
      const response = await request(`/api/v1/grammar/missions/${encodeURIComponent(snapshot.missionId)}/receipt`,
        'GET', null, bound, 15_000);
      if (!response?.receipt) throw Error('INVALID_RECEIPT');
      closed = response.receipt;
    } catch (error) {
      if (error.status !== 404 || error.message !== 'RECEIPT_NOT_FOUND') throw error;
      receiptAbsent = true;
    }
    if (currentVisit !== visit || !sameOwner(bound) || !visible()) return;
    inspection = await outbox().inspect();
    if (!inspection.ok) throw Error(inspection.code);
    if (currentVisit !== visit || !sameOwner(bound) || !visible()) return;
    if (closed) {
      if (!outbox().verifyClosedReceipt(snapshot.manifest, closed)) throw Error('INVALID_RECEIPT');
      const resolved = await outbox().resolveClosedIssue(intent.request.requestId,
        snapshot.manifest, closed, inspection.revision);
      if (!resolved.ok) throw Error(resolved.code);
      if (currentVisit !== visit || !sameOwner(bound) || !visible()) return;
      const card = area()?.querySelector('[data-gm-entry]');
      card?.insertAdjacentHTML('beforeend', '<p role="status">Эта попытка уже завершена. Обнови список миссий.</p>');
      return;
    }
    if (!receiptAbsent) throw Error('INVALID_RECEIPT');
    snapshot.catalogSnapshot = await loadPinnedCatalog(snapshot.manifest, bound, intent.catalogSnapshot);
    if (currentVisit !== visit || !sameOwner(bound) || !visible()) return;
    const started = await outbox().commitIssue(intent.request.requestId, snapshot, inspection.revision);
    if (!started.ok) throw Error(started.code);
    await confirmOriginalPlanBinding(bound, snapshot.missionId);
    if (currentVisit === visit && sameOwner(bound) && visible())
      open(snapshot, createGrammarMissionRegistry(snapshot.catalogSnapshot), bound);
  } catch (error) {
    if (bound.missionId) {
      if (restricted()) window.EasyBoostGrammarContinuation?.exit?.();
      leave(); return;
    }
    const message = error.message === 'PLAN_BIND_PENDING' ? 'Связь с планом ещё не подтверждена. Ответы не начаты; повторим ту же привязку после подключения.'
      : error.message === 'PLAN_BIND_CONFLICT' ? 'План изменился до подтверждения связи. Миссия сохранена; можно продолжить отдельно от плана.'
      : error.message === 'UNKNOWN_LOCAL_HISTORY' ? 'История на этом устройстве неполная. Самостоятельную работу продолжить нельзя.'
      : error.message === 'STORAGE_UNAVAILABLE' ? 'Не удалось сохранить начало миссии на этом устройстве. Освободи место и попробуй ещё раз.'
        : error.message === 'CONFLICT' ? 'Миссия изменилась в другой вкладке. Обнови экран и продолжи её здесь.'
      : error.message === 'CATALOG_UNAVAILABLE_OFFLINE' ? 'Для этой старой попытки на устройстве нет закреплённой версии заданий. Подключись, чтобы продолжить без смены ключей.'
        : error.message === 'UNSUPPORTED_VERSION' ? 'Версия заданий этой попытки недоступна. Ответы сохранены; обнови приложение или открой историю.'
          : error.message === 'CONTENT_EXHAUSTED' ? 'Новые задания для проверки этой цели пока закончились. Можно продолжить тренировку или выбрать другую цель.'
            : error.message === 'ACCESS_REQUIRED' ? 'Для новой миссии нужен активный доступ. Проверь его в своём аккаунте.'
              : error.message === 'LOCAL_QUEUE_FULL' ? 'На устройстве накопились результаты. Подключись, чтобы сохранить их и освободить место.'
          : 'Миссия сейчас недоступна. Проверь подключение и попробуй ещё раз.';
    if (currentVisit === visit && sameOwner(bound) && visible()) {
      const card = area()?.querySelector('[data-gm-entry]');
      if (card) {
        card.insertAdjacentHTML('beforeend', `<p role="alert">${message}</p>`);
        if (error.message === 'PLAN_BIND_CONFLICT') {
          const standalone = document.createElement('button');
          standalone.type = 'button'; standalone.className = 'gm-secondary';
          standalone.textContent = 'Продолжить вне плана';
          standalone.addEventListener('click', async () => {
            const state = await outbox().inspect();
            if (!state.ok || !state.active?.draft?.missionId || !sameOwner(bound)) return;
            const released = await outbox().releasePlanBinding(state.active.draft.missionId, state.revision);
            if (released.ok && sameOwner(bound)) void begin(bound, 0, 'guided');
          });
          card.append(standalone);
        }
      }
    }
  } finally { if (beginning === flight) beginning = null; }
}
