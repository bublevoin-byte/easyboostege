import { createAtmosphere } from './atmosphere.js';
import { mountAtlas } from './atlas.js';
import { createWorkshopMusic } from './sound.js';

const paths = {
  compass: '<circle cx="12" cy="12" r="9"/><path d="m16 8-3 5-5 3 3-5z"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  map: '<path d="m3 5 6-2 6 3 6-2v15l-6 2-6-3-6 2zM9 3v15m6-12v15"/>',
  home: '<path d="m3 11 9-8 9 8M5 10v11h14V10M10 21v-7h4v7"/>',
  speaker: '<path d="M3 10h4l5-4v12l-5-4H3zM16 8q4 4 0 8m3-11q7 7 0 14"/>',
  mute: '<path d="M3 10h4l5-4v12l-5-4H3zM16 9l5 6m0-6-5 6"/>',
  vinyl: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2"/><path d="M6 11q1-4 5-5"/>',
};
const icon = (name) => `<svg class="workshop-icon" viewBox="0 0 24 24" aria-hidden="true">${paths[name]}</svg>`;
const action = (name, text, pictogram) => `<button type="button" data-workshop-action="${name}">${pictogram ? icon(pictogram) : ''}${text}</button>`;
const pin = (name, text, pictogram) => `<button type="button" class="workshop-pin" data-workshop-action="${name}"><span>${icon(pictogram)}</span>${text}</button>`;
const roomSkill = (skill, text) => `<button type="button" data-workshop-skill="${skill}">${text}</button>`;

const artFocus = {
  door: [.64, .51],
  room: [.62, .47],
  reading: [.53, .48],
  listening: [.51, .51],
  speaking: [.48, .50],
  writing: [.50, .52],
};
const stages = new Set(['door', 'room', 'map']);
const easing = 'cubic-bezier(.18,.7,.24,1)';

function makePicture(stage) {
  return `<div class="workshop-set workshop-set--${stage}" data-picture="${stage}" aria-hidden="true" hidden>
    <div class="workshop-plane">
      <div class="workshop-print"></div>
      <div data-workshop-atmosphere></div>
      ${stage === 'door' ? '<div class="workshop-portal"><div class="workshop-leaf"></div></div>' : ''}
    </div>
  </div>`;
}

let styleLoad;

export function loadWorkshopStyles() {
  if (styleLoad) return styleLoad;
  const stylesheet = document.createElement('link');
  stylesheet.rel = 'stylesheet';
  stylesheet.href = '/workshop/scene.css';
  stylesheet.dataset.workshopStyles = '';
  styleLoad = new Promise((resolve, reject) => {
    stylesheet.addEventListener('load', () => resolve(), { once: true });
    stylesheet.addEventListener('error', () => reject(new Error('Workshop stylesheet failed to load')), { once: true });
    document.head.append(stylesheet);
  }).catch((error) => {
    stylesheet.remove();
    styleLoad = null;
    throw error;
  });
  return styleLoad;
}

