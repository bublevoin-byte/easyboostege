import {
  apiCanUseOfflineFallback, apiGet, apiIsAuthorityFailure, apiMessage, apiResponseOwner,
  currentEgeMockOwnerBinding, invalidateLearningAuthority, registerAuthorityReset,
} from '../app.js';
import {
  EGE_MOCK_PUBLIC_FORM_FINGERPRINT,
  EGE_MOCK_PUBLIC_FORM_ID,
  EGE_MOCK_PUBLIC_FORM_REVISION,
} from '../ege-mock-catalog-contract.js';
import { egeMockLocalContinuation } from '../ege-mock-written-continuation.js';
import { projectEgeHub } from '../modules/ege-hub.js';
import { cur, nav, registerRouteHook } from '../router.js';
import { setIllustration } from '../aisy-illustrations.js';

const ICON_PATHS = Object.freeze({
  headphones: ['M4 14v-2a8 8 0 0 1 16 0v2', 'M4 14h3v6H5a2 2 0 0 1-2-2v-2a2 2 0 0 1 1-2ZM20 14h-3v6h2a2 2 0 0 0 2-2v-2a2 2 0 0 0-1-2Z'],
  reading: ['M4 5.5h5a3 3 0 0 1 3 3V20H7a3 3 0 0 0-3 3V5.5Z', 'M20 5.5h-5a3 3 0 0 0-3 3V20h5a3 3 0 0 1 3 3V5.5Z'],
  grammar: ['M6 4h12v16H6z', 'M9 8h6M9 12h4M9 16h6'],
  pen: ['m4 20 4.5-1 10-10a2.1 2.1 0 0 0-3-3l-10 10L4 20Z', 'm13.5 8.5 3 3'],
  microphone: ['M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z', 'M5 11v1a7 7 0 0 0 14 0v-1M12 19v3M8 22h8'],
});

let loadRevision = 0;
let pendingMockNavigation = null;

function ownerKey(owner) { return owner ? `${owner.username}\u0000${owner.generation}` : ''; }

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '24');
  svg.setAttribute('height', '24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  (ICON_PATHS[name] || []).forEach((data) => {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', data);
    svg.appendChild(path);
  });
  return svg;
}

function localContinuation(owner) {
  if (!owner) return null;
  return egeMockLocalContinuation(localStorage, owner, {
    identity: `${EGE_MOCK_PUBLIC_FORM_ID}@${EGE_MOCK_PUBLIC_FORM_REVISION}`,
    fingerprint: EGE_MOCK_PUBLIC_FORM_FINGERPRINT,
  });
}

function strictMockIntentStillCurrent({ revision, owner }) {
  return Boolean(owner) && cur() === 'aisy-ege' && loadRevision === revision
    && document.body.dataset.learningAccess === 'active'
    && ownerKey(currentEgeMockOwnerBinding()) === ownerKey(owner);
}

function responseOwned(payload, owner) {
  return apiResponseOwner(payload) === owner?.username;
}

function button(label, className, action, disabled = false) {
  const control = document.createElement('button');
  control.type = 'button';
  control.className = className;
  control.textContent = label;
  control.disabled = disabled;
  control.addEventListener('click', action);
  return control;
}

async function openStrictMock(scope, kind, attemptId = '') {
  if (!strictMockIntentStillCurrent(scope)) return;
  let mockScreen;
  try {
    mockScreen = await import('./ege-mock.js');
  } catch {
    if (!strictMockIntentStillCurrent(scope)) return;
    const status = document.getElementById('ege-hub-state');
    if (!status) return;
    status.hidden = false;
    status.dataset.state = 'error';
    status.replaceChildren();
    const message = document.createElement('span');
    message.textContent = 'Не удалось открыть пробник. Проверьте соединение и повторите загрузку.';
    const retry = button(
      'Перезагрузить приложение', 'aisy-button aisy-button--secondary',
      () => window.location.reload(),
    );
    status.append(message, retry);
    return;
  }
  if (!strictMockIntentStillCurrent(scope)) return;
  const navigation = {};
  pendingMockNavigation = navigation;
  mockScreen.setEgeMockOpenIntent(kind === 'result' ? { kind, attemptId }
    : kind === 'start' ? { kind: 'start' } : null);
  nav('scr16', null, {
    beforeCommit: () => pendingMockNavigation === navigation && strictMockIntentStillCurrent(scope),
    onCancel() {
      if (pendingMockNavigation !== navigation) return;
      pendingMockNavigation = null;
      mockScreen.setEgeMockOpenIntent(null);
    },
  });
}

function openSection(section) {
  nav(section.screenId, (canCommit) => {
    if (!canCommit()) return;
    if (section.start && typeof window[section.start] === 'function') window[section.start]();
  });
}

