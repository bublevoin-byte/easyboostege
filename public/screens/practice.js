import { readAdaptiveOverviewCacheSnapshot } from '../adaptive-overview-cache.js';
import { setIllustration } from '../aisy-illustrations.js';
import '../modules/reading.js';
import { S, apiMessage, currentOwnerBinding, readingModule, verifyLearningAccessForLaunch } from '../app.js';
import { projectPractice } from '../modules/practice.js';
import { cur, nav, registerRouteHook } from '../router.js';

const ICON_PATHS = Object.freeze({
  cards: ['M5 4h12a2 2 0 0 1 2 2v12H7a2 2 0 0 1-2-2V4Z', 'M9 8h6M9 12h6', 'M3 8v10a2 2 0 0 0 2 2h10'],
  grammar: ['M6 4h12v16H6z', 'M9 8h6M9 12h4M9 16h6'],
  reading: ['M4 5.5h5a3 3 0 0 1 3 3V20H7a3 3 0 0 0-3 3V5.5Z', 'M20 5.5h-5a3 3 0 0 0-3 3V20h5a3 3 0 0 1 3 3V5.5Z'],
  headphones: ['M4 14v-2a8 8 0 0 1 16 0v2', 'M4 14h3v6H5a2 2 0 0 1-2-2v-2a2 2 0 0 1 1-2ZM20 14h-3v6h2a2 2 0 0 0 2-2v-2a2 2 0 0 0-1-2Z'],
  pen: ['m4 20 4.5-1 10-10a2.1 2.1 0 0 0-3-3l-10 10L4 20Z', 'm13.5 8.5 3 3'],
  microphone: ['M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z', 'M5 11v1a7 7 0 0 0 14 0v-1M12 19v3M8 22h8'],
});
let readingCatalog = null;
let readingCatalogRequest = null;
let diagnosticOpening = false;
const SKILL_SUMMARIES = Object.freeze({
  vocabulary: 'Карточки и повторение', grammar: 'Темы и формы слов', reading: 'Заголовки, пропуски, детали',
  listening: 'Слушать и понимать', writing: 'Личное письмо и проект', speaking: 'Чтение, вопросы и монолог',
});

function practiceArt(className, scene, size = 'section') {
  const host = document.createElement('div');
  host.className = className;
  host.setAttribute('aria-hidden', 'true');
  setIllustration(host, scene, { size, eager: scene === 'choose' });
  return host;
}

function mountPracticeComposition() {
  const header = document.querySelector('#aisy-practice .practice__header');
  if (!header || header.dataset.composition === 'page-edge') return;
  header.dataset.composition = 'page-edge';
  header.querySelector('.practice__eyebrow')?.remove();
  header.appendChild(practiceArt('practice__overview-art', 'choose'));
  const exam = document.querySelector('#aisy-practice .practice-exam');
  if (exam) {
    const copy = document.createElement('div');
    copy.className = 'practice-exam__copy';
    const eyebrow = exam.querySelector('.practice-exam__eyebrow');
    const title = exam.querySelector('h2');
    if (eyebrow && title) {
      eyebrow.className = 'practice-exam__scope';
      title.after(eyebrow);
    }
    copy.append(...exam.childNodes);
    exam.append(copy, practiceArt('practice-exam__art', 'exam-ready'));
  }
  const skills = document.getElementById('practice-skills');
  const sectionHeading = document.querySelector('#aisy-practice .practice__section-heading');
  if (skills && sectionHeading) {
    const catalog = document.createElement('section');
    catalog.className = 'practice-catalog';
    catalog.setAttribute('aria-label', 'Практика по разделам');
    sectionHeading.before(catalog);
    catalog.append(sectionHeading, skills);
  }
  const network = document.getElementById('practice-network-state');
  if (network) {
    const status = document.createElement('div');
    status.className = 'practice-network';
    network.before(status);
    status.append(network, practiceArt('practice-network__art', 'recovery', 'small'));
    status.hidden = navigator.onLine !== false;
  }
}

function ensureReadingDraftCatalog() {
  if (!S?.readingPilotDraft || readingCatalog || readingCatalogRequest) return;
  readingCatalogRequest = readingModule.loadPilotCatalog()
    .then((catalog) => {
      readingCatalog = catalog;
      readingCatalogRequest = null;
      if (cur() === 'aisy-practice') renderPractice();
    })
    .catch(() => { readingCatalogRequest = null; });
}

