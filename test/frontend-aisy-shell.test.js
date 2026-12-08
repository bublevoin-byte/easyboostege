import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LEARNER_DESTINATIONS,
  VISIBLE_DESTINATIONS,
  installLearnerShell,
  projectLearnerShell,
} from '../public/aisy-shell.js';

test('learner shell keeps all five internal hubs with only three approved visible destinations', () => {
  assert.deepEqual(
    LEARNER_DESTINATIONS.map(({ id, label, screenId }) => ({ id, label, screenId })),
    [
      { id: 'today', label: 'Сегодня', screenId: 'scr1' },
      { id: 'practice', label: 'Практика', screenId: 'aisy-practice' },
      { id: 'ege', label: 'ЕГЭ', screenId: 'aisy-ege' },
      { id: 'progress', label: 'Прогресс', screenId: 'scr10' },
      { id: 'profile', label: 'Профиль', screenId: 'scr11' },
    ],
  );
  assert.deepEqual(VISIBLE_DESTINATIONS.map(({ id, label }) => ({ id, label })), [
    { id: 'today', label: 'Сегодня' },
    { id: 'practice', label: 'Практика' },
    { id: 'progress', label: 'Прогресс' },
  ]);
  assert.deepEqual(projectLearnerShell('scr1'), {
    activeDestination: 'today',
    backTarget: null,
    topLevel: true,
  });
});

test('deep learner routes project to the hub that owns the back path', () => {
  assert.deepEqual(projectLearnerShell('scr3'), {
    activeDestination: 'practice',
    backTarget: 'aisy-practice',
    topLevel: false,
  });
  assert.deepEqual(projectLearnerShell('scr3', { entryDestination: 'ege' }), {
    activeDestination: 'ege',
    backTarget: 'aisy-ege',
    topLevel: false,
  });
  assert.deepEqual(projectLearnerShell('scr16'), {
    activeDestination: 'ege',
    backTarget: 'aisy-ege',
    topLevel: false,
  });
  assert.deepEqual(projectLearnerShell('scr5'), {
    activeDestination: null,
    backTarget: null,
    topLevel: false,
  });
  assert.deepEqual(projectLearnerShell('aisy-plan', { entryDestination: 'practice' }), {
    activeDestination: 'today',
    backTarget: 'scr1',
    topLevel: false,
  });
  assert.deepEqual(projectLearnerShell('scr17'), {
    activeDestination: 'progress',
    backTarget: 'scr10',
    topLevel: false,
  });
});

function createShellHarness() {
  function element(tagName) {
    const node = {
      tagName, children: [], dataset: {}, attributes: new Map(), listeners: new Map(), className: '',
      append(...children) { this.children.push(...children); },
      appendChild(child) { this.append(child); return child; },
      setAttribute(name, value) { this.attributes.set(name, value); },
      getAttribute(name) { return this.attributes.get(name) ?? null; },
      removeAttribute(name) { this.attributes.delete(name); },
      addEventListener(name, callback) { this.listeners.set(name, callback); },
      click() { this.listeners.get('click')?.(); },
      focus() { document.activeElement = this; },
      querySelector(selector) { return this.querySelectorAll(selector)[0] || null; },
      querySelectorAll(selector) {
        const matches = child => selector.startsWith('#') ? child.id === selector.slice(1)
          : selector.startsWith('.') ? child.className.split(' ').includes(selector.slice(1))
          : selector === '[data-destination]' ? child.dataset.destination !== undefined
          : selector === 'main[tabindex], [data-aisy-shell-focus]' ? child.dataset.aisyShellFocus !== undefined : false;
        return this.children.flatMap(child => [...(matches(child) ? [child] : []), ...child.querySelectorAll(selector)]);
      },
    };
    node.classList = {
      toggle(name, enabled) {
        const names = new Set(node.className.split(' ').filter(Boolean));
        if (enabled) names.add(name); else names.delete(name);
        node.className = [...names].join(' ');
      },
      contains(name) { return node.className.split(' ').includes(name); },
    };
    return node;
  }
  const body = element('body');body.dataset.learningAccess = 'active';
  const frame = element('div');frame.id = 'frame';body.append(frame);
  for (const screenId of [...LEARNER_DESTINATIONS.map(destination => destination.screenId), 'scr3', 'scr4', 'scr16', 'scr17', 'scr5', 'aisy-plan']) {
    const screen = element('div');screen.id = screenId;frame.append(screen);
  }
  const document = {
    body,
    createElement: element,
    createElementNS: (_namespace, tagName) => element(tagName),
    getElementById: id => body.querySelector(`#${id}`),
  };
  let screenId = 'scr1';
  let routeHook;
  let backAdapter;
  const calls = [];
  const shell = installLearnerShell({
    document,
    navigateTopLevel: id => calls.push(['top', id]),
    navigateBackToHub: () => calls.push(['hub']),
    navigateProfile: id => calls.push(['profile', id]),
    navigateBack: () => calls.push(['back']),
    currentScreen: () => screenId,
    registerRouteHook: hook => { routeHook = hook; },
    registerBackAdapter: adapter => { backAdapter = adapter; },
  });
  return {
    document, frame, shell, calls,
    button: id => document.getElementById(id),
    go(id) { const previous = screenId;screenId = id;routeHook(id, previous); },
    backTarget: () => backAdapter(screenId),
  };
}

