const AUTH_ROOT = '/api/v1/auth/aisy';
const LINK_PATH = `${AUTH_ROOT}/link`;
const PASSWORD_REQUEST_TIMEOUT_MS = 6_000;
const LOGIN_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_]{2,31}$/u;
const LINK_LABEL = 'Привязать логин Aisy';
const LINKED_LABEL = 'Вход по логину Aisy подключён';

const MODES = {
  login: { title: 'Вход в Aisy', intro: 'Введите логин и пароль Aisy.', submit: 'Войти', switch: 'Создать аккаунт Aisy' },
  register: { title: 'Новый аккаунт Aisy', intro: 'Если у вас уже есть учебные работы, войдите привычным способом и привяжите логин в профиле.', submit: 'Зарегистрироваться', switch: 'Уже есть логин Aisy' },
  link: { title: LINK_LABEL, intro: 'Задайте новый логин и пароль для этого учебного аккаунта. Работы, прогресс и доступ сохранятся.', submit: 'Привязать' },
};

const ERRORS = {
  AISY_INPUT_INVALID: 'Проверьте правила для логина и пароля.',
  AISY_INVALID_CREDENTIALS: 'Проверьте логин и пароль и попробуйте ещё раз.',
  AISY_LOGIN_UNAVAILABLE: 'Логин уже занят. Выберите другой или, если он ваш, войдите в свой аккаунт.',
  AISY_ALREADY_LINKED: 'Для этого аккаунта уже подключён логин Aisy.',
  AISY_RECENT_LOGIN_REQUIRED: 'Войдите снова в этот аккаунт прежним способом и сразу привяжите логин.',
  AISY_AUTH_UNAVAILABLE: 'Вход по логину Aisy временно недоступен. Попробуйте позже.',
  OWNER_CHANGED: 'Аккаунт изменился. Откройте настройки заново.',
  REQUEST_TIMEOUT: 'Сервер долго не отвечает. Попробуйте ещё раз.',
};

const linkEntries = new WeakMap();
let formController;

function sameAuthority(expected, current) {
  return Boolean(expected && current && expected.username === current.username && expected.generation === current.generation);
}

function errorCopy(error) {
  if (Object.hasOwn(ERRORS, error?.code)) return ERRORS[error.code];
  if (error?.status === 401) return 'Сессия завершилась. Войдите снова.';
  if (error?.status === 429 || error?.code === 'RATE_LIMITED') return 'Слишком много попыток. Попробуйте позже.';
  return 'Не удалось подтвердить действие. Проверьте сеть и попробуйте ещё раз.';
}

function createDialog(dialog) {
  const field = (id) => dialog.querySelector(`#aisy_password_${id}`);
  const form = field('form');
  const login = field('login');
  const password = field('value');
  const repeat = field('repeat');
  const status = field('status');
  const submit = field('submit');
  const closeButton = field('close');
  const switchButton = field('switch');
  const fields = field('fields');
  let action = null;

  function notice(message = '', kind = '') {
    status.dataset.kind = kind;
    status.textContent = message;
  }

  function clearPasswords() {
    password.value = '';
    repeat.value = '';
  }

  function setMode(mode) {
    action.mode = mode;
    const copy = MODES[mode];
    const confirmation = mode !== 'login';
    clearPasswords();
    for (const input of [login, password, repeat]) input.removeAttribute('aria-invalid');
    field('title').textContent = copy.title;
    field('intro').textContent = copy.intro;
    fields.hidden = false;
    field('repeat_field').hidden = !confirmation;
    repeat.required = confirmation;
    password.autocomplete = confirmation ? 'new-password' : 'current-password';
    for (const [input, id] of [[login, 'aisy_login_hint'], [password, 'aisy_password_hint']]) {
      dialog.querySelector(`#${id}`).hidden = !confirmation;
      if (confirmation) input.setAttribute('aria-describedby', id);
      else input.removeAttribute('aria-describedby');
    }
    submit.hidden = false;
    submit.textContent = copy.submit;
    closeButton.textContent = 'Отмена';
    switchButton.hidden = !copy.switch;
    switchButton.textContent = copy.switch || '';
    notice();
  }

  function setPending(pending) {
    action.pending = pending;
    for (const control of [submit, switchButton]) control.disabled = pending;
    closeButton.disabled = pending && !action.cancellable;
    for (const input of [login, password, repeat]) input.readOnly = pending;
  }

  function close() {
    if (!action) return;
    const { trigger, request, onClose } = action;
    setPending(false);
    action = null;
    request?.abort();
    login.value = '';
    clearPasswords();
    notice();
    if (dialog.open) dialog.close();
    onClose?.();
    if (trigger?.isConnected && !trigger.disabled && !trigger.hidden) trigger.focus();
    else trigger?.parentElement?.querySelector('button:not([disabled]):not([hidden])')?.focus();
  }

  function open(trigger, options) {
    if (dialog.open) return false;
    action = { trigger, ...options };
    login.value = '';
    setMode(options.mode);
    setPending(false);
    dialog.showModal();
    login.focus();
    return true;
  }

  function invalid(input, message) {
    input.setAttribute('aria-invalid', 'true');
    notice(message, 'error');
    input.focus();
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!action || action.pending || action.finished) return;
    const invocation = action;
    const { mode, send, onComplete } = invocation;
    if (invocation.current?.() === false) { close(); return; }
    const username = login.value.trim();
    if (!LOGIN_PATTERN.test(username)) return invalid(login, 'Введите от 3 до 32 латинских букв, цифр или знаков подчёркивания. Начните с буквы или цифры.');
    const length = Array.from(password.value).length;
    if (length < 12 || length > 128) return invalid(password, 'Введите пароль от 12 до 128 символов.');
    if (mode !== 'login' && password.value !== repeat.value) {
      clearPasswords();
      return invalid(password, 'Пароли не совпадают. Введите их ещё раз.');
    }
    setPending(true);
    notice(mode === 'link' ? 'Подтверждаем привязку…' : 'Подтверждаем вход…');
    const request = invocation.cancellable ? new AbortController() : null;
    invocation.request = request;
    const timer = request ? setTimeout(() => {
      request.abort(Object.assign(new Error('REQUEST_TIMEOUT'), { code: 'REQUEST_TIMEOUT' }));
    }, PASSWORD_REQUEST_TIMEOUT_MS) : null;
    try {
      const response = send(mode, username, password.value, request?.signal);
      clearPasswords();
      await response;
      request?.signal.throwIfAborted();
      if (action !== invocation) return;
      if (invocation.current?.() === false) { close(); return; }
      if (mode === 'link') {
        setPending(false);
        invocation.finished = true;
        clearPasswords();
        login.value = '';
        fields.hidden = true;
        submit.hidden = true;
        closeButton.textContent = 'Готово';
        notice('Логин Aisy привязан. Теперь по нему можно войти в этот аккаунт.', 'success');
        closeButton.focus();
        onComplete?.();
      } else {
        close();
        onComplete?.();
      }
    } catch (error) {
      if (action !== invocation) return;
      if (invocation.current?.() === false) { close(); return; }
      const failure = request?.signal.reason ?? error;
      setPending(false);
      clearPasswords();
      notice(errorCopy(failure), 'error');
      if (failure?.code !== 'AISY_RECENT_LOGIN_REQUIRED') password.focus();
      else closeButton.focus();
    } finally {
      if (timer !== null) clearTimeout(timer);
      invocation.request = null;
    }
  });
  for (const input of [login, password, repeat]) {
    input.addEventListener('input', () => input.removeAttribute('aria-invalid'));
  }
  switchButton.addEventListener('click', () => {
    if (!action || action.pending) return;
    setMode(action.mode === 'login' ? 'register' : 'login');
    login.focus();
  });
  closeButton.addEventListener('click', close);
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    if (!action?.pending || action.cancellable) close();
  });
  return { open, dismiss: (matches) => { if (action && matches(action)) close(); } };
}

