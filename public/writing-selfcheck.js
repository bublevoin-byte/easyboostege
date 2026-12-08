/* Learner judgments about the current draft; no letter assessment or submission. */
import { createSelfCheckStore } from './writing-selfcheck-state.js';
import { SELF_CHECK_COPY, SELF_CHECK_STEPS, SELF_CHECK_CHOICES, PRACTICE_ITEMS, TASK_GUIDES } from './writing-selfcheck-content.js';

function element(document, tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

export function mountWritingSelfCheck({ host, editor, authority, isCurrent, getTask, onPractice,
  storage = globalThis.localStorage }) {
  const document = host.ownerDocument;
  let disposed = false, revision = 0, loading = true, saving = false;
  const current = () => !disposed && isCurrent() === true;
  const store = createSelfCheckStore({ storage, authority, isCurrent: current,
    getContext: () => ({ task: getTask(), draft: editor.value }) });
  let latest = store.snapshot();
  let edited = false, renderedStep = null, desiredOpen = null;
  const details = element(document, 'details', 'writing-selfcheck');
  const summary = element(document, 'summary', 'writing-selfcheck__summary');
  const title = element(document, 'span', '', SELF_CHECK_COPY.title);
  const progress = element(document, 'span', 'writing-selfcheck__progress');
  summary.append(title, progress); details.append(summary);
  const body = element(document, 'div', 'writing-selfcheck__body');
  body.append(element(document, 'p', '', SELF_CHECK_COPY.intro));
  body.append(element(document, 'p', 'writing-selfcheck__scope',
    'Отметки сохраняются в этом аккаунте только на этом устройстве. Содержание и английский автоматически не проверяются; самопроверка не даёт экзаменационный балл.'));
  const notice = element(document, 'p', 'writing-selfcheck__notice');
  notice.setAttribute('role', 'status'); notice.setAttribute('aria-live', 'polite'); body.append(notice);
  const stepHost = element(document, 'div', 'writing-selfcheck__step');
  body.append(stepHost);
  const footer = element(document, 'div', 'writing-selfcheck__save');
  const saveStatus = element(document, 'p', 'writing-selfcheck__status');
  saveStatus.setAttribute('role', 'status'); saveStatus.setAttribute('aria-live', 'polite');
  const retry = button('Повторить сохранение', () => persist({}), 'writing-text-action');
  retry.dataset.selfcheckRetry = ''; footer.append(saveStatus, retry); body.append(footer);
  details.append(body); host.replaceChildren(details);

  function button(label, action, className = 'aisy-button aisy-button--secondary') {
    const node = element(document, 'button', className, label);
    node.type = 'button';
    node.addEventListener('click', () => { if (current()) action(); });
    return node;
  }
  function focusEditor() {
    if (!current()) return;
    editor.focus({ preventScroll: true });
    editor.scrollIntoView({ block: 'center', behavior: 'auto' });
  }
  function taskGuide() {
    const task = getTask(), guide = TASK_GUIDES[task?.id];
    // An id alone must not attach stale authored advice to a changed assignment.
    return guide && task.ask === guide.questionTopic
      && guide.questions.every((item) => task.stim.includes(item.question)) ? guide : null;
  }
  function source(parent, { open = false } = {}) {
    const task = getTask();
    const disclosure = element(document, 'details', 'writing-selfcheck__source');
    disclosure.open = open;
    disclosure.append(element(document, 'summary', '', `Письмо от ${task.from}`));
    const quote = element(document, 'blockquote', '', task.stim); quote.lang = 'en';
    disclosure.append(quote); parent.append(disclosure);
  }
  function assignment(step, parent) {
    const task = getTask(), guide = taskGuide();
    if (step.id === 'answers') {
      if (guide) {
        const list = element(document, 'ol', 'writing-selfcheck__questions');
        for (const item of guide.questions) {
          const row = element(document, 'li');
          const question = element(document, 'p', 'writing-selfcheck__question', item.question); question.lang = 'en';
          row.append(question, element(document, 'p', '', item.action)); list.append(row);
        }
        parent.append(list, element(document, 'p', 'writing-selfcheck__hint', guide.answerHint));
      }
      source(parent, { open: !guide });
    }
    if (step.id === 'questions') {
      const topic = element(document, 'p', 'writing-selfcheck__topic', 'Тема из твоего задания: ');
      const name = element(document, 'strong', '', task.ask); name.lang = 'en'; topic.append(name); parent.append(topic);
      if (guide) {
        parent.append(element(document, 'p', '', guide.questionHint));
        const known = guide.knownFacts.filter((fact) => task.stim.includes(fact.quote));
        if (known.length) {
          parent.append(element(document, 'h4', '', 'Это уже известно из письма'));
          const list = element(document, 'ul', 'writing-selfcheck__facts');
          for (const fact of known) {
            const row = element(document, 'li', '', fact.text);
            const quote = element(document, 'q', '', fact.quote); quote.lang = 'en'; row.append(quote); list.append(row);
          }
          parent.append(list);
        }
      }
      source(parent, { open: !guide });
    }
  }
  function practice(item, parent) {
    const disclosure = element(document, 'details', 'writing-selfcheck__practice');
    disclosure.append(element(document, 'summary', '', `${SELF_CHECK_COPY.practiceTitle}: ${item.title}`));
    const content = element(document, 'div', 'writing-selfcheck__practice-body');
    content.append(element(document, 'p', '', item.context));
    const group = element(document, 'fieldset', 'writing-selfcheck__options');
    group.dataset.selfcheckPractice = item.id;
    group.append(element(document, 'legend', '', item.prompt));
    const feedback = element(document, 'p', 'writing-selfcheck__feedback');
    feedback.dataset.selfcheckFeedback = item.id;
    feedback.setAttribute('role', 'status'); feedback.setAttribute('aria-live', 'polite');
    for (const option of item.options) {
      const label = element(document, 'label', 'writing-selfcheck__option');
      const input = element(document, 'input');
      input.type = 'radio'; input.name = `selfcheck_practice_${item.id}`; input.value = option.id;
      input.dataset.selfcheckPracticeOption = item.id;
      input.addEventListener('change', () => {
        if (!current() || loading || !input.checked) return;
        void persist({ choices: { [item.id]: option.id } });
      });
      const text = element(document, 'span', '', `${option.id.toUpperCase()}. ${option.text}`); text.lang = 'en';
      label.append(input, text); group.append(label);
    }
    content.append(group, feedback);
    const apply = element(document, 'div', 'writing-selfcheck__apply');
    apply.dataset.selfcheckApply = item.id;
    apply.append(element(document, 'strong', '', SELF_CHECK_COPY.applyLabel), element(document, 'p', '', item.apply),
      button('Применить к своему письму', focusEditor, 'writing-text-action'));
    content.append(apply); disclosure.append(content); parent.append(disclosure);
  }
  function markControls(step, parent) {
    const group = element(document, 'fieldset', 'writing-selfcheck__marks');
    group.append(element(document, 'legend', '', 'Что получилось в твоём письме?'));
    for (const choice of SELF_CHECK_CHOICES) {
      const label = element(document, 'label', 'writing-selfcheck__mark');
      const input = element(document, 'input');
      input.type = 'radio'; input.name = `selfcheck_mark_${step.id}`; input.value = choice.id;
      input.dataset.selfcheckMark = step.id;
      input.addEventListener('change', () => {
        if (!current() || loading || !editor.value.trim() || !input.checked) return;
        edited = false; void persist({ marks: { [step.id]: choice.id } });
      });
      label.append(input, element(document, 'span', '', choice.label)); group.append(label);
    }
    const hint = element(document, 'p', 'writing-selfcheck__hint');
    hint.dataset.selfcheckMarkHint = step.id; group.append(hint); parent.append(group);
  }
  function go(step) {
    if (loading || !current()) return;
    void persist({ step, open: true });
    renderStep({ focus: true });
  }
  function renderSummary(parent) {
    parent.append(element(document, 'p', '', 'Вернись к пунктам, которые нужно исправить или в которых ты сомневаешься. После правки проверь обновлённое письмо ещё раз.'));
    const list = element(document, 'ul', 'writing-selfcheck__results');
    list.dataset.selfcheckResults = '';
    SELF_CHECK_STEPS.forEach((step, index) => {
      const row = element(document, 'li');
      const action = button(step.title, () => go(index), 'writing-text-action');
      const label = element(document, 'span', 'writing-selfcheck__result-state');
      label.dataset.selfcheckResult = step.id; row.append(action, label); list.append(row);
    });
    parent.append(list);
    const next = element(document, 'p', 'writing-selfcheck__hint'); next.dataset.selfcheckSummaryHint = ''; parent.append(next);
    parent.append(button('Вернуться к своему письму', focusEditor, 'aisy-button aisy-button--primary'));
  }
  function renderStep({ focus = false } = {}) {
    if (!current()) return;
    const index = latest.state.step, step = SELF_CHECK_STEPS[index];
    renderedStep = index; stepHost.replaceChildren();
    stepHost.append(element(document, 'p', 'writing-selfcheck__kicker', step ? `Шаг ${index + 1} из ${SELF_CHECK_STEPS.length}` : 'Итог самопроверки'));
    const heading = element(document, 'h3', '', step ? step.title : 'Мои отметки по письму');
    heading.tabIndex = -1; stepHost.append(heading);
    if (step) {
      stepHost.append(element(document, 'p', '', step.action));
      assignment(step, stepHost);
      const help = element(document, 'details', 'writing-selfcheck__help');
      help.append(element(document, 'summary', '', SELF_CHECK_COPY.helpLabel));
      help.append(element(document, 'p', '', step.why), element(document, 'p', 'writing-selfcheck__example', step.example));
      stepHost.append(help);
      for (const item of PRACTICE_ITEMS.filter((item) => item.stepId === step.id)) practice(item, stepHost);
      if (typeof onPractice === 'function') {
        const links = {
          answers: [['complete-answer', 'Потренировать полный ответ на вопрос']],
          questions: [['relevant-question', 'Потренировать вопрос по теме'], ['question-order', 'Собрать вопрос из фрагментов']],
          email: [['email-contact', 'Потренировать начало и завершение письма']],
          organization: [['email-order', 'Собрать письмо по порядку']],
        };
        for (const [goalId, label] of links[step.id] || []) {
          const action = button(label, () => onPractice(goalId), 'writing-text-action');
          action.dataset.selfcheckPracticeGoal = goalId; stepHost.append(action);
        }
      }
      stepHost.append(button('Найти это в своём письме', focusEditor, 'writing-text-action'));
      markControls(step, stepHost);
    } else renderSummary(stepHost);
    const nav = element(document, 'div', 'writing-selfcheck__nav');
    if (index > 0) {
      const previous = button('Назад', () => go(index - 1)); previous.dataset.selfcheckNav = ''; nav.append(previous);
    }
    if (step) {
      const next = button(index === SELF_CHECK_STEPS.length - 1 ? 'Посмотреть мои отметки' : 'Следующий шаг', () => go(index + 1), 'aisy-button aisy-button--primary');
      next.dataset.selfcheckNav = ''; nav.append(next);
    }
    stepHost.append(nav); sync();
    if (focus) { heading.focus({ preventScroll: true }); heading.scrollIntoView({ block: 'nearest', behavior: 'auto' }); }
  }
  function sync() {
    if (!current()) return;
    const state = latest.state, empty = !editor.value.trim();
    const marked = SELF_CHECK_STEPS.filter((step) => state.marks[step.id]).length;
    progress.textContent = marked ? `${marked} из ${SELF_CHECK_STEPS.length} пунктов отмечено` : '6 шагов рядом с черновиком';
    notice.textContent = empty ? 'Сначала напиши письмо в редакторе выше. Подсказки и примеры можно читать уже сейчас.'
      : edited ? 'Текст изменён — прежние отметки сняты. Проверь обновлённое письмо по шагам.' : '';
    notice.hidden = !notice.textContent;
    stepHost.setAttribute('aria-busy', String(loading));
    for (const input of stepHost.querySelectorAll('[data-selfcheck-mark]')) {
      input.checked = state.marks[input.dataset.selfcheckMark] === input.value;
      input.disabled = loading || empty;
    }
    for (const hint of stepHost.querySelectorAll('[data-selfcheck-mark-hint]')) {
      const mark = state.marks[hint.dataset.selfcheckMarkHint];
      hint.textContent = mark === 'revise' ? SELF_CHECK_COPY.recheckHint
        : mark === 'unsure' ? 'Вернись к правилу и примеру. Если сомнение осталось, сохрани эту отметку и уточни именно этот пункт.' : '';
      hint.hidden = !hint.textContent;
    }
    for (const input of stepHost.querySelectorAll('[data-selfcheck-practice-option]')) {
      input.checked = state.choices[input.dataset.selfcheckPracticeOption] === input.value;
      input.disabled = loading;
    }
    for (const item of PRACTICE_ITEMS) {
      const feedback = stepHost.querySelector(`[data-selfcheck-feedback="${item.id}"]`);
      const apply = stepHost.querySelector(`[data-selfcheck-apply="${item.id}"]`);
      if (!feedback) continue;
      const selected = item.options.find((option) => option.id === state.choices[item.id]);
      feedback.textContent = selected ? `${selected.id === item.correctOptionId ? 'Этот вариант подходит. ' : 'Посмотри, чего не хватает. '}${selected.feedback}` : '';
      feedback.hidden = !selected; if (apply) apply.hidden = !selected;
    }
    for (const label of stepHost.querySelectorAll('[data-selfcheck-result]')) {
      const mark = state.marks[label.dataset.selfcheckResult];
      label.textContent = SELF_CHECK_CHOICES.find((choice) => choice.id === mark)?.label || 'Ещё не отмечено';
      label.dataset.state = mark || 'unmarked';
    }
    const summaryHint = stepHost.querySelector('[data-selfcheck-summary-hint]');
    if (summaryHint) {
      const remaining = SELF_CHECK_STEPS.filter((step) => state.marks[step.id] !== 'checked');
      summaryHint.textContent = remaining.length ? `Вернуться к пунктам: ${remaining.map((step) => step.title).join('; ')}.`
        : 'Все шесть пунктов отмечены тобой. Перечитай письмо целиком; эти отметки отражают твою самопроверку.';
    }
    for (const node of stepHost.querySelectorAll('[data-selfcheck-nav]')) node.disabled = loading;
    saveStatus.textContent = loading ? 'Открываем самопроверку для этого текста…'
      : saving ? 'Сохраняем самопроверку…'
        : latest.saved ? (edited ? 'Текст изменён. Отметки для него нужно поставить заново.'
          : marked || Object.keys(state.choices).length ? 'Самопроверка сохранена на этом устройстве.' : 'Отметки будут сохранены на этом устройстве.')
          : 'Не удалось сохранить самопроверку. Не закрывай страницу и повтори сохранение.';
    saveStatus.setAttribute('role', !loading && !saving && !latest.saved ? 'alert' : 'status');
    retry.hidden = loading || saving || latest.saved;
  }
  async function persist(patch) {
    if (!current() || loading) return;
    const operation = ++revision;
    // A judgment in this tab belongs to its visible step, even if another tab
    // has meanwhile saved a different navigation position for the same draft.
    const pending = store.update({ step: latest.state.step, open: details.open, ...patch });
    latest = store.snapshot(); saving = true; sync();
    const next = await pending;
    if (!current() || operation !== revision || !next) return;
    latest = next; saving = false;
    if (renderedStep !== latest.state.step) renderStep(); else sync();
  }
  async function refresh() {
    const operation = ++revision;
    loading = true; saving = false; sync();
    const next = await store.refresh();
    if (!current() || operation !== revision || !next) return;
    latest = next; loading = false; edited = edited || next.changed;
    details.open = desiredOpen ?? latest.state.open;
    if (renderedStep !== latest.state.step) renderStep(); else sync();
    if (desiredOpen !== null && desiredOpen !== latest.state.open) void persist({ open: desiredOpen });
    desiredOpen = null;
  }
  function onInput() {
    if (!current()) return;
    edited = true;
    latest = { ...latest, state: { ...latest.state, marks: {} }, saved: false };
    // Clear visible judgments before hashing. Keep the editor and panel DOM intact.
    void refresh();
  }
  function onToggle() {
    if (!current()) return;
    if (loading) { desiredOpen = details.open; return; }
    if (details.open !== latest.state.open) void persist({ open: details.open });
  }
  details.addEventListener('toggle', onToggle); editor.addEventListener('input', onInput);
  renderStep(); void refresh();
  return {
    snapshot: () => store.snapshot(),
    dispose() {
      disposed = true; revision++;
      editor.removeEventListener('input', onInput); details.removeEventListener('toggle', onToggle); host.replaceChildren();
    },
  };
}