test('shared header opens Profile with history navigation and EGE selects Practice', () => {
  const harness = createShellHarness();
  const { shell, calls } = harness;
  const buttons = shell.navigation.querySelectorAll('[data-destination]');
  assert.deepEqual(buttons.map(button => button.dataset.destination), ['today', 'practice', 'progress']);
  assert.equal(shell.header.hidden, false);
  assert.equal(harness.button('aisy-shell-profile-back').hidden, true);
  harness.button('aisy-shell-profile').click();
  assert.deepEqual(calls, [['profile', 'scr11']]);
  harness.go('scr11');
  assert.equal(harness.button('aisy-shell-profile').hidden, true);
  assert.equal(harness.button('aisy-shell-profile').inert, true);
  assert.equal(harness.button('aisy-shell-profile-back').hidden, false);
  assert.equal(buttons.filter(button => button.getAttribute('aria-current') === 'page').length, 0);
  harness.button('aisy-shell-profile-back').click();
  assert.deepEqual(calls.at(-1), ['back']);
  harness.go('aisy-ege');
  assert.equal(buttons[1].getAttribute('aria-current'), 'page');
  assert.equal(buttons.filter(button => button.getAttribute('aria-current') === 'page').length, 1);
  assert.equal(shell.projection().activeDestination, 'ege');
  buttons[2].click();
  assert.deepEqual(calls.at(-1), ['top', 'scr10']);
});

test('deep routes preserve hub context while plan and exam keep their own ownership', () => {
  const harness = createShellHarness();
  harness.go('aisy-ege');harness.go('scr3');harness.go('scr4');
  assert.equal(harness.backTarget(), 'aisy-ege');
  assert.equal(harness.shell.header.hidden, true);
  assert.equal(harness.shell.navigation.hidden, true);
  assert.equal(harness.button('aisy-shell-back').hidden, false);
  harness.button('aisy-shell-back').click();
  assert.deepEqual(harness.calls, [['hub']]);
  harness.go('scr16');
  assert.equal(harness.button('aisy-shell-back').hidden, true);
  assert.equal(harness.frame.dataset.aisyExamChrome, 'true');
  assert.equal(harness.document.body.classList.contains('aisy-shell-deep'), false);
  harness.go('aisy-plan');
  assert.equal(harness.backTarget(), 'scr1');
  assert.equal(harness.button('aisy-shell-back').getAttribute('aria-label'), 'Назад в раздел Сегодня');
  harness.go('scr3');
  assert.equal(harness.backTarget(), 'scr1', 'a lesson entered through My Plan belongs to Today');
  harness.go('scr17');
  assert.equal(harness.backTarget(), 'scr10');
});

test('locked and unauthenticated screens expose no active learner chrome or click path', () => {
  const harness = createShellHarness();
  harness.document.body.dataset.learningAccess = 'locked';harness.shell.sync('scr1');
  for (const control of [harness.shell.header, harness.shell.navigation, harness.button('aisy-shell-back')]) {
    assert.equal(control.hidden, true);assert.equal(control.inert, true);
  }
  harness.button('aisy-shell-profile').click();
  harness.shell.navigation.querySelectorAll('[data-destination]')[1].click();
  assert.deepEqual(harness.calls, []);
  assert.equal(harness.document.body.classList.contains('aisy-shell-top-level'), false);
  harness.document.body.dataset.learningAccess = 'active';harness.go('scr5');
  assert.equal(harness.shell.header.hidden, true);assert.equal(harness.shell.navigation.hidden, true);
  harness.go('scr10');
  assert.equal(harness.shell.header.hidden, false);assert.equal(harness.shell.header.inert, false);
});

test('deferred hub focus follows the committed screen and ignores a superseded destination', async () => {
  const harness = createShellHarness();
  harness.go('aisy-practice');harness.go('scr3');
  await Promise.resolve();
  assert.equal(harness.document.activeElement, undefined);
  harness.go('aisy-practice');
  await Promise.resolve();
  assert.equal(harness.document.activeElement, harness.document.getElementById('aisy-practice'));
});
