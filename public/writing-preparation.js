/* A bounded assisted plan. It never evaluates a letter or records mastery. */
export const PREPARATION_TASK_ID = 'builtin:writing_37:emily-new-flat';
const VERSION = 'writing-preparation-v1';
const PREFIX = 'easyboost.writing-preparation.v1:';
const MAX_LENGTH = 1000;
const QUESTIONS = [
  ['Have you ever changed schools?', 'Ответь, приходилось ли тебе менять школу. Можно коротко уточнить свой ответ.'],
  ['How do you usually make new friends?', 'Расскажи, как ты обычно заводишь новых друзей.'],
  ['What do you like most about your school?', 'Назови, что тебе больше всего нравится в своей школе.'],
];
const EXAMPLES = [
  { question: 'Какой вопрос поможет узнать новое о квартире?',
    choices: ['When did you move to your new flat?', 'How many rooms are there in your new flat?'],
    explanation: 'Emily уже написала: “We moved to a new flat last month”. О количестве комнат она ещё не рассказала.' },
  { question: 'Какой вопрос соответствует теме задания?',
    choices: ['Do you like your new school?', 'What do you like most about your new flat?'],
    explanation: 'В задании указана тема “her new flat”. Вопрос о квартире ей соответствует. Вопрос о школе относится к другой теме, хотя ответа на него тоже ещё нет.' },
];
const fresh = () => ({ version: VERSION, taskId: PREPARATION_TASK_ID, step: 0, open: false,
  answers: ['', '', ''], questions: ['', '', ''], choices: [null, null] });
const threeTexts = (value) => Array.isArray(value) && value.length === 3
  && value.every((text) => typeof text === 'string' && text.length <= MAX_LENGTH);
export function validPreparation(value) {
  return Boolean(value && value.version === VERSION && value.taskId === PREPARATION_TASK_ID
    && Number.isInteger(value.step) && value.step >= 0 && value.step <= 3
    && typeof value.open === 'boolean' && threeTexts(value.answers) && threeTexts(value.questions)
    && Array.isArray(value.choices) && value.choices.length === 2
    && value.choices.every((choice) => choice === null || choice === 0 || choice === 1)
    && Object.keys(value).every((key) => ['version', 'taskId', 'step', 'open', 'answers', 'questions', 'choices'].includes(key)));
}
export function preparationStorageKey(authority) {
  return typeof authority?.username === 'string' && authority.username.length > 0
    && Number.isSafeInteger(authority.generation) && authority.generation >= 0
    ? PREFIX + encodeURIComponent(authority.username) + ':' + authority.generation : null;
}
export function createPreparationStore({ storage, authority, isCurrent,
  withLock = (operation) => globalThis.EasyBoostOwnerIncarnation?.withOwnerLock(authority?.username, operation),
  saveTimeoutMs = 5000 }) {
  const key = preparationStorageKey(authority);
  let state = fresh(), saved = true;
  const pending = [];
  const current = () => Boolean(key) && isCurrent() === true;
  function read() {
    if (!current()) return null;
    try {
      const encoded = storage.getItem(key), parsed = encoded === null ? fresh() : JSON.parse(encoded);
      if (!validPreparation(parsed)) throw new Error('INVALID_PREPARATION');
      state = parsed; saved = true;
    } catch { saved = false; }
    return snapshot();
  }
  function snapshot() { return { state: structuredClone(state), saved }; }
  function update(change) {
    if (!current()) return null;
    const next = { ...state, ...change };
    if (!validPreparation(next)) return null;
    const patch = {};
    for (const [name, value] of Object.entries(change)) {
      if (['answers', 'questions', 'choices'].includes(name)) {
        const fields = {};
        value.forEach((text, index) => { if (text !== state[name][index]) fields[index] = text; });
        if (Object.keys(fields).length) patch[name] = fields;
      } else if (['step', 'open'].includes(name)) patch[name] = value;
    }
    pending.push(patch);
    state = structuredClone(next);
    saved = false;
    let expired = false, timer;
    const write = () => {
      if (expired || !current()) throw new Error('STALE_PREPARATION');
      const previous = storage.getItem(key), merged = previous === null ? fresh() : JSON.parse(previous);
      if (!validPreparation(merged)) throw new Error('INVALID_PREPARATION');
      for (const changes of pending) for (const [name, value] of Object.entries(changes)) {
        if (['answers', 'questions', 'choices'].includes(name)) {
          for (const [index, text] of Object.entries(value)) merged[name][index] = text;
        } else merged[name] = value;
      }
      const encoded = JSON.stringify(merged);
      storage.setItem(key, encoded);
      if (!current()) {
        if (storage.getItem(key) === encoded) storage.removeItem(key);
        throw new Error('STALE_PREPARATION');
      }
      if (storage.getItem(key) !== encoded) throw new Error('PREPARATION_WRITE_FAILED');
      state = merged; pending.length = 0; saved = true;
    };
    return Promise.race([
      Promise.resolve().then(() => withLock(write)).then(() => { if (!saved) throw new Error('PREPARATION_LOCK_UNAVAILABLE'); }),
      new Promise((_, reject) => { timer = setTimeout(() => { expired = true; reject(new Error('PREPARATION_SAVE_TIMEOUT')); }, saveTimeoutMs); }),
    ]).catch(() => { saved = false; }).finally(() => { clearTimeout(timer); }).then(snapshot);
  }
  read();
  return { key, read, update, snapshot };
}