function renderCurrent(current, scope) {
  const root = document.getElementById('ege-hub-current');
  if (!root) return;
  root.replaceChildren();
  root.hidden = !current;
  if (!current) return;
  const copy = document.createElement('div');
  const title = document.createElement('h2');
  title.textContent = current.title;
  const description = document.createElement('p');
  description.textContent = current.description;
  copy.append(title, description);
  const action = button(
    current.action.label,
    'aisy-button ege-hub__action',
    () => { void openStrictMock(scope, 'continue'); },
  );
  const art = document.createElement('div');
  art.className = 'secondary-art-host ege-hub__return-art';
  setIllustration(art, 'return-book', { size: 'small' });
  root.append(copy, art, action);
}

function renderFullMock(view, scope) {
  const root = document.getElementById('ege-hub-full-mock');
  if (!root) return;
  const description = root.querySelector('[data-ege-hub-full-description]');
  const rationale = root.querySelector('[data-ege-hub-rationale]');
  const assessment = root.querySelector('[data-ege-hub-assessment]');
  const reason = root.querySelector('[data-ege-hub-start-reason]');
  const action = root.querySelector('[data-ege-hub-start]');
  let art = root.querySelector('[data-ege-hub-art]');
  if (!art) {
    art = document.createElement('div');
    art.className = 'secondary-art-host ege-hub__entry-art';
    art.dataset.egeHubArt = 'true';
    root.insertBefore(art, action);
  }
  art.hidden = Boolean(view.current) || !view.network.online;
  if (!art.hidden) setIllustration(art, 'exam-ready', { size: 'section' });
  if (description) description.textContent = view.fullMock.description;
  if (rationale) rationale.textContent = view.fullMock.rationale;
  if (assessment) assessment.textContent = view.fullMock.assessment;
  if (reason) {
    reason.textContent = view.fullMock.action.reason;
    reason.hidden = !view.fullMock.action.reason;
  }
  if (action) {
    action.textContent = view.fullMock.action.label;
    action.disabled = view.fullMock.action.disabled;
    action.onclick = () => { void openStrictMock(scope, 'start'); };
    action.className = view.current
      ? 'aisy-button aisy-button--secondary ege-hub__action' : 'aisy-button ege-hub__action';
  }
}

function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).format(date)
    : '';
}

function resultCard(result, scope, { latest = false } = {}) {
  const item = document.createElement('li');
  item.className = 'ege-hub-result';
  const copy = document.createElement('div');
  const heading = document.createElement(latest ? 'h2' : 'h3');
  heading.textContent = latest ? result.title : result.label;
  const summary = document.createElement('p');
  summary.textContent = `${result.label}${result.baseline ? ' · исходная диагностика' : ''}`;
  const meta = document.createElement('p');
  meta.className = 'ege-hub-result__meta';
  meta.textContent = [result.score, formatDate(result.completedAt)].filter(Boolean).join(' · ');
  copy.append(heading, summary, meta);
  const action = button(
    latest ? result.action.label : 'Открыть',
    'aisy-button aisy-button--secondary ege-hub__action',
    () => { void openStrictMock(scope, 'result', result.attemptId); },
    latest ? result.action.disabled : navigator.onLine === false,
  );
  action.setAttribute('aria-label', `Открыть результат: ${result.label}`);
  item.append(copy, action);
  if (latest) {
    const art = document.createElement('div');
    art.className = 'secondary-art-host ege-hub__history-art';
    setIllustration(art, 'progress-folder', { size: 'small' });
    copy.appendChild(art);
  }
  return item;
}

function renderResults(view, scope) {
  const latest = view?.latestResult;
  const latestRoot = document.getElementById('ege-hub-latest');
  if (latestRoot) {
    latestRoot.hidden = !latest;
    latestRoot.replaceChildren(...(latest ? [resultCard(latest, scope, { latest: true })] : []));
  }
  const history = view?.history || [];
  const historyRoot = document.getElementById('ege-hub-history');
  const historyList = document.getElementById('ege-hub-history-list');
  const historyEmpty = document.getElementById('ege-hub-history-empty');
  if (!historyRoot || !historyList || !historyEmpty) return;
  historyList.replaceChildren(...history.map((entry) => resultCard(entry, scope)));
  historyRoot.hidden = !view?.network.online;
  historyEmpty.hidden = history.length > 0;
}

function clearPrivateCards() {
  renderCurrent(null);
  renderResults(null);
  const start = document.querySelector('[data-ege-hub-start]');
  if (start) {
    start.disabled = true;
    start.onclick = null;
  }
  const reason = document.querySelector('[data-ege-hub-start-reason]');
  if (reason) reason.hidden = true;
}

