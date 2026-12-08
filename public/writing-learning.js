/* One narrow, server-authored learning cycle. Opening a review only reads its state. */
const GOAL_ID = 'direct-wh-question-be';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const PHASES = new Set(['lesson', 'practice', 'correction', 'control', 'delayed_control', 'result']);
const CONTROL = new Set(['control', 'delayed_control']);
const DEFINITIVE_REJECTIONS = new Set([
  'WRITING_LEARNING_REPEAT_NOT_DUE', 'WRITING_LEARNING_FRESH_CONTENT_EXHAUSTED',
  'WRITING_LEARNING_REVISION_CONFLICT', 'WRITING_LEARNING_REQUEST_CONFLICT',
  'WRITING_LEARNING_EVENT_NOT_ALLOWED', 'WRITING_LEARNING_ANSWER_INVALID',
  'WRITING_LEARNING_INPUT_INVALID', 'WRITING_LEARNING_SOURCE_INELIGIBLE',
  'WRITING_LEARNING_GOAL_UNSUPPORTED', 'WRITING_LEARNING_SOURCE_NOT_FOUND',
  'WRITING_LEARNING_SESSION_NOT_FOUND', 'WRITING_LEARNING_ACCESS_REQUIRED',
  'WRITING_LEARNING_CONTENT_ASSISTANCE_REQUIRED',
]);
const boundedText = (value, maximum = 6000) => typeof value === 'string' && value.length <= maximum;
const failure = (code, status = 502) => Object.assign(new Error(code), { code, status });

export function validWritingLearningOptions(value, sourceAttemptId) {
  return Boolean(value?.contractVersion === 'writing-learning-options-v1'
    && typeof value.enabled === 'boolean' && typeof value.eligible === 'boolean'
    && value.goalId === GOAL_ID && value.contentStatus === 'draft'
    && value.sourceAttemptId === sourceAttemptId
    && (value.activeSessionId === null || UUID.test(value.activeSessionId)));
}

export function validWritingLearningSession(value, sourceAttemptId) {
  if (value?.contractVersion !== 'writing-learning-session-v1' || !UUID.test(value.id)
    || !Number.isSafeInteger(value.revision) || value.revision < 0
    || value.goalId !== GOAL_ID || value.contentStatus !== 'draft'
    || !boundedText(value.contentVersion, 100) || value.sourceAttemptId !== sourceAttemptId
    || !PHASES.has(value.phase) || typeof value.helpUsed !== 'boolean'
    || typeof value.canStartDelayed !== 'boolean'
    || !(value.dueAt === null || Number.isSafeInteger(value.dueAt) && value.dueAt >= 0)) return false;
  if (value.contentLocked === true) return Boolean(value.currentItem
    && boundedText(value.currentItem.id, 160) && value.currentItem.kind === value.phase
    && boundedText(value.currentItem.prompt) && boundedText(value.currentItem.instruction)
    && value.currentItem.rule == null && value.currentItem.example == null
    && value.currentItem.correctAnswer == null && value.currentItem.acceptedAnswers == null
    && value.feedback === null && value.result === null && value.source === null);
  if (value.phase === 'result') {
    const result = value.result;
    return value.currentItem === null && value.feedback === null && Boolean(result)
      && ['independent_application', 'retained_application', 'assisted_application', 'not_yet', 'uncertain'].includes(result.kind)
      && result.total === 3 && Number.isInteger(result.correct) && result.correct >= 0 && result.correct <= 3
      && typeof result.assisted === 'boolean' && typeof result.independent === 'boolean'
      && (!result.independent || !result.assisted && result.correct === 3)
      && (['independent_application', 'retained_application'].includes(result.kind) === result.independent)
      && (result.kind !== 'assisted_application' || result.assisted && result.correct === 3)
      && boundedText(result.scopeNotice) && Array.isArray(result.items) && result.items.length === 3
      && result.items.every((row) => boundedText(row.id, 160) && boundedText(row.prompt)
        && boundedText(row.answer, 300) && ['correct', 'incorrect', 'uncertain'].includes(row.outcome)
        && boundedText(row.explanation) && boundedText(row.correctAnswer));
  }
  const item = value.currentItem;
  if (!item || !boundedText(item.id, 160) || item.kind !== value.phase
    || !boundedText(item.prompt) || !boundedText(item.instruction)) return false;
  // Content help may arrive only after its server event has marked the whole block assisted.
  if (CONTROL.has(value.phase) && (value.feedback !== null || value.result !== null
    || !value.helpUsed && (item.rule != null || item.example != null || value.source != null)
    || item.correctAnswer != null || item.acceptedAnswers != null || item.answers != null)) return false;
  return value.feedback === null || Boolean(value.feedback
    && ['correct', 'incorrect', 'uncertain'].includes(value.feedback.outcome)
    && boundedText(value.feedback.title) && boundedText(value.feedback.explanation)
    && boundedText(value.feedback.correctAnswer));
}