export function mountWorkshop(host, { onStage, onOpenSkill, onContinue, onPractice }) {
  const scene = document.createElement('section');
  scene.className = 'aisy-workshop';
  scene.setAttribute('aria-label', 'Учебная мастерская');
  scene.innerHTML = `
    ${makePicture('room')}${makePicture('door')}${makePicture('city')}
    <div class="workshop-shade" aria-hidden="true"></div>
    <header class="workshop-top">
      <span class="workshop-course">${icon('compass')}Английский · ЕГЭ</span>
      <div class="workshop-tools">
        ${action('room', 'В комнату', 'home')}
        ${action('door', 'К двери', 'home')}
        ${action('music', 'Музыка', 'mute')}
      </div>
    </header>
    <section class="workshop-caption" data-panel="door">
      <p class="workshop-eyebrow">Путешествие по Великобритании</p>
      <h1 tabindex="-1">Учебная мастерская</h1>
      <p>Войди и выбери город для занятия.</p>
      ${pin('enter', 'Войти в мастерскую', 'arrow')}
    </section>
    <section class="workshop-caption" data-panel="room" hidden>
      <h1 tabindex="-1">Твоя комната</h1>
      <p>Коснись настенной карты и выбери город.</p>
      ${pin('map', 'Карта занятий', 'map')}
      ${pin('record', 'Проигрыватель', 'vinyl')}
      <div class="workshop-room-links">
        <div class="workshop-room-skills">${roomSkill('words', 'Словарь')}${roomSkill('grammar', 'Грамматика')}</div>
        <nav class="workshop-room-account" aria-label="Учебный аккаунт">
          ${action('profile', 'Профиль')}${action('progress', 'Прогресс')}${action('works', 'Мои работы')}
        </nav>
      </div>
    </section>
    <section class="workshop-map" data-panel="map" aria-label="Карта занятий" hidden>
      <div class="workshop-map-intro">
        <p class="workshop-eyebrow">Карта занятий</p>
        <h1 tabindex="-1">Куда поедем?</h1>
        <p>Выбери город и открой занятие.</p>
      </div>
      <div class="workshop-map-box"></div>
    </section>
    <nav class="workshop-shortcuts" aria-label="Быстрый вход в занятия">
      ${action('continue', 'Продолжить', 'arrow')}
      ${action('practice', 'Все занятия')}
    </nav>
  `;
  host.append(scene);

  const find = (query) => scene.querySelector(query);
  const control = (name) => find(`[data-workshop-action="${name}"]`);
  const musicButton = control('music');
  const dock = find('.workshop-shortcuts');
  const pictures = Object.fromEntries(['door', 'room', 'city'].map((name) => {
    const set = find(`[data-picture="${name}"]`);
    return [name, {
      set,
      plane: set.querySelector('.workshop-plane'),
      print: set.querySelector('.workshop-print'),
      atmosphere: createAtmosphere(set.querySelector('[data-workshop-atmosphere]')),
      art: '',
    }];
  }));
  const panels = Object.fromEntries([...stages].map((name) => [name, find(`[data-panel="${name}"]`)]));
  const atlas = mountAtlas(find('.workshop-map-box'), (skill, trigger) => openSkill(skill, trigger, true));
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const listeners = new AbortController();
  const animations = new Set();
  const art = new Map();

  let stage = 'door';
  let active = true;
  let disposed = false;
  let busy = false;
  let musicPlaying = false;
  let cityCutaway = '';
  let lastCity;
  let serial = 0;
  let roomPan = artFocus.room[0];
  let drag;

  function updateAtmospheres() {
    for (const picture of Object.values(pictures)) {
      picture.atmosphere.update(picture.art, {
        active: active && !document.hidden && !picture.set.hidden,
        playing: musicPlaying,
        reduced: reduced.matches,
      });
    }
  }

  const music = createWorkshopMusic(({ enabled, playing, supported }) => {
    musicPlaying = playing;
    musicButton.setAttribute('aria-pressed', String(enabled));
    musicButton.dataset.workshopPlaying = String(playing);
    musicButton.innerHTML = icon(enabled ? 'speaker' : 'mute') + 'Музыка';
    musicButton.disabled = !supported;
    control('record').setAttribute('aria-pressed', String(enabled));
    control('record').disabled = !supported;
    updateAtmospheres();
  });

  function prepareArt(name) {
    if (!art.has(name)) {
      const image = new Image();
      image.alt = '';
      image.decoding = 'async';
      image.draggable = false;
      image.dataset.workshopArt = name;
      image.src = `/assets/workshop/${name}.webp`;
      const ready = typeof image.decode === 'function'
        ? image.decode().then(() => true, () => false)
        : Promise.resolve(true);
      art.set(name, { image, ready });
    }
    return art.get(name);
  }

  function useArt(slot, name) {
    const picture = pictures[slot];
    if (picture.art === name) return;
    picture.art = name;
    if (name) picture.print.replaceChildren(prepareArt(name).image);
    else picture.print.replaceChildren();
    updateAtmospheres();
  }

  function updateLayout() {
    const width = scene.clientWidth;
    const height = scene.clientHeight;
    if (!width || !height) return;
    const planeWidth = Math.max(width, height * 1.5);
    const planeHeight = planeWidth / 1.5;
    for (const [slot, picture] of Object.entries(pictures)) {
      const [focusX, focusY] = artFocus[picture.art || slot] || artFocus.room;
      const left = (width - planeWidth) * (slot === 'room' ? roomPan : focusX);
      const top = (height - planeHeight) * focusY;
      Object.assign(picture.plane.style, {
        width: `${planeWidth}px`, height: `${planeHeight}px`, left: `${left}px`, top: `${top}px`,
      });
      if (slot === 'city') continue;
      const elements = slot === 'door'
        ? [[control('enter'), .705, .565]]
        : [[control('map'), .619, .31], [control('record'), .844, .548]];
      for (const [button, x, y] of elements) {
        const halfWidth = Math.max(button.offsetWidth / 2, slot === 'door' ? 102 : 80);
        const anchorX = left + x * planeWidth;
        button.style.left = `${Math.max(halfWidth + 12, Math.min(width - halfWidth - 12, anchorX))}px`;
        const maxY = height - (width < 621 ? 199 : 172);
        button.style.top = `${Math.max(83, Math.min(maxY, top + y * planeHeight))}px`;
        if (button === control('record')) button.hidden = anchorX < halfWidth || anchorX > width - halfWidth;
      }
    }
  }

  function setBusy(value) {
    busy = value;
    scene.toggleAttribute('data-workshop-transitioning', value);
    scene.setAttribute('aria-busy', String(value));
  }

  function setFocus(skill) {
    const marker = stage === 'map' ? atlas.marker(skill) : null;
    const shortcut = stage === 'room' && ['profile', 'progress', 'works'].includes(skill) ? control(skill) : null;
    (marker || shortcut || panels[stage].querySelector('h1')).focus({ preventScroll: true });
  }

  function updateMusic() {
    music.setQuiet(!active || Boolean(cityCutaway));
  }

  function render(next, { focus = true, skill = undefined } = {}) {
    stage = next;
    scene.dataset.workshopStage = next;
    for (const key of stages) {
      panels[key].hidden = stage !== key;
      panels[key].inert = false;
    }
    for (const name of ['door', 'room']) {
      pictures[name].set.hidden = stage !== name;
      if (next === name) useArt(name, name);
    }
    pictures.city.set.hidden = true;
    control('room').hidden = stage !== 'map';
    control('door').hidden = stage !== 'room';
    if (stage === 'map') atlas.setCurrent(lastCity);
    updateLayout();
    updateAtmospheres();
    if (focus && active) setFocus(skill || (stage === 'map' ? lastCity : undefined));
  }

  function animate(element, keyframes, duration, options = {}) {
    if (reduced.matches || typeof element.animate !== 'function') return Promise.resolve();
    const animation = element.animate(keyframes, { duration, fill: 'both', easing, ...options });
    animations.add(animation);
    return animation.finished.catch(() => undefined);
  }

  function clearMotion() {
    for (const animation of animations) animation.cancel();
    animations.clear();
    atlas.cancel();
    scene.classList.remove('workshop-threshold');
    pictures.door.set.style.removeProperty('transform-origin');
    pictures.room.set.style.removeProperty('transform-origin');
    pictures.city.set.hidden = true;
    cityCutaway = '';
    useArt('city', '');
    updateMusic();
  }

  function cancel() {
    ++serial;
    clearMotion();
    setBusy(false);
  }

  async function passThreshold(ticket) {
    const room = prepareArt('room');
    await room.ready;
    if (ticket !== serial || reduced.matches) return;
    useArt('room', 'room');
    pictures.room.set.hidden = false;
    const door = pictures.door;
    const portal = door.set.querySelector('.workshop-portal');
    const leaf = portal.querySelector('.workshop-leaf');
    leaf.style.backgroundImage = 'url(/assets/workshop/door.webp)';
    scene.classList.add('workshop-threshold');
    updateLayout();
    updateAtmospheres();
    const opening = portal.getBoundingClientRect();
    const viewport = scene.getBoundingClientRect();
    if (!opening.width || !opening.height) return;
    const originX = opening.left - viewport.left + opening.width / 2;
    const originY = opening.top - viewport.top + opening.height / 2;
    const dx = viewport.width / 2 - originX;
    const dy = viewport.height / 2 - originY;
    const endScale = 1.04 * Math.max(viewport.width / opening.width, viewport.height / opening.height);
    door.set.style.transformOrigin = `${originX}px ${originY}px`;

    // Zoom at an even perceived rate and keep the room in its own frame through the opening.
    const travel = Array.from({ length: 21 }, (_, frame) => {
      const offset = frame / 20;
      const progress = offset ** 3 * (10 + offset * (-15 + 6 * offset));
      return {
        offset,
        transform: `translate(${dx * progress}px,${dy * progress}px) scale(${endScale ** progress})`,
      };
    });
    await Promise.all([
      animate(leaf, [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(88deg)' }], 735),
      animate(door.set, travel, 1015, { easing: 'linear', delay: 150 }),
      animate(panels.door, [{ opacity: 1 }, { opacity: 0 }], 270),
    ]);
  }

  async function changeStage(next, { animate: withMotion = false, focus = true, skill = undefined, publish = false } = {}) {
    if (disposed || !stages.has(next)) return;
    if (next === stage && !busy) {
      if (focus && active) setFocus(skill);
      return;
    }
    cancel();
    if (!withMotion || reduced.matches || !active) {
      render(next, { focus, skill });
      if (publish) onStage(next);
      return;
    }
    const ticket = serial;
    setBusy(true);
    if (stage === 'door' && next === 'room') {
      await passThreshold(ticket);
    } else if (stage === 'room' && next === 'map') {
      const view = panels.map;
      view.inert = true;
      view.hidden = false;
      atlas.setCurrent(lastCity);
      const room = pictures.room;
      const anchor = control('map');
      room.set.style.transformOrigin = `${anchor.style.left} ${anchor.style.top}`;
      await Promise.all([
        animate(room.set, [{ transform: 'scale(1)' }, { transform: 'scale(1.45)' }], 650),
        animate(view, [{ opacity: 0 }, { opacity: 1 }], 485, { delay: 165 }),
      ]);
    } else {
      await animate(stage === 'map' ? panels[stage] : pictures[stage].set, [{ opacity: 1 }, { opacity: .5 }], 175);
    }
    if (ticket !== serial) return;
    clearMotion();
    setBusy(false);
    render(next, { focus, skill });
    if (publish) onStage(next);
  }

  function chooseStage(next) {
    if (busy || !active || document.hidden) return;
    music.acceptGesture();
    return changeStage(next, { animate: true, publish: true });
  }

  async function leave(trigger, callback, skill = undefined, flight = false) {
    if (busy || !active || document.hidden) return;
    music.acceptGesture();
    const ticket = ++serial;
    setBusy(true);
    if (flight && !reduced.matches) {
      const picture = prepareArt(skill);
      const arrived = await atlas.fly(skill);
      if (!arrived || ticket !== serial) return;
      if (!reduced.matches && picture.image.complete && picture.image.naturalWidth) {
        useArt('city', skill);
        pictures.city.set.hidden = false;
        updateLayout();
        updateAtmospheres();
        await animate(pictures.city.set, [{ opacity: 0 }, { opacity: 1, offset: .62 }, { opacity: 1 }], 470);
      }
      if (ticket !== serial) return;
    }
    cityCutaway = skill || 'shortcut';
    updateMusic();
    const previousCity = lastCity;
    if (flight) lastCity = skill;
    let opened = false;
    try { opened = (await callback(trigger)) !== false; }
    finally {
      if (ticket === serial) {
        if (!opened && flight) lastCity = previousCity;
        clearMotion();
        setBusy(false);
        if (active && stage === 'map') atlas.setCurrent(lastCity);
        if (!opened && active) trigger.focus({ preventScroll: true });
      }
    }
  }

  function openSkill(skill, trigger, flight) {
    return leave(trigger, (source) => onOpenSkill(skill, source), skill, flight);
  }

  function attach(name, fn) {
    control(name).addEventListener('click', fn, { signal: listeners.signal });
  }
  attach('enter', () => chooseStage('room'));
  attach('map', () => chooseStage('map'));
  attach('room', () => chooseStage('room'));
  attach('door', () => chooseStage('door'));
  for (const name of ['music', 'record']) {
    attach(name, () => { if (!busy && active) music.toggle(); });
  }
  attach('continue', (event) => leave(event.currentTarget, onContinue));
  attach('practice', (event) => leave(event.currentTarget, onPractice));
  for (const button of panels.room.querySelectorAll('[data-workshop-skill]')) {
    button.addEventListener('click', () => openSkill(button.dataset.workshopSkill, button, false), { signal: listeners.signal });
  }
  for (const button of panels.room.querySelectorAll('.workshop-room-account button')) {
    button.addEventListener('click', () => openSkill(button.dataset.workshopAction, button, false), { signal: listeners.signal });
  }
  control('enter').addEventListener('pointerenter', () => prepareArt('room'), { once: true, signal: listeners.signal });

  const viewport = new ResizeObserver(updateLayout);
  viewport.observe(scene);

  scene.addEventListener('pointerdown', (event) => {
    const overflow = pictures.room.plane.offsetWidth - scene.clientWidth;
    if (!active || busy || stage !== 'room' || overflow < 75 || event.target.closest('button, nav, header') || !event.isPrimary) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, start: roomPan, overflow, started: false };
  }, { signal: listeners.signal });
  scene.addEventListener('pointermove', (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.started) {
      if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy)) return;
      drag.started = true;
      scene.setPointerCapture(event.pointerId);
    }
    roomPan = Math.max(0, Math.min(1, drag.start - dx / drag.overflow));
    updateLayout();
  }, { signal: listeners.signal });
  for (const eventName of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    scene.addEventListener(eventName, (event) => {
      if (drag?.id === event.pointerId) drag = null;
    }, { signal: listeners.signal });
  }
  reduced.addEventListener('change', () => {
    updateAtmospheres();
    if (reduced.matches) {
      for (const animation of animations) if (animation.playState === 'running') animation.finish();
    }
  }, { signal: listeners.signal });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && busy) {
      cancel();
      render(stage, { focus: false });
    }
    updateAtmospheres();
  }, { signal: listeners.signal });

  function setActive(value) {
    if (disposed || active === Boolean(value)) return;
    active = Boolean(value);
    scene.inert = !active;
    if (!active && busy) {
      cancel();
      render(stage, { focus: false });
    }
    updateMusic();
    updateAtmospheres();
  }

  function destroy() {
    if (disposed) return;
    disposed = true;
    active = false;
    cancel();
    music.dispose();
    listeners.abort();
    viewport.disconnect();
    scene.remove();
  }

  render('door', { focus: false });
  return { showStage: changeStage, setActive, destroy };
}