function controller() {
  if (formController) return formController;
  const dialog = document.getElementById('aisy_password_dialog');
  if (dialog) formController = createDialog(dialog);
  return formController;
}

export function openAisyPasswordSignIn(trigger, androidLogin = null, onClose) {
  return controller()?.open(trigger, {
    mode: 'login',
    cancellable: !androidLogin,
    onClose,
    send: async (mode, login, password, signal) => {
      if (androidLogin) return androidLogin.passwordAuth(mode, login, password);
      const result = await EasyBoostApi.post(`${AUTH_ROOT}/${mode}`, { login, password }, {}, { signal });
      if (result?.authenticated !== true) throw new Error('AISY_SESSION_UNCONFIRMED');
    },
    onComplete: () => { if (!androidLogin) void window.checkSub?.(); },
  }) === true;
}

export function dismissAisyPasswordSignIn() {
  formController?.dismiss(({ mode }) => mode !== 'link');
}

function renderLinkEntry(button, { enabled = false, linked = false } = {}) {
  button.hidden = !enabled;
  button.disabled = !enabled || linked;
  const label = button.querySelector('[data-aisy-password-link-label]') || button;
  label.textContent = linked ? LINKED_LABEL : LINK_LABEL;
}

export function clearAisyPasswordLink(button) {
  if (!button) return;
  linkEntries.delete(button);
  formController?.dismiss(({ trigger }) => trigger === button);
  renderLinkEntry(button);
}

export async function refreshAisyPasswordLink(button, currentBinding) {
  if (!button) return;
  const authority = currentBinding();
  if (!authority) { clearAisyPasswordLink(button); return; }
  const prior = linkEntries.get(button);
  if (!sameAuthority(prior?.authority, authority)) clearAisyPasswordLink(button);
  const entry = { authority, enabled: false, linked: false };
  linkEntries.set(button, entry);
  const current = () => button.isConnected && sameAuthority(authority, currentBinding());
  const headers = { 'X-EasyBoost-Expected-Owner': authority.username };
  button.onclick = () => {
    if (!entry.enabled || entry.linked || !current()) return;
    controller()?.open(button, {
      mode: 'link',
      cancellable: true,
      current,
      send: async (_mode, login, password, signal) => {
        const result = await EasyBoostApi.post(LINK_PATH, { login, password }, headers, { signal });
        if (result?.linked !== true || EasyBoostApi.responseOwner(result) !== authority.username) {
          throw Object.assign(new Error('OWNER_CHANGED'), { code: 'OWNER_CHANGED' });
        }
      },
      onComplete: () => {
        if (!current()) return;
        const latest = linkEntries.get(button);
        if (!sameAuthority(authority, latest?.authority)) return;
        latest.enabled = true;
        latest.linked = true;
        renderLinkEntry(button, latest);
      },
    });
  };
  try {
    const state = await EasyBoostApi.get(LINK_PATH, { headers });
    if (linkEntries.get(button) !== entry || !current()) return;
    entry.enabled = state?.enabled === true && EasyBoostApi.responseOwner(state) === authority.username;
    entry.linked ||= state?.linked === true;
    renderLinkEntry(button, entry);
  } catch {
    if (linkEntries.get(button) === entry && current()) renderLinkEntry(button);
  }
}