function skillIcon(name) {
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

function cachedPlanFocus() {
  const owner = currentOwnerBinding();
  if (!owner) return null;
  const snapshot = readAdaptiveOverviewCacheSnapshot(localStorage, owner.username, Date.now(), owner.generation);
  const modules = snapshot?.payload?.plan?.allocation?.modules || [];
  return modules.reduce((best, candidate) => (
    Number(candidate?.percentage) > Number(best?.percentage) ? candidate : best
  ), modules[0])?.id || null;
}

function currentActiveSkills() {
  const active = [];
  if (window.hasActiveVocabularyPractice?.()) active.push('vocabulary');
  if (window.hasActiveReadingPractice?.()) active.push('reading');
  if (window.hasActiveListeningPractice?.()) active.push('listening');
  return active;
}

function loadedSkills() {
  const loaded = ['vocabulary', 'grammar'];
  if (typeof window.initReading === 'function') loaded.push('reading');
  if (typeof window.lHub === 'function') loaded.push('listening');
  if (typeof window.setTask === 'function') loaded.push('writing');
  if (typeof window.initSpeaking === 'function') loaded.push('speaking');
  return loaded;
}

function focusOpenedScreen(screenId) {
  const screen = document.getElementById(screenId);
  if (!screen?.classList.contains('on')) return;
  const target = screen.querySelector('main, h1, [role="main"]') || screen;
  if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
  target.focus({ preventScroll: true });
}

function openSkill(screenId) {
  nav(screenId, (canCommit) => {
    if (canCommit()) focusOpenedScreen(screenId);
  });
}

function skillRow(skill) {
  const item = document.createElement('li');
  item.className = 'practice-row aisy-surface';
  item.dataset.skill = skill.id;
  item.dataset.state = skill.state;
  item.dataset.availability = skill.availability;

  const icon = document.createElement('span');
  icon.className = 'practice-row__icon';
  icon.appendChild(skillIcon(skill.icon));

  const copy = document.createElement('div');
  copy.className = 'practice-row__copy';
  const heading = document.createElement('h2');
  heading.textContent = skill.label;
  const description = document.createElement('p');
  description.textContent = SKILL_SUMMARIES[skill.id];
  const reason = document.createElement('p');
  reason.className = 'practice-row__reason';
  reason.textContent = skill.reason;
  const outcome = document.createElement('p');
  outcome.className = 'practice-row__outcome';
  outcome.textContent = skill.outcome;
  const availability = document.createElement('p');
  availability.className = 'practice-row__availability';
  availability.textContent = skill.availabilityLabel;
  copy.append(heading, description);
  const details = document.createElement('details');
  details.className = 'practice-row__details';
  const summary = document.createElement('summary');summary.textContent = 'О тренировке';
  const format = document.createElement('p');format.textContent = skill.description;
  details.append(summary, format, reason, outcome, availability);
  if (navigator.onLine === false) details.open = true;

  const controls = document.createElement('div');
  controls.className = 'practice-row__controls';
  const state = document.createElement('span');
  state.className = 'practice-row__state';
  state.textContent = skill.stateLabel;
  const action = document.createElement('button');
  action.type = 'button';
  action.className = 'aisy-button aisy-button--secondary practice-row__action';
  action.textContent = skill.action.label;
  action.setAttribute('aria-label', `${skill.action.label}: ${skill.label}`);
  action.addEventListener('click', () => openSkill(skill.action.screenId));
  controls.append(state, action);
  item.append(icon, copy, controls, details);
  return item;
}

function renderRecommendation(nextAction, state) {
  const host = document.getElementById('practice-recommendation');
  if (!host || !nextAction) {
    if (host) host.hidden = true;
    return;
  }
  host.hidden = false;
  const copy = document.createElement('div');
  copy.className = 'practice-recommendation__copy';
  const title = document.createElement('h2');
  title.id = 'practice-recommendation-title';
  title.textContent = nextAction.title;
  const reason = document.createElement('p');
  reason.className = 'practice-recommendation__reason';
  reason.textContent = nextAction.reason;
  const outcome = document.createElement('p');
  outcome.className = 'practice-recommendation__outcome';
  outcome.textContent = nextAction.outcome;
  const availability = document.createElement('p');
  availability.id = 'practice-recommendation-availability';
  availability.className = 'practice-recommendation__availability';
  availability.dataset.availability = nextAction.availability;
  availability.textContent = nextAction.availabilityLabel;
  const action = document.createElement('button');
  action.type = 'button';
  action.className = 'aisy-button practice-recommendation__action';
  action.textContent = nextAction.label;
  action.setAttribute('aria-label', `${nextAction.label}: ${nextAction.title}`);
  action.setAttribute('aria-describedby', availability.id);
  action.disabled = nextAction.disabled;
  action.setAttribute('aria-disabled', String(nextAction.disabled));
  action.addEventListener('click', () => openSkill(nextAction.screenId));
  copy.append(title, reason, outcome, availability, action);
  const hasArt = ['continue', 'review', 'recommended'].includes(state);
  host.dataset.hasArt = String(hasArt);
  host.replaceChildren(copy, ...(hasArt ? [practiceArt('practice-recommendation__art', 'return-book', 'small')] : []));
}

function renderPractice() {
  const root = document.getElementById('practice-skills');
  if (!root) return;
  mountPracticeComposition();
  ensureReadingDraftCatalog();
  const view = projectPractice({
    learnerState: S,
    ownerBinding: currentOwnerBinding(),
    readingCatalog,
    activeSkills: currentActiveSkills(),
    loadedSkills: loadedSkills(),
    recommendedSkill: cachedPlanFocus(),
    online: navigator.onLine !== false,
  });
  const title = document.getElementById('aisy-practice-title');
  const intro = document.getElementById('practice-intro');
  if (title) title.textContent = view.title;
  if (intro) intro.textContent = view.description;
  bindPracticeEntries();
  const diagnostic = document.getElementById('practice-diagnostic');
  if (diagnostic) diagnostic.hidden = window.__sub?.features?.adaptive_learning !== true;
  const diagnosticButton = document.getElementById('practice-diagnostic-open');
  if (diagnosticButton) diagnosticButton.disabled = diagnosticOpening || navigator.onLine === false;
  const diagnosticNotice = document.getElementById('practice-diagnostic-notice');
  if (diagnosticNotice && !diagnosticOpening) diagnosticNotice.textContent = navigator.onLine === false ? 'Диагностика доступна при подключении к сети.' : '';
  renderRecommendation(view.nextAction, view.skills.find((skill) => skill.id === view.nextAction?.skillId)?.state);
  root.replaceChildren(...view.skills.map((skill) => skillRow(skill)));
  const network = document.getElementById('practice-network-state');
  if (network) {
    network.hidden = navigator.onLine !== false;
    if (network.parentElement?.classList.contains('practice-network')) network.parentElement.hidden = network.hidden;
    network.textContent = navigator.onLine === false
      ? 'Сейчас нет сети. В каждой строке указано, что уже доступно офлайн.' : '';
  }
}

async function openPracticeDiagnostic() {
  if (diagnosticOpening || navigator.onLine === false || window.__sub?.features?.adaptive_learning !== true) return;
  const owner = currentOwnerBinding();
  if (!owner) return;
  const stillOwned = () => {
    const current = currentOwnerBinding();
    return current?.username === owner.username && current?.generation === owner.generation
      && window.__sub?.features?.adaptive_learning === true;
  };
  diagnosticOpening = true;renderPractice();
  try {
    if (!await verifyLearningAccessForLaunch() || !stillOwned() || cur() !== 'aisy-practice') return;
    nav('aisy-plan', async (canCommit) => {
      if (!canCommit() || !stillOwned()) return;
      const progress = await import('./progress.js');
      if (canCommit() && stillOwned()) await progress.openAdaptiveDiagnostic({ owner: owner.username, ownerGeneration: owner.generation }, canCommit);
    }, { beforeCommit: stillOwned });
  } catch (error) {
    if (stillOwned() && cur() === 'aisy-practice') {
      const notice = document.getElementById('practice-diagnostic-notice');
      if (notice) notice.textContent = apiMessage(error, 'request');
    }
  } finally {
    diagnosticOpening = false;
    const button = document.getElementById('practice-diagnostic-open');
    if (button) button.disabled = navigator.onLine === false;
  }
}

function bindPracticeEntries() {
  const mock = document.getElementById('practice-open-exam');
  if (mock && !mock.dataset.bound) {
    mock.dataset.bound = 'true';mock.addEventListener('click', () => openSkill('aisy-ege'));
  }
  const diagnostic = document.getElementById('practice-diagnostic-open');
  if (diagnostic && !diagnostic.dataset.bound) {
    diagnostic.dataset.bound = 'true';diagnostic.addEventListener('click', () => { void openPracticeDiagnostic(); });
  }
}

registerRouteHook((id) => {
  if (id === 'aisy-practice') renderPractice();
});
window.addEventListener('online', () => { if (cur() === 'aisy-practice') renderPractice(); });
window.addEventListener('offline', () => { if (cur() === 'aisy-practice') renderPractice(); });

export { openSkill, renderPractice };