function element(document, tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

export function mountWritingPreparation({ host, authority, isCurrent, onWrite,
  storage = globalThis.localStorage }) {
  const document = host.ownerDocument;
  const store = createPreparationStore({ storage, authority, isCurrent });
  let disposed = false, latest = store.snapshot(), saving = false;
  const current = () => !disposed && isCurrent() === true;
  async function update(change) {
    if (!current()) return false;
    const pending = store.update(change);
    if (!pending) return false;
    latest = store.snapshot(); saving = true;
    const pendingStatus = host.querySelector('[data-preparation-save]');
    if (pendingStatus) { pendingStatus.textContent = 'Сохраняем план на этом устройстве…'; pendingStatus.setAttribute('role', 'status'); }
    const next = await pending;
    if (!current()) return false;
    saving = false;
    latest = next;
    const status = host.querySelector('[data-preparation-save]');
    if (status) {
      status.textContent = latest.saved ? 'План сохранён на этом устройстве.'
        : 'Не удалось сохранить план на этом устройстве. Не закрывай страницу; попробуй сохранить ещё раз.';
      status.setAttribute('role', latest.saved ? 'status' : 'alert');
    }
    const retry = host.querySelector('[data-preparation-retry]');
    if (retry) retry.hidden = latest.saved;
    return latest.saved;
  }
  function render({ focus = false } = {}) {
    if (!current()) return;
    host.replaceChildren();
    const state = latest.state;
    const details = element(document, 'details', 'writing-preparation');
    details.open = state.open;
    const summary = element(document, 'summary', '', 'Подготовить письмо по шагам');
    summary.addEventListener('click', () => { if (current() && details.isConnected) update({ open: !details.open }); });
    details.append(summary);
    details.addEventListener('toggle', () => {
      if (current() && details.isConnected && latest.state.open !== details.open) update({ open: details.open });
    });
    const panel = element(document, 'div', 'writing-preparation__body');
    panel.append(element(document, 'p', 'writing-section-label', `Шаг ${state.step + 1} из 4 · тренировка с подсказками`));
    const headings = ['Ответь на три вопроса Emily', 'Выбери вопросы о новой информации', 'Напиши три своих вопроса', 'Напиши письмо целиком'];
    const heading = element(document, 'h3', '', headings[state.step]);
    heading.tabIndex = -1; panel.append(heading);
    panel.append(element(document, 'p', '', 'План сохраняется на этом устройстве и в этом аккаунте. Подсказки помогают подготовиться; заполнение плана не подтверждает правильность английского или экзаменационный балл.'));
    const saved = element(document, 'p', 'writing-preparation__status');
    saved.dataset.preparationSave = ''; saved.setAttribute('aria-live', 'polite'); panel.append(saved);
    const action = (label, callback, secondary = false) => {
      const button = element(document, 'button', `aisy-button ${secondary ? 'aisy-button--secondary' : 'aisy-button--primary'}`, label);
      button.type = 'button'; button.addEventListener('click', () => { if (current()) callback(); });
      panel.append(button); return button;
    };
    const retry = action('Повторить сохранение плана', () => update({}), true);
    retry.dataset.preparationRetry = '';
    async function advance(step) { if (await update({ step, open: true })) render({ focus: true }); }
    function fields(name, labels) {
      const form = element(document, 'form', 'writing-preparation__fields');
      labels.forEach(([label, hint], index) => {
        const field = element(document, 'div', 'writing-preparation__field');
        const id = `writing_preparation_${name}_${index}`;
        const caption = element(document, 'label', '', label); caption.htmlFor = id;
        const input = element(document, 'textarea'); input.id = id; input.rows = 3;
        input.maxLength = MAX_LENGTH; input.required = true; input.value = state[name][index];
        input.setAttribute('aria-describedby', id + '_hint');
        const help = element(document, 'p', '', hint); help.id = id + '_hint';
        input.addEventListener('input', () => {
          if (!current()) return;
          const values = [...latest.state[name]]; values[index] = input.value; update({ [name]: values });
        });
        field.append(caption, help, input); form.append(field);
      });
      const button = element(document, 'button', 'aisy-button aisy-button--primary', name === 'answers' ? 'Дальше: вопросы о квартире' : 'Сохранить план и перейти к письму');
      button.type = 'submit'; form.append(button);
      form.addEventListener('submit', (event) => {
        event.preventDefault(); if (!current()) return;
        const inputs = [...form.querySelectorAll('textarea')];
        const empty = inputs.find((input) => !input.value.trim());
        if (empty) { empty.setCustomValidity('Добавь свой вариант. Его правильность здесь автоматически не оценивается.'); empty.reportValidity(); empty.setCustomValidity(''); empty.focus(); return; }
        advance(name === 'answers' ? 1 : 3);
      });
      panel.append(form);
    }
    if (state.step === 0) {
      panel.append(element(document, 'p', '', 'Набросай ответы на английском своими словами. Позже используешь их в письме.'));
      fields('answers', QUESTIONS);
    } else if (state.step === 1) {
      panel.append(element(document, 'p', '', 'Emily уже сообщила о переезде в прошлом месяце и смене школы. Твои три вопроса должны касаться её новой квартиры. Разберём два примера.'));
      EXAMPLES.forEach((example, index) => {
        const group = element(document, 'fieldset', 'writing-preparation__example');
        group.append(element(document, 'legend', '', example.question));
        example.choices.forEach((text, choice) => {
          const label = element(document, 'label', 'writing-preparation__choice');
          const input = element(document, 'input'); input.type = 'radio'; input.name = `preparation_example_${index}`;
          input.value = String(choice); input.checked = state.choices[index] === choice;
          input.addEventListener('change', () => {
            if (!current()) return;
            const values = [...latest.state.choices]; values[index] = choice;
            update({ choices: values }); render();
            host.querySelector(`input[name="preparation_example_${index}"][value="${choice}"]`)?.focus();
          });
          label.append(input, element(document, 'span', '', text)); group.append(label);
        });
        if (state.choices[index] !== null) {
          const feedback = element(document, 'p', 'writing-guide', `${state.choices[index] === 1 ? 'Этот вопрос подходит.' : 'Выбери другой вопрос.'} ${example.explanation}`);
          feedback.setAttribute('role', 'status'); group.append(feedback);
        }
        panel.append(group);
      });
      const next = action('Дальше: мои три вопроса', () => advance(2));
      next.disabled = !state.choices.every((choice) => choice === 1);
    } else if (state.step === 2) {
      panel.append(element(document, 'p', '', 'Напиши три разных вопроса на английском. Проверь, что каждый касается новой квартиры и помогает узнать то, чего Emily ещё не рассказала. Свободные формулировки здесь сохраняются без автоматической оценки.'));
      fields('questions', [1, 2, 3].map((number) => [`Вопрос ${number} о новой квартире`, 'Можно использовать разобранный пример или написать свой вариант. Это работа с подсказками.']));
    } else {
      panel.append(element(document, 'p', '', 'Соедини свои ответы и вопросы в письмо: приветствие, благодарность, ответы, вопросы, завершение и подпись. Ориентируйся на 100–140 слов. Твой существующий черновик остаётся на месте.'));
      const plan = element(document, 'div', 'writing-preparation__plan');
      [['Мои ответы', state.answers], ['Мои вопросы о квартире', state.questions]].forEach(([title, values]) => {
        plan.append(element(document, 'h4', '', title)); const list = element(document, 'ol');
        values.forEach((value) => list.append(element(document, 'li', '', value))); plan.append(list);
      });
      panel.append(plan);
      action('Перейти к черновику', async () => { if (await update({ open: true })) onWrite(); });
      panel.append(element(document, 'p', '', 'План можно открыть рядом с черновиком. Балл и разбор появятся только после отдельной проверки письма; её запускаешь ты.'));
    }
    if (state.step > 0) action('Назад к предыдущему шагу', () => advance(state.step - 1), true);
    details.append(panel); host.append(details);
    // Show the current save state without attempting another write during rendering.
    saved.textContent = saving ? 'Сохраняем план на этом устройстве…' : latest.saved ? 'План сохранён на этом устройстве.'
      : 'Не удалось сохранить план на этом устройстве. Не закрывай страницу; попробуй сохранить ещё раз.';
    saved.setAttribute('role', saving || latest.saved ? 'status' : 'alert'); retry.hidden = saving || latest.saved;
    if (focus) heading.focus({ preventScroll: true });
  }
  render();
  return { dispose() { disposed = true; host.replaceChildren(); }, snapshot: () => store.snapshot() };
}
