/* Local, authored Writing 37 practice; never assesses or submits the learner's letter. */
import { GOALS } from './writing-practice-content.js';
import { practiceView, goalProgress, evaluateItem, solutionText, answerText } from './writing-practice-engine.js';
import { createWritingPracticeStore } from './writing-practice-state.js';

function element(document, tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

export function mountWritingPractice({ host, editor, authority, isCurrent, storage = globalThis.localStorage }) {
  const document = host.ownerDocument, window = document.defaultView;
  let disposed = false, loading = true, saving = false, operation = 0;
  let desiredOpen = null, draftAnswer = null, externalNotice = '', queuedReload = false;
  const current = () => !disposed && isCurrent() === true;
  const store = createWritingPracticeStore({ storage, authority, isCurrent: current });
  let latest = store.snapshot();
  const details = element(document, 'details', 'writing-practice');
  const summary = element(document, 'summary', 'writing-practice__summary');
  const progress = element(document, 'span', 'writing-practice__progress');
  summary.append(element(document, 'span', '', 'Тренировка письма'), progress);
  const body = element(document, 'div', 'writing-practice__body');
  body.append(element(document, 'p', 'writing-practice__scope',
    'Пять отдельных навыков: правило и два примера → тренировка с разбором → блок из четырёх новых заданий → своё письмо. Результаты сохраняются в этом аккаунте только на этом устройстве; они не дают экзаменационный балл и не подтверждают освоение письма целиком.'));
  const notice = element(document, 'p', 'writing-practice__notice');
  notice.setAttribute('role', 'status'); notice.setAttribute('aria-live', 'polite');
  const content = element(document, 'div', 'writing-practice__content');
  const footer = element(document, 'div', 'writing-practice__save');
  const status = element(document, 'p', 'writing-practice__status');
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const retry = button('Повторить сохранение', () => run(() => store.retry()), 'writing-text-action');
  retry.dataset.practiceRetry = '';
  const reload = button('Открыть сохранённую версию', () => refresh(true), 'writing-text-action');
  reload.dataset.practiceReload = '';
  footer.append(status, retry, reload); body.append(notice, content, footer); details.append(summary, body); host.replaceChildren(details);

  function button(label, action, className = 'aisy-button aisy-button--secondary', focusKey) {
    const node = element(document, 'button', className, label); node.type = 'button';
    if (focusKey) node.dataset.practiceFocus = focusKey;
    node.addEventListener('click', () => { if (current() && !loading && !saving) action(); });
    return node;
  }
  function dispatch(event, options) {
    // A link from the neighbouring self-check must not replace an unsaved action.
    if (!latest.saved) { details.open = true; sync(); return Promise.resolve(); }
    return run(() => store.dispatch(event), options);
  }
  async function focusEditor() {
    if (!current()) return;
    await dispatch({ type: 'open', value: false });
    if (!current() || !latest.saved || latest.state.open) return;
    editor.focus({ preventScroll: true }); editor.scrollIntoView({ block: 'center', behavior: 'auto' });
  }
  function english(tag, className, text) { const node = element(document, tag, className, text); node.lang = 'en'; return node; }
  function heading(text, parent = content) {
    const node = element(document, 'h3', '', text); node.tabIndex = -1; node.dataset.practiceHeading = ''; parent.append(node); return node;
  }
  function nav(parent = content) { const node = element(document, 'div', 'writing-practice__nav'); parent.append(node); return node; }
  function apply(text, parent = content) {
    const box = element(document, 'div', 'writing-practice__apply');
    box.append(element(document, 'strong', '', 'Теперь в твоём письме'), element(document, 'p', '', text),
      button('Применить к своему письму', focusEditor, 'writing-text-action', 'apply'));
    parent.append(box);
  }
  function progressLabel(record) {
    const completed = record.attempts.filter((attempt) => attempt.complete);
    if (record.attempts.some((attempt) => !attempt.complete)) return 'Контрольный блок начат — продолжи с сохранённого места';
    if (completed.length === 2) return 'Оба контрольных блока пройдены · доступно повторение';
    if (completed.length === 1) return 'Первый контрольный блок пройден · есть ещё один новый';
    if (record.phase === 'practice') return `Тренировка · пример ${record.practiceIndex + 1}`;
    return 'Два разобранных примера и четыре задания для тренировки';
  }
  function renderMenu() {
    heading('Что потренируем?');
    content.append(element(document, 'p', '', 'Выбери действие, которое хочешь улучшить в своём письме. Можно вернуться к сохранённому месту.'));
    const list = element(document, 'ul', 'writing-practice__goals');
    for (const goal of GOALS) {
      const row = element(document, 'li');
      const action = button('', () => dispatch({ type: 'select', goalId: goal.id }, { focusHeading: true }), 'writing-practice__goal', `goal-${goal.id}`);
      action.dataset.practiceGoal = goal.id;
      action.append(element(document, 'strong', '', goal.title), element(document, 'span', '', goal.objective),
        element(document, 'span', 'writing-practice__goal-progress', progressLabel(goalProgress(latest.state, goal.id))));
      row.append(action); list.append(row);
    }
    content.append(list);
  }
  function renderLesson(view) {
    content.append(element(document, 'p', 'writing-practice__kicker', 'Разберёмся · 2 примера'));
    heading(view.goal.title);
    content.append(element(document, 'p', '', view.goal.objective), element(document, 'p', 'writing-practice__rule', view.goal.lesson.rule));
    const list = element(document, 'ol', 'writing-practice__examples');
    for (const example of view.goal.lesson.examples) {
      const row = element(document, 'li', 'writing-practice__example');
      row.append(element(document, 'p', '', example.context));
      if (example.prompt) row.append(element(document, 'h4', '', example.prompt));
      row.append(english('blockquote', 'writing-practice__solution', example.answer), element(document, 'p', '', example.explanation));
      if (example.apply) row.append(element(document, 'p', 'writing-practice__hint', example.apply));
      list.append(row);
    }
    content.append(list);
    nav().append(button('Перейти к тренировке', () => dispatch({ type: 'practice' }, { focusHeading: true }), 'aisy-button aisy-button--primary'));
  }
  function selectedText(item, answer) {
    return answerText(item, answer) || (item.kind === 'choice' ? 'Ответ не выбран' : 'Фрагменты не выбраны');
  }
  function feedback(item, answer, parent, { help = false } = {}) {
    const box = element(document, 'div', 'writing-practice__feedback'); box.dataset.practiceFeedback = item.id;
    if (help) box.append(element(document, 'strong', '', 'Разбор с помощью'));
    else box.append(element(document, 'strong', '', evaluateItem(item, answer) ? 'Этот ответ подходит.' : 'Посмотри, что нужно изменить.'));
    const selected = item.kind === 'choice' && item.options.find((option) => option.id === answer);
    if (selected?.feedback) box.append(element(document, 'p', '', selected.feedback));
    box.append(element(document, 'p', '', item.explanation), element(document, 'p', 'writing-practice__hint', 'Один из подходящих вариантов:'),
      english('blockquote', 'writing-practice__solution', solutionText(item)));
    parent.append(box);
  }
  function saveAnswer(item, answer, focusKey) {
    draftAnswer = { itemId: item.id, answer };
    void dispatch({ type: 'answer', itemId: item.id, answer }, { focusKey });
  }
  function choiceControls(item, answer, locked, parent) {
    const group = element(document, 'fieldset', 'writing-practice__options');
    group.append(element(document, 'legend', '', item.prompt)); group.disabled = locked;
    for (const option of item.options) {
      const label = element(document, 'label', 'writing-practice__option');
      const input = element(document, 'input'); input.type = 'radio'; input.name = `writing_practice_${item.id}`; input.value = option.id;
      input.checked = answer === option.id; input.dataset.practiceAnswer = item.id; input.dataset.practiceFocus = `choice-${option.id}`;
      input.addEventListener('change', () => { if (current() && !loading && !saving && input.checked) saveAnswer(item, option.id, `choice-${option.id}`); });
      label.append(input, english('span', '', option.text)); group.append(label);
    }
    parent.append(group);
  }
  function orderControls(item, answer, locked, parent) {
    const ids = Array.isArray(answer) ? answer : [];
    const group = element(document, 'fieldset', 'writing-practice__ordering'); group.disabled = locked;
    group.append(element(document, 'legend', '', item.prompt), element(document, 'p', 'writing-practice__hint',
      'Используй все данные фрагменты: каждый один раз. Нажимай на них в нужном порядке. Выбранный фрагмент можно убрать и добавить снова.'));
    const available = element(document, 'div', 'writing-practice__tokens'); available.setAttribute('aria-label', 'Доступные фрагменты');
    for (const token of item.tokens) {
      const action = button(token.text, () => {
        const next = ids.concat(token.id), nextToken = item.tokens.find((candidate) => !next.includes(candidate.id));
        saveAnswer(item, next, nextToken ? `token-${nextToken.id}` : 'submit');
      }, 'writing-practice__token', `token-${token.id}`);
      action.lang = 'en'; action.disabled = ids.includes(token.id); action.dataset.practiceToken = token.id;
      available.append(action);
    }
    group.append(available, element(document, 'p', 'writing-practice__hint', `Твой порядок · ${ids.length} из ${item.tokens.length} фрагментов`));
    const list = element(document, 'ol', 'writing-practice__assembled'); list.dataset.practiceOrder = item.id;
    for (const id of ids) {
      const token = item.tokens.find((candidate) => candidate.id === id); if (!token) continue;
      const row = element(document, 'li');
      const remove = button('Убрать', () => saveAnswer(item, ids.filter((value) => value !== id), `token-${id}`), 'writing-text-action', `remove-${id}`);
      remove.setAttribute('aria-label', `Убрать фрагмент: ${token.text}`); row.append(english('span', '', token.text), remove); list.append(row);
    }
    group.append(list);
    if (!ids.length) group.append(element(document, 'p', 'writing-practice__empty', 'Выбранные фрагменты появятся здесь.'));
    const reset = button('Начать сборку заново', () => saveAnswer(item, [], `token-${item.tokens[0].id}`), 'writing-text-action', 'reset');
    reset.disabled = !ids.length; group.append(reset); parent.append(group);
  }
  function renderItem(view) {
    const { item, goal } = view, control = view.phase === 'check';
    const index = control ? view.attempt.submitted.length : view.progress.practiceIndex;
    const total = control ? 4 : view.practiceItems.length;
    content.append(element(document, 'p', 'writing-practice__kicker', `${control ? 'Контрольный блок' : 'Тренировка'} · ${index + 1} из ${total}`));
    heading(goal.title);
    if (control) {
      content.append(element(document, 'p', 'writing-practice__check-notice', view.attempt.assisted
        ? 'Этот блок продолжается с подсказками приложения. Разбор остальных ответов появится после завершения всех четырёх заданий.'
        : 'Четыре новых задания. Разбор ответов появится после завершения всего блока. Помощь переведёт блок в работу с подсказками приложения.'));
    } else content.append(element(document, 'p', 'writing-practice__hint', 'После ответа получишь объяснение. Можно ошибаться, пробовать снова и возвращаться к примерам.'));
    content.append(element(document, 'p', 'writing-practice__context', item.context));
    const answer = draftAnswer?.itemId === item.id && !latest.saved ? draftAnswer.answer : view.answer;
    const locked = !control && view.feedback;
    if (item.kind === 'choice') choiceControls(item, answer, locked, content); else orderControls(item, answer, locked, content);
    if (!locked) {
      const submit = button(control ? (index === 3 ? 'Завершить блок и увидеть разбор' : 'Сохранить ответ и продолжить') : 'Проверить ответ',
        () => dispatch({ type: 'submit', itemId: item.id }, { focusHeading: true }), 'aisy-button aisy-button--primary', 'submit');
      submit.dataset.practiceSubmit = item.id;
      submit.disabled = item.kind === 'choice' ? !answer : answer.length !== item.tokens.length;
      nav().append(submit);
    }
    if (control && !view.helpShown) {
      const help = button('Показать разбор — продолжить с помощью', () => dispatch({ type: 'help', itemId: item.id }, { focusHeading: true }), 'writing-text-action', 'help');
      help.dataset.practiceHelp = item.id; content.append(help);
    }
    if ((!control && view.feedback) || (control && view.helpShown)) {
      feedback(item, view.answer, content, { help: control });
      apply(item.apply);
    }
    if (!control) {
      const actions = nav();
      if (index > 0) actions.append(button('Предыдущий пример', () => dispatch({ type: 'previous' }, { focusHeading: true })));
      if (view.feedback) {
        actions.append(button('Попробовать ещё раз', () => dispatch({ type: 'retryItem' }, { focusHeading: true })));
        if (index < total - 1) actions.append(button('Следующий пример', () => dispatch({ type: 'next' }, { focusHeading: true }), 'aisy-button aisy-button--primary'));
        else if (view.canStartCheck) actions.append(checkButton(view));
        else content.append(element(document, 'p', 'writing-practice__hint', 'Оба контрольных блока уже видены. Дальше доступно повторение с разбором, без нового подтверждения самостоятельности.'));
      }
      content.append(button('Вернуться к правилу и примерам', () => dispatch({ type: 'lesson' }, { focusHeading: true }), 'writing-text-action'));
    }
  }
  function checkButton(view) {
    return button(view.checkLabel, () => dispatch({ type: 'startCheck' }, { focusHeading: true }), 'aisy-button aisy-button--primary');
  }
  function renderResult(view) {
    const result = view.result;
    content.append(element(document, 'p', 'writing-practice__kicker', 'Блок завершён'));
    heading(view.goal.title);
    const score = element(document, 'p', 'writing-practice__result', `${result.correct} из ${result.total} ответов подходят`);
    score.dataset.practiceResult = ''; content.append(score);
    content.append(element(document, 'p', '', result.assisted
      ? 'Этот блок выполнен с подсказками приложения. Результат показывает работу с помощью.'
      : 'Ответы этого блока сданы без открытия разбора в тренажёре. Результат относится только к этим четырём заданиям.'));
    content.append(element(document, 'p', 'writing-practice__scope', 'Это локальный учебный результат по одной цели. Он не оценивает твоё письмо, не подтверждает освоение всей темы и не является баллом ЕГЭ.'));
    const list = element(document, 'ol', 'writing-practice__reviews');
    for (const row of result.items) {
      const entry = element(document, 'li', 'writing-practice__review');
      entry.append(element(document, 'p', '', row.item.context), element(document, 'h4', '', row.item.prompt),
        element(document, 'p', 'writing-practice__hint', 'Твой ответ:'), english('blockquote', '', selectedText(row.item, row.answer)));
      feedback(row.item, row.answer, entry); entry.append(element(document, 'p', 'writing-practice__hint', row.item.apply)); list.append(entry);
    }
    content.append(list);
    apply('Найди в своём письме место, к которому относится эта цель. Сверь его с разбором и внеси нужную правку в исходный текст.');
    const actions = nav();
    actions.append(button('Повторить с разбором', () => dispatch({ type: 'practice' }, { focusHeading: true })));
    if (view.canStartCheck) {
      content.append(element(document, 'p', 'writing-practice__hint', 'После работы над своим письмом можно пройти ещё один блок из четырёх новых заданий.'));
      actions.append(checkButton(view));
    } else content.append(element(document, 'p', 'writing-practice__hint', 'Оба контрольных блока уже видены. Повторять их можно с разбором; нового подтверждения самостоятельности эти примеры не дают.'));
  }
  function sync() {
    if (!current()) return;
    const failed = !loading && !saving && !latest.saved;
    status.textContent = loading ? 'Открываем тренировку…' : saving ? 'Сохраняем на этом устройстве…'
      : failed ? 'Не удалось сохранить действие. Оно ещё не применено. Не закрывай страницу и повтори сохранение.' : 'Тренировка сохранена на этом устройстве.';
    status.setAttribute('role', failed ? 'alert' : 'status');
    retry.hidden = !failed; reload.hidden = !failed;
    retry.disabled = loading || saving; reload.disabled = loading || saving;
    notice.textContent = latest.conflict ? 'Тренировка изменена в другой вкладке. Открыта сохранённая версия; повтори нужное действие в ней.' : externalNotice;
    notice.hidden = !notice.textContent;
    content.setAttribute('aria-busy', String(loading || saving));
    for (const control of content.querySelectorAll('button, input')) {
      if (loading || saving || failed) control.disabled = true;
    }
  }
  function render({ focusHeading = false, focusKey = null } = {}) {
    if (!current()) return;
    const view = practiceView(latest.state);
    progress.textContent = view.goal ? `${view.goal.title} · ${view.phase === 'lesson' ? 'разбор' : view.phase === 'practice' ? 'тренировка' : view.phase === 'check' ? 'контрольный блок' : 'разбор результата'}` : 'Выбери одну из пяти целей';
    if (latest.saved) details.open = desiredOpen ?? latest.state.open;
    content.replaceChildren();
    if (!view.goal) renderMenu();
    else {
      content.append(button('← Все цели', () => dispatch({ type: 'menu' }, { focusHeading: true }), 'writing-text-action', 'menu'));
      content.append(button('К своему письму', focusEditor, 'writing-text-action', 'letter'));
      if (view.phase === 'lesson') renderLesson(view);
      else if (view.phase === 'result') renderResult(view);
      else renderItem(view);
    }
    sync();
    const target = focusKey ? [...content.querySelectorAll('[data-practice-focus]')].find((node) => node.dataset.practiceFocus === focusKey)
      : focusHeading ? content.querySelector('[data-practice-heading]') : null;
    if (target && !target.disabled) { target.focus({ preventScroll: true }); target.scrollIntoView({ block: 'nearest', behavior: 'auto' }); }
  }
  async function run(action, options = {}) {
    if (!current() || loading || saving) return;
    const turn = ++operation;
    const focusKey = options.focusKey || document.activeElement?.dataset.practiceFocus;
    saving = true; externalNotice = ''; sync();
    try {
      const next = await action();
      if (!current() || turn !== operation || !next) return;
      latest = next; if (next.saved || next.conflict) draftAnswer = null;
    } catch (_) {
      if (!current() || turn !== operation) return;
      latest = { ...latest, saved: false, error: 'STORAGE_UNAVAILABLE' };
    } finally {
      if (current() && turn === operation) {
        saving = false; render({ ...options, focusKey: options.focusHeading ? null : focusKey });
        if (queuedReload && latest.saved) {
          queuedReload = false;
          // CAS has already loaded the current record. Keep its lost-action warning.
          if (!latest.conflict) void refresh(true);
        }
        else if (desiredOpen !== null) { const value = desiredOpen; desiredOpen = null; if (value !== latest.state.open && latest.saved) void dispatch({ type: 'open', value }); }
      }
    }
  }
  async function refresh(external = false) {
    if (!current() || saving) { queuedReload = true; return; }
    const turn = ++operation; loading = true; sync();
    try {
      const next = await (external ? store.reload() : store.load());
      if (!current() || turn !== operation || !next) return;
      latest = next; draftAnswer = null;
      if (external) externalNotice = 'Открыта сохранённая версия тренировки. Продолжай с этого места.';
    } catch (_) {
      if (!current() || turn !== operation) return;
      latest = { ...latest, saved: false, error: 'STORAGE_UNAVAILABLE' };
    } finally {
      if (current() && turn === operation) {
        loading = false; render();
        if (desiredOpen !== null) { const value = desiredOpen; desiredOpen = null; if (value !== latest.state.open && latest.saved) void dispatch({ type: 'open', value }); }
      }
    }
  }
  function onToggle() {
    if (!current() || details.open === latest.state.open) return;
    if (loading || saving || !latest.saved) { desiredOpen = details.open; return; }
    void dispatch({ type: 'open', value: details.open });
  }
  const username = String(authority?.username || authority?.owner || '');
  const generation = Number(authority?.generation ?? authority?.ownerGeneration);
  const storageKey = `easyboost.writing-practice.v1:${encodeURIComponent(username)}:${generation}`;
  function onStorage(event) {
    if (!current() || (event.key !== null && event.key !== storageKey)) return;
    if (saving || !latest.saved) { queuedReload = true; return; }
    void refresh(true);
  }
  details.addEventListener('toggle', onToggle); window?.addEventListener('storage', onStorage);
  render(); const ready = refresh();
  return {
    snapshot: () => store.snapshot(),
    async openGoal(goalId) {
      await ready;
      if (!current() || !GOALS.some((goal) => goal.id === goalId)) return;
      await dispatch({ type: 'select', goalId }, { focusHeading: true });
    },
    dispose() {
      disposed = true; operation++;
      details.removeEventListener('toggle', onToggle); window?.removeEventListener('storage', onStorage); host.replaceChildren();
    },
  };
}
