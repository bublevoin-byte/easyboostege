import { currentOwnerBinding, registerAuthorityReset, verifyLearningAccessForLaunch } from './app.js';
import { LEARNER_DESTINATIONS } from './aisy-shell.js';
import { back, backToPreviousLabel, cur, nav, registerBackInterceptor, registerRouteHook } from './router.js';

const TODAY = 'scr1';
const PRACTICE = 'aisy-practice';
const WORKSHOP = 'aisy-workshop';
const CONTINUE = Symbol('workshop continuation');
const STAGES = ['door', 'room', 'map'];
const HISTORY_KEY = 'aisyWorkshop';
const WORKSHOP_HASH = /^#workshop-(door|room|map|lesson|dictionary)$/;
const READING = 'scr7';
const DICTIONARY = 'scr2';
const ACCOUNT_SCREENS = new Map([['profile', 'scr11'], ['progress', 'scr10'], ['works', 'scr10']]);
let restoreReadingDictionary = null;

function registerReadingDictionaryHistory(restore) {
  restoreReadingDictionary = restore;
}

function sameOwner(left, right) {
  return Boolean(left && right && left.username === right.username && left.generation === right.generation);
}

function installWorkshopEntry({ followTodayContinuation }) {
  const entry = document.getElementById('today-open-workshop');
  const frame = document.getElementById('frame');
  if (!entry || !frame) return;

  let flow = null;
  let pending = null;
  let movingBack = false;
  let exitRoute = null;
  let nextFlow = 0;
  const instance = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const active = () => document.body.dataset.learningAccess === 'active';
  const enabled = () => active() && window.__sub?.capabilities?.workshop === true;
  const baseUrl = () => location.pathname + location.search;

  function workshopHistoryEntry() {
    const current = history.state?.[HISTORY_KEY];
    if (typeof current?.flow !== 'string' || !current.flow || location.hash !== `#workshop-${current.stage}`) return null;
    const lesson = current.stage === 'lesson', dictionary = current.stage === 'dictionary';
    const stageIndex = STAGES.indexOf(lesson || dictionary ? current.from : current.stage);
    if (dictionary && (current.skill !== 'reading' || current.screen !== READING)) return null;
    const expectedDepth = stageIndex + (dictionary ? 3 : lesson ? 2 : 1);
    return stageIndex >= 0 && current.depth === expectedDepth && current.depth < history.length ? current : null;
  }

  function record() {
    const current = workshopHistoryEntry();
    return flow && current?.flow === flow.id ? current : null;
  }

  function clearWorkshopHistory() {
    const stale = workshopHistoryEntry();
    if (stale) {
      // A reload drops the live owner and scene. Skip the whole abandoned trail.
      if (!movingBack) {
        movingBack = true;
        history.go(-stale.depth);
      }
      return;
    }
    movingBack = false;
    if (!WORKSHOP_HASH.test(location.hash) && !history.state?.[HISTORY_KEY]) return;
    const state = { ...history.state };
    delete state[HISTORY_KEY];
    history.replaceState(state, '', WORKSHOP_HASH.test(location.hash) ? baseUrl() : location.href);
  }

  function pushRecord(stage, extra = {}) {
    const value = { flow: flow.id, depth: (record()?.depth || 0) + 1, stage, ...extra };
    history.pushState({ ...history.state, [HISTORY_KEY]: value }, '', `${baseUrl()}#workshop-${stage}`);
    flow.lastRecord = value;
  }

  function syncEntry() {
    entry.hidden = !enabled() || cur() !== TODAY;
    entry.disabled = Boolean(pending || movingBack);
  }

  function discardFlow() {
    const previous = flow;
    flow = null;
    exitRoute = null;
    const controller = pending;
    pending = null;
    controller?.abort();
    previous?.scene.destroy();
    previous?.host.remove();
    clearWorkshopHistory();
    syncEntry();
  }

  async function checked(action) {
    if (pending || movingBack || !active()) return false;
    const owner = currentOwnerBinding();
    if (!owner) return false;
    const controller = new AbortController();
    const source = cur();
    pending = controller;
    syncEntry();
    const current = () => !controller.signal.aborted && active() && cur() === source
      && sameOwner(owner, currentOwnerBinding());
    try {
      const verified = await verifyLearningAccessForLaunch({ signal: controller.signal });
      return verified && current() ? await action({ owner, current, signal: controller.signal }) : false;
    } finally {
      if (pending === controller) pending = null;
      syncEntry();
    }
  }

  function focusRoute(screen) {
    const host = document.getElementById(screen);
    const target = host?.querySelector('main, h1, [role="main"]') || host;
    if (!target) return;
    if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
    target.focus({ preventScroll: true });
  }

  function openOrdinary(target, returnFocus = false) {
    const screen = target === CONTINUE ? TODAY : target;
    nav(screen, (canCommit) => {
      if (!canCommit()) return;
      if (target === CONTINUE) void followTodayContinuation();
      else if (returnFocus && !entry.hidden) queueMicrotask(() => {
        if (cur() === TODAY && !entry.hidden) entry.focus({ preventScroll: true });
      });
      else focusRoute(screen);
    }, { resetHistory: true, beforeCommit: active });
  }

  function leave(target) {
    const previous = record();
    if (!previous) {
      discardFlow();
      openOrdinary(target);
      return;
    }
    exitRoute = target;
    movingBack = true;
    flow.scene.setActive(false);
    history.go(-previous.depth);
  }

  function showStage(stage, skill) {
    const previous = flow;
    if (!previous) return;
    nav(WORKSHOP, (canCommit) => {
      if (canCommit()) previous.scene.showStage(stage, { focus: true, skill });
    }, { resetHistory: true, beforeCommit: () => previous === flow && enabled() && sameOwner(previous.owner, currentOwnerBinding()) });
  }

  function labelLessonBack(from) {
    const back = document.getElementById('aisy-shell-back');
    const label = from === 'map' ? 'Назад к карте' : 'Назад в мастерскую';
    back?.setAttribute('aria-label', label);
    const text = back?.querySelector('.aisy-shell-back__label');
    if (text) text.textContent = label;
  }

  function showWorkshopBack(lesson) {
    if (!ACCOUNT_SCREENS.has(lesson.skill)) {
      labelLessonBack(lesson.from);
      return;
    }
    const headerBack = document.getElementById('aisy-shell-profile-back');
    if (!headerBack) return;
    headerBack.hidden = false;
    headerBack.inert = false;
    headerBack.setAttribute('aria-label', 'Назад в мастерскую');
  }

  function openSkill(skill, restored = null) {
    const previous = flow;
    return checked(async ({ current, signal }) => {
      if (!previous || previous !== flow) return false;
      if (!enabled()) {
        leave(PRACTICE);
        return false;
      }
      const accountScreen = ACCOUNT_SCREENS.get(skill);
      let screen = accountScreen;
      let selectProgressTab;
      if (accountScreen === 'scr10') ({ selectProgressTab } = await import('./screens/progress.js'));
      if (!accountScreen) {
        const { PRACTICE_SKILLS } = await import('./modules/practice.js');
        const id = skill === 'words' ? 'vocabulary' : skill;
        screen = PRACTICE_SKILLS.find((item) => item.id === id)?.screenId;
      }
      if (!screen || !current() || previous !== flow || !enabled()) return false;
      const source = record();
      if (!restored && !STAGES.includes(source?.stage)) return false;
      if (restored && source?.depth !== restored.depth) return false;
      return new Promise((resolve) => {
        const failed = () => resolve(false);
        nav(screen, (canCommit) => {
          if (!canCommit()) return failed();
          if (!restored) pushRecord('lesson', { screen, skill, from: source.stage });
          previous.lessonScreen = screen;
          showWorkshopBack(record());
          if (selectProgressTab) {
            const tab = skill === 'works' ? 'works' : 'skills';
            if (document.getElementById('progress_tab_' + tab)?.getAttribute('aria-selected') !== 'true') selectProgressTab(tab);
          }
          focusRoute(screen);
          resolve(true);
        }, {
          signal,
          beforeCommit: () => previous === flow && record()?.depth === source.depth && enabled()
            && sameOwner(previous.owner, currentOwnerBinding()),
          onCancel: failed,
          onFailure: failed,
          onRetry: () => { void openSkill(skill, restored); },
        });
      });
    }).catch((error) => {
      window.EasyBoostComponents.notify('Не удалось открыть раздел. Попробуйте ещё раз.');
      console.error('Workshop skill could not open', error);
      return false;
    });
  }

  async function openWorkshop() {
    if (entry.hidden || cur() !== TODAY) return;
    if (movingBack && !workshopHistoryEntry()) movingBack = false;
    if (flow) discardFlow();
    const openingOwner = currentOwnerBinding();
    try {
      await checked(async ({ owner, current, signal }) => {
        if (!enabled()) return false;
        const { loadWorkshopStyles, mountWorkshop } = await import('./workshop/scene.js');
        if (!current() || !enabled()) return false;
        await loadWorkshopStyles();
        if (!current() || !enabled()) return false;
        const host = document.createElement('div');
        host.id = WORKSHOP;
        host.className = 'screen';
        frame.appendChild(host);
        const scene = mountWorkshop(host, {
          onStage(stage) {
            const current = record();
            if (!current || !STAGES.includes(stage) || cur() !== WORKSHOP || movingBack) return;
            const difference = STAGES.indexOf(stage) - STAGES.indexOf(current.stage);
            if (difference === 1) pushRecord(stage);
            else if (difference === -1) requestBack();
          },
          onOpenSkill: (skill) => openSkill(skill),
          onContinue: () => leave(CONTINUE),
          onPractice: () => leave(PRACTICE),
        });
        const opened = { id: `${instance}-${++nextFlow}`, owner, host, scene };
        flow = opened;
        nav(WORKSHOP, (canCommit) => {
          if (!canCommit()) return;
          pushRecord('door');
          scene.showStage('door', { focus: true });
        }, { signal, beforeCommit: () => opened === flow && enabled() && sameOwner(owner, currentOwnerBinding()), onCancel: discardFlow });
        return true;
      });
    } catch (error) {
      if (cur() !== TODAY || !enabled() || !sameOwner(openingOwner, currentOwnerBinding())) return;
      discardFlow();
      window.EasyBoostComponents.notify(
        'Не удалось загрузить мастерскую. Проверьте соединение и снова нажмите «Открыть мастерскую».',
        6500,
      );
      entry.focus({ preventScroll: true });
      console.warn('Workshop could not open', error);
    }
  }

  function requestBack() {
    const previous = record();
    const inDictionary = previous?.stage === 'dictionary' && cur() === DICTIONARY;
    if (!active() || !previous || (cur() !== WORKSHOP && cur() !== flow.lessonScreen && !inDictionary)) return false;
    if (movingBack) return true;
    pending?.abort();
    pending = null;
    movingBack = true;
    history.back();
    return true;
  }

  async function restoreHistory() {
    const previous = flow?.lastRecord;
    const current = record();
    const target = exitRoute;
    movingBack = false;
    pending?.abort();
    pending = null;
    if (!flow || !active() || !sameOwner(flow.owner, currentOwnerBinding())) {
      discardFlow();
      return;
    }
    if (!current) {
      if (!previous) return;
      if (target) discardFlow();
      else clearWorkshopHistory();
      openOrdinary(target || TODAY, !target);
      return;
    }
    if (!enabled()) {
      leave(PRACTICE);
      return;
    }
    if (current.stage === 'dictionary') {
      if (cur() !== DICTIONARY && (cur() !== READING || !restoreReadingDictionary?.())) {
        history.back();
      }
      return;
    }
    if (current.stage === 'lesson') {
      if (previous?.stage === 'dictionary' && current.skill === 'reading' && cur() === DICTIONARY
        && backToPreviousLabel(DICTIONARY)) {
        back();
        return;
      }
      await openSkill(current.skill, current);
      return;
    }
    const skill = previous?.from === current.stage ? previous.skill : undefined;
    if (cur() === WORKSHOP) showStage(current.stage, skill);
    else await checked(() => {
      if (enabled()) showStage(current.stage, skill);
      else leave(PRACTICE);
    });
  }

  registerBackInterceptor(requestBack);
  window.EasyBoostWorkshopBack = requestBack;
  window.addEventListener('popstate', () => {
    const restored = restoreHistory();
    if (flow) flow.lastRecord = record();
    void restored.catch((error) => console.error('Workshop history could not be restored', error));
  });
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.defaultPrevented && cur() === WORKSHOP && requestBack()) event.preventDefault();
  });
  registerRouteHook((screen, previous) => {
    flow?.scene.setActive(screen === WORKSHOP && enabled());
    const lesson = record();
    if (lesson?.stage === 'lesson' && ACCOUNT_SCREENS.has(lesson.skill) && screen !== lesson.screen
      && LEARNER_DESTINATIONS.some((destination) => destination.screenId === screen)) {
      discardFlow();
      return;
    }
    if (enabled() && lesson?.stage === 'lesson' && lesson.skill === 'reading'
      && previous === READING && screen === DICTIONARY && backToPreviousLabel(DICTIONARY)) {
      pushRecord('dictionary', { screen: lesson.screen, skill: lesson.skill, from: lesson.from });
    }
    if (enabled() && lesson?.stage === 'lesson' && screen === flow.lessonScreen) showWorkshopBack(lesson);
    syncEntry();
  });
  registerAuthorityReset(discardFlow);
  new MutationObserver(() => {
    if (!active() && flow) discardFlow();
    else syncEntry();
  }).observe(document.body, { attributes: true, attributeFilter: ['data-learning-access'] });
  clearWorkshopHistory();
  syncEntry();
  entry.addEventListener('click', openWorkshop);
}

export { installWorkshopEntry, registerReadingDictionaryHistory };