export function createWritingLearningController({
  sourceAttemptId, apiGet, apiPost, authority, isCurrent,
  responseOwner = (value) => globalThis.EasyBoostApi?.responseOwner(value),
  onAuthorityFailure = () => {}, onChange = () => {},
  randomUUID = () => globalThis.crypto.randomUUID(),
  requestTimeoutMs = 15_000,
}) {
  const owner = authority?.username;
  const headers = { 'X-EasyBoost-Expected-Owner': owner };
  let disposed = false;
  let snapshot = { status: 'loading', busy: false, options: null, session: null, pending: null, error: null };
  const current = () => !disposed && Boolean(owner) && isCurrent() === true;
  const publish = (updates) => {
    snapshot = { ...snapshot, ...updates };
    if (current()) onChange(snapshot);
  };
  const guardResponse = (value) => {
    if (!current()) return false;
    if (responseOwner(value) !== owner) throw failure('OWNER_CHANGED', 409);
    return true;
  };
  async function boundedRequest(operation) {
    let timer;
    try {
      return await Promise.race([operation(), new Promise((_, reject) => {
        timer = setTimeout(() => reject(failure('REQUEST_TIMEOUT', 0)), requestTimeoutMs);
      })]);
    } finally { clearTimeout(timer); }
  }
  const acceptSession = (value) => {
    if (!validWritingLearningSession(value, sourceAttemptId)) throw failure('WRITING_LEARNING_RESPONSE_INVALID');
    if (snapshot.session && value.id !== snapshot.session.id) throw failure('WRITING_LEARNING_RESPONSE_INVALID');
    if (snapshot.session && value.revision < snapshot.session.revision) throw failure('WRITING_LEARNING_RESPONSE_INVALID');
    const pending = snapshot.pending;
    const settled = pending && (pending.kind === 'start' || value.revision > pending.body.expectedRevision);
    publish({ status: 'session', session: value, pending: settled ? null : pending, error: null });
  };
  const report = (error) => {
    if (!current()) return;
    if (error?.code === 'OWNER_CHANGED' || error?.status === 401
      || (error?.status === 403 && error?.code === 'FORBIDDEN')) {
      disposed = true;
      snapshot = { status: 'closed', busy: false, options: null, session: null, pending: null, error: null };
      onChange(snapshot);
      onAuthorityFailure(error);
      return;
    }
    const rejected = error?.status >= 400 && error?.status < 500 && DEFINITIVE_REJECTIONS.has(error.code);
    publish({ error, pending: rejected ? null : snapshot.pending, status: snapshot.session ? 'session' : 'error' });
  };
  async function refresh() {
    if (!current() || snapshot.busy) return false;
    publish({ busy: true, error: null });
    try {
      if (!snapshot.session) {
        const options = await boundedRequest(() => apiGet(`/api/v1/writing-learning/options?attemptId=${sourceAttemptId}`, { headers }));
        if (!guardResponse(options)) return false;
        if (!validWritingLearningOptions(options, sourceAttemptId)) throw failure('WRITING_LEARNING_RESPONSE_INVALID');
        publish({ options });
        if (!options.enabled || !options.eligible) {
          publish({ status: 'disabled', pending: null });
          return true;
        }
        if (!options.activeSessionId) {
          publish({ status: 'available' });
          return true;
        }
        const value = await boundedRequest(() => apiGet(`/api/v1/writing-learning/sessions/${options.activeSessionId}`, { headers }));
        if (!guardResponse(value)) return false;
        if (value.id !== options.activeSessionId) throw failure('WRITING_LEARNING_RESPONSE_INVALID');
        acceptSession(value);
      } else {
        const id = snapshot.session.id;
        const value = await boundedRequest(() => apiGet(`/api/v1/writing-learning/sessions/${id}`, { headers }));
        if (!guardResponse(value)) return false;
        acceptSession(value);
      }
      return true;
    } catch (error) { report(error); return false; }
    finally { if (current()) publish({ busy: false }); }
  }
  async function send(pending) {
    if (!current() || snapshot.busy) return false;
    publish({ busy: true, pending, error: null });
    try {
      const value = await boundedRequest(() => apiPost(pending.path, pending.body, headers));
      if (!guardResponse(value)) return false;
      acceptSession(value);
      publish({ pending: null });
      return true;
    } catch (error) { report(error); return false; }
    finally { if (current()) publish({ busy: false }); }
  }
  return {
    refresh,
    snapshot: () => snapshot,
    async start() {
      if (!current() || snapshot.busy || snapshot.pending || snapshot.error || snapshot.session
        || !snapshot.options?.enabled || !snapshot.options?.eligible) return false;
      return send({ kind: 'start', path: '/api/v1/writing-learning/sessions', body: {
        requestId: randomUUID(), sourceAttemptId, goalId: GOAL_ID,
      } });
    },
    async event(type, answer) {
      if (!current() || snapshot.busy || snapshot.pending || snapshot.error || !snapshot.session
        || !['continue', 'answer', 'help', 'start_delayed'].includes(type)) return false;
      if (snapshot.session.contentLocked && type !== 'help'
        && !(snapshot.session.phase === 'result'
          && (type === 'start_delayed' && snapshot.session.canStartDelayed
            || type === 'continue' && snapshot.session.canContinue))) return false;
      if (type === 'answer' && (!boundedText(answer, 300) || !answer.trim())) return false;
      const body = { eventId: randomUUID(), expectedRevision: snapshot.session.revision, type };
      if (type === 'answer') body.answer = answer;
      return send({ kind: 'event', path: `/api/v1/writing-learning/sessions/${snapshot.session.id}/events`, body });
    },
    retry() {
      return snapshot.pending ? send(snapshot.pending) : Promise.resolve(false);
    },
    dispose() { disposed = true; snapshot = { status: 'closed', busy: false, options: null, session: null, pending: null, error: null }; },
  };
}