function clearHubAuthority() {
  loadRevision += 1;
  clearPrivateCards();
}

function renderSections(view) {
  const root = document.getElementById('ege-hub-sections');
  if (!root) return;
  root.replaceChildren(...view.sections.map((section) => {
    const item = document.createElement('li');
    item.className = 'ege-hub-section';
    const mark = document.createElement('span');
    mark.className = 'ege-hub-section__icon';
    mark.appendChild(icon(section.icon));
    const copy = document.createElement('div');
    const heading = document.createElement('h3');
    heading.textContent = section.label;
    const range = document.createElement('p');
    range.textContent = section.range;
    copy.append(heading, range);
    const action = button(
      'Открыть', 'aisy-button aisy-button--secondary ege-hub__action', () => openSection(section),
    );
    action.setAttribute('aria-label', `Открыть раздел: ${section.label}`);
    item.append(mark, copy, action);
    return item;
  }));
}

function renderEgeHub(view, scope) {
  const status = document.getElementById('ege-hub-state');
  if (status) {
    delete status.dataset.state;
    status.hidden = !view.network.label;
    status.textContent = view.network.label;
  }
  renderCurrent(view.current, scope);
  renderFullMock(view, scope);
  renderResults(view, scope);
  renderSections(view);
}

function renderLoadError(error) {
  const status = document.getElementById('ege-hub-state');
  if (!status) return;
  status.hidden = false;
  status.dataset.state = 'error';
  status.replaceChildren();
  const message = document.createElement('span');
  message.textContent = apiMessage(error, 'request');
  const retry = button('Повторить', 'aisy-button aisy-button--secondary', () => { void loadEgeHub(); });
  status.append(message, retry);
}

function renderUnavailableHub(error, scope, saved = null) {
  renderEgeHub(projectEgeHub({ localContinuation: saved, online: false }), scope);
  const reason = document.querySelector('[data-ege-hub-start-reason]');
  if (reason) {
    reason.hidden = false;
    reason.textContent = 'Новую попытку нельзя начать, пока текущее состояние не подтверждено.';
  }
  renderLoadError(error);
}

async function loadEgeHub() {
  const owner = currentEgeMockOwnerBinding();
  const scope = { revision: ++loadRevision, owner };
  clearPrivateCards();
  const loading = document.getElementById('ege-hub-state');
  if (loading) {
    loading.hidden = false;
    loading.dataset.state = 'loading';
    loading.textContent = navigator.onLine === false ? 'Проверяем сохранённую попытку…' : 'Проверяем попытки и результаты…';
  }
  if (!owner) {
    renderUnavailableHub({ message: 'Сессия ученика не подтверждена. Войдите снова.', status: 401 }, scope);
    return;
  }
  const saved = localContinuation(owner);
  if (navigator.onLine === false) {
    renderEgeHub(projectEgeHub({ localContinuation: saved, online: false }), scope);
    return;
  }
  const headers = { 'X-EasyBoost-Expected-Owner': owner.username,
    'X-EasyBoost-Speaking-Feedback': 'text-estimate-v1' };
  try {
    const [current, history] = await Promise.all([
      apiGet('/api/v1/ege-mocks/attempts/current', { headers }),
      apiGet('/api/v1/ege-mocks/attempts/history', { headers }),
    ]);
    if (!strictMockIntentStillCurrent(scope)) return;
    if (!responseOwned(current, owner) || !responseOwned(history, owner)) {
      throw Object.assign(new Error('OWNER_CHANGED'), { code: 'OWNER_CHANGED', status: 409 });
    }
    renderEgeHub(projectEgeHub({
      currentAttempt: current.attempt,
      history,
      localContinuation: saved,
      online: true,
    }), scope);
  } catch (error) {
    if (!strictMockIntentStillCurrent(scope)) return;
    if (apiIsAuthorityFailure(error)) {
      await invalidateLearningAuthority({ owner: owner.username, ownerGeneration: owner.generation });
      return;
    }
    renderUnavailableHub(error, scope, apiCanUseOfflineFallback(error) ? saved : null);
  }
}

registerRouteHook((id, previous) => {
  if (id === 'aisy-ege') void loadEgeHub();
  else if (previous === 'aisy-ege') clearHubAuthority();
});
registerAuthorityReset(clearHubAuthority);
window.addEventListener('online', () => { if (cur() === 'aisy-ege') void loadEgeHub(); });
window.addEventListener('offline', () => { if (cur() === 'aisy-ege') void loadEgeHub(); });

export { loadEgeHub, openSection, openStrictMock, renderEgeHub };