function element(document, tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function errorCopy(error) {
  if (error?.code === 'WRITING_LEARNING_CONTENT_ASSISTANCE_REQUIRED')
    return 'Сохранённое объяснение относится к этой же теме. Получи состояние занятия, затем открой объяснение отдельной кнопкой: это будет учтено как помощь.';
  if (error?.code === 'WRITING_LEARNING_REPEAT_NOT_DUE')
    return 'Время отложенной проверки ещё не наступило. Получи сохранённое состояние: сервер покажет актуальный срок.';
  if (error?.code === 'WRITING_LEARNING_FRESH_CONTENT_EXHAUSTED')
    return 'Для этой цели пока нет трёх новых заданий. Уже пройденные вопросы не считаются новой самостоятельной проверкой. Получи состояние занятия или вернись к исходному письму.';
  if (error?.code === 'WRITING_LEARNING_REVISION_CONFLICT' || error?.code === 'WRITING_LEARNING_REQUEST_CONFLICT')
    return 'Занятие изменилось в другой вкладке. Получи сохранённое состояние и продолжи с него.';
  if (error?.status === 402 || error?.status === 403)
    return 'Для начала занятия нужен активный доступ. Сохранённое письмо и разбор остаются в твоих работах.';
  if (error?.code === 'WRITING_LEARNING_DISABLED') return 'Пилот сейчас недоступен. Письмо и его разбор сохранены отдельно.';
  if (error?.code === 'NETWORK_ERROR' || !error?.status)
    return 'Не удалось подтвердить сохранение. Проверь сеть и получи состояние занятия. Повтор сохранения использует тот же запрос.';
  return 'Не удалось получить подтверждённое состояние занятия. Письмо и его разбор остаются без изменений.';
}

export function mountWritingLearning({
  host, sourceAttemptId, apiGet, apiPost, authority, isCurrent, onReturnToDraft,
  responseOwner, onAuthorityFailure, sourceProtection = new Map(),
}) {
  const document = host.ownerDocument;
  const protectedNodes = sourceProtection;
  const drafts = new Map();
  let disposed = false;
  let lastItemId = null;
  let lastPhase = null;
  function protectControl(active) {
    if (active) {
      const nodes = [...(host.parentElement?.children || [])].filter((node) => node !== host);
      for (const id of ['rv_original', 'rv_assignment', 'rv_sub', 'rv_verdict']) {
        const node = document.getElementById(id);
        if (node) nodes.push(node);
      }
      for (const node of nodes) {
        if (!protectedNodes.has(node)) protectedNodes.set(node, node.hidden);
        node.hidden = true;
      }
    } else {
      for (const [node, hidden] of protectedNodes) node.hidden = hidden;
      protectedNodes.clear();
    }
  }
  function notifyControl(active, assisted) {
    document.dispatchEvent(new CustomEvent('writing-learning:control', { detail: { active, assisted } }));
  }
  function beforeAsyaOpen(event) {
    const snapshot = controller.snapshot(), session = snapshot.session;
    const waiting = !session && (!snapshot.options || snapshot.options.activeSessionId)
      && !['disabled', 'closed'].includes(snapshot.status);
    if (!disposed && isCurrent() && (waiting || session?.contentLocked || CONTROL.has(session?.phase) && !session.helpUsed)) {
      event.preventDefault();
      const status = host.querySelector('[role="status"]');
      if (status) status.textContent = waiting ? 'Сначала получи сохранённое состояние занятия.'
        : session.contentLocked ? 'Сначала открой объяснение отдельной кнопкой — это будет учтено как помощь.'
        : 'Сначала открой подсказку в блоке — он станет тренировкой.';
      host.querySelector('button.aisy-button--secondary')?.focus({ preventScroll: true });
    }
  }
  function render(state) {
    if (disposed || (state.status !== 'closed' && !isCurrent())) return;
    const waiting = !state.session && (!state.options || state.options.activeSessionId)
      && !['disabled', 'closed'].includes(state.status);
    const protectedContent = Boolean(waiting) || state.session?.contentLocked === true || CONTROL.has(state.session?.phase);
    protectControl(protectedContent);
    notifyControl(protectedContent, !waiting && !state.session?.contentLocked && state.session?.helpUsed === true);
    host.replaceChildren();
    host.hidden = state.status === 'disabled' || state.status === 'closed';
    if (host.hidden) return;
    const section = element(document, 'section', 'writing-revision writing-learning');
    section.dataset.writingLearningPhase = state.session?.phase || state.status;
    section.dataset.writingLearningControl = String(protectedContent);
    section.dataset.writingLearningAssisted = String(state.session?.helpUsed === true);
    if (state.session) section.dataset.writingLearningRevision = String(state.session.revision);
    section.setAttribute('aria-labelledby', 'writing_learning_title');
    section.setAttribute('aria-busy', state.busy ? 'true' : 'false');
    section.append(element(document, 'p', 'writing-section-label', 'Учебный пилот · материалы ещё проверяются'));
    const title = element(document, 'h3', '', 'Вопросы с is / are');
    title.id = 'writing_learning_title'; title.tabIndex = -1;
    section.append(title);
    const status = element(document, 'p', 'writing-learning-status');
    status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
    status.textContent = state.busy ? 'Получаем подтверждение сервера…' : '';
    section.append(status);
    const action = (label, callback, secondary = false) => {
      const button = element(document, 'button', `aisy-button ${secondary ? 'aisy-button--secondary' : 'aisy-button--primary'}`, label);
      button.type = 'button'; button.disabled = state.busy;
      button.addEventListener('click', callback);
      section.append(button);
      return button;
    };
    if (!state.session) {
      if (state.status === 'loading') section.append(element(document, 'p', '', 'Проверяем, доступно ли занятие для этого письма…'));
      if (state.status === 'available') {
        section.append(element(document, 'p', '', 'Разберись с порядком слов, потренируйся и попробуй новые вопросы самостоятельно. Балл за письмо останется прежним.'));
        if (!state.pending && !state.error) action('Начать короткое занятие', () => controller.start());
      }
    } else {
      const session = state.session;
      const item = session.currentItem;
      if (CONTROL.has(session.phase)) {
        section.append(element(document, 'p', '', session.phase === 'delayed_control'
          ? 'Отложенная проверка · три новых вопроса'
          : 'Самостоятельное применение · три новых вопроса'));
        section.append(element(document, 'p', '', session.helpUsed
          ? 'В этом блоке использована помощь. Результат будет отмечен как работа с помощью.'
          : 'Разбор появится после всех трёх ответов. Если нужна подсказка, блок продолжится как работа с помощью.'));
      }
      if (boundedText(session.message) && session.message) section.append(element(document, 'p', '', session.message));
      if (item) {
        section.dataset.writingLearningItem = item.id;
        section.append(element(document, 'p', 'writing-learning-instruction', item.instruction));
        if (item.prompt) section.append(element(document, 'blockquote', 'writing-review-quote', item.prompt));
        if (item.rule) section.append(element(document, 'p', '', item.rule));
        if (item.example) {
          const example = element(document, 'div', 'writing-guide');
          example.append(element(document, 'p', '', item.example.question), element(document, 'p', 'writing-feedback__correction', item.example.answer), element(document, 'p', '', item.example.explanation));
          section.append(example);
        }
      }
      if (session.feedback) {
        const feedback = element(document, 'div', 'writing-guide');
        feedback.dataset.writingLearningFeedback = session.feedback.outcome;
        feedback.append(element(document, 'strong', '', session.feedback.title), element(document, 'p', '', session.feedback.explanation));
        if (session.feedback.correctAnswer) feedback.append(element(document, 'p', '', `Один из вариантов: ${session.feedback.correctAnswer}`));
        section.append(feedback);
      }
      if (session.contentLocked) {
        if (!state.pending && !state.error) {
          action('Открыть объяснение', () => controller.event('help'));
          if (session.phase === 'result' && session.canStartDelayed) action('Пройти отложенную проверку', () => controller.event('start_delayed'), true);
          if (session.phase === 'result' && session.canContinue) action('Ещё потренироваться', () => controller.event('continue'), true);
        }
      } else if (session.phase === 'lesson' && !state.pending && !state.error) action('Потренироваться', () => controller.event('continue'));
      else if (session.phase !== 'result') {
        if (session.feedback && session.canContinue && !state.pending && !state.error) action('Следующий шаг', () => controller.event('continue'));
        else if (item && !state.pending && !state.error) {
          const form = element(document, 'form', 'writing-learning-form');
          const label = element(document, 'label', '', session.phase === 'correction' ? 'Исправь фрагмент из своего письма' : 'Твой вопрос на английском');
          label.htmlFor = 'writing_learning_answer';
          const input = element(document, 'textarea', 'writing-learning-answer');
          input.id = 'writing_learning_answer'; input.name = 'answer'; input.lang = 'en'; input.rows = 3;
          input.maxLength = 300; input.required = true; input.spellcheck = false;
          input.autocomplete = 'off'; input.disabled = state.busy;
          input.placeholder = item.placeholder || 'Напиши один вопрос';
          input.value = drafts.get(item.id) || '';
          input.addEventListener('input', () => drafts.set(item.id, input.value));
          const submit = element(document, 'button', 'aisy-button aisy-button--primary', CONTROL.has(session.phase) ? 'Сохранить ответ' : 'Проверить ответ');
          submit.type = 'submit'; submit.disabled = state.busy;
          form.append(label, input, submit);
          form.addEventListener('submit', (event) => {
            event.preventDefault();
            if (!input.value.trim()) { input.focus(); return; }
            drafts.set(item.id, input.value);
            controller.event('answer', input.value);
          });
          section.append(form);
          action(session.helpUsed ? 'Показать подсказку ещё раз' : 'Нужна подсказка', () => controller.event('help'), true);
        }
      } else {
        const result = session.result;
        const names = {
          independent_application: 'Самостоятельное применение подтверждено',
          retained_application: 'Применение после перерыва подтверждено',
          assisted_application: 'Практика с помощью завершена',
          uncertain: 'Ответы требуют дополнительной проверки',
          not_yet: 'Нужно ещё потренироваться',
        };
        section.append(element(document, 'h4', '', names[result.kind] || 'Блок завершён'));
        section.append(element(document, 'p', '', `Верных ответов: ${result.correct} из ${result.total}.`));
        if (result.scopeNotice) section.append(element(document, 'p', '', result.scopeNotice));
        if (boundedText(session.source?.learnerCorrection, 300) && session.source.learnerCorrection) {
          section.append(element(document, 'p', '', 'Твоё исправление фрагмента из письма:'));
          section.append(element(document, 'blockquote', 'writing-review-quote', session.source.learnerCorrection));
        }
        const results = element(document, 'ol', 'writing-learning-results');
        for (const row of result.items) {
          const li = element(document, 'li');
          const outcomes = { correct: 'Верно', incorrect: 'Нужна правка', uncertain: 'Требует проверки' };
          li.append(element(document, 'strong', '', outcomes[row.outcome] || 'Разбор'), element(document, 'p', '', row.prompt), element(document, 'p', '', `Твой ответ: ${row.answer}`));
          if (row.correctAnswer) li.append(element(document, 'p', '', `Один из вариантов: ${row.correctAnswer}`));
          if (row.explanation) li.append(element(document, 'p', '', row.explanation));
          results.append(li);
        }
        section.append(results);
        if (session.dueAt) {
          const due = new Date(session.dueAt);
          if (Number.isFinite(due.getTime())) section.append(element(document, 'p', '', `Повторение доступно с ${due.toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })}. Доступность подтверждает сервер.`));
        }
        if (session.canStartDelayed && !state.pending && !state.error) action('Пройти отложенную проверку', () => controller.event('start_delayed'));
        else if (session.dueAt) action('Проверить доступность повторения', () => controller.refresh(), true);
        if (session.canContinue && !state.pending && !state.error) action('Ещё потренироваться', () => controller.event('continue'), true);
        if (onReturnToDraft) action('Посмотреть исходное письмо', onReturnToDraft, true);
      }
    }
    if (state.error || state.pending && !state.busy) {
      const notice = element(document, 'p', 'writing-learning-error', errorCopy(state.error));
      notice.setAttribute('role', 'alert'); section.append(notice);
      action('Получить состояние занятия', () => controller.refresh(), true);
      if (state.pending && !['WRITING_LEARNING_REVISION_CONFLICT', 'WRITING_LEARNING_REQUEST_CONFLICT'].includes(state.error?.code))
        action('Повторить сохранение', () => controller.retry(), true);
    }
    host.append(section);
    if (!state.busy && !state.error && state.session
      && (state.session.phase !== lastPhase || state.session.currentItem?.id !== lastItemId)) {
      title.focus({ preventScroll: true });
      title.scrollIntoView({ block: 'nearest' });
    }
    lastPhase = state.session?.phase || null;
    lastItemId = state.session?.currentItem?.id || null;
  }
  const controller = createWritingLearningController({
    sourceAttemptId, apiGet, apiPost, authority, isCurrent, responseOwner, onAuthorityFailure,
    onChange: render,
  });
  document.addEventListener('asya:before-open', beforeAsyaOpen);
  render(controller.snapshot());
  controller.refresh();
  return {
    dispose() {
      disposed = true; controller.dispose(); protectControl(false); notifyControl(false, false);
      document.removeEventListener('asya:before-open', beforeAsyaOpen);
      drafts.clear(); host.replaceChildren(); host.hidden = true;
    },
  };
}
