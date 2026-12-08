import {setIllustration} from './aisy-illustrations.js';
import {createAsyaLiveConversation} from './asya-conversation.js';

const ASYA_WAKE_NAME = 'Ася';
const DEFAULT_TIMEOUT_MS = 60_000;
const ASYA_SESSION_STATES = Object.freeze(['off', 'listening', 'transmitting', 'paused', 'error']);
const CONVERSATION_STATES = new Set(ASYA_SESSION_STATES);
const PRACTICE_SCREENS = new Set([
  'aisy-practice', 'scr2', 'scr3', 'scr4', 'scr7', 'scr8', 'scr9',
  'scr12', 'scr13', 'scr14', 'scr15',
]);
const DIAGNOSTIC_SCREENS = new Set(['scr10', 'aisy-plan']);
const STRICT_HELP_REFUSAL = 'В диагностике и полном пробнике Ася не подсказывает ответы. Могу помочь с таймером, навигацией или технической ошибкой.';

function boundedTimeout(value) {
  const timeout = Number(value);
  return Number.isSafeInteger(timeout) && timeout >= 10_000 && timeout <= 10 * 60_000
    ? timeout : DEFAULT_TIMEOUT_MS;
}

function exactWakeName(value) {
  return /^\s*ася(?:$|[\s,!.?:;—-])/iu.test(String(value || ''));
}

function projectAsyaContext({ screenId = '', diagnosticActive = false, mockActive = false } = {}) {
  if (screenId === 'scr5' || screenId === 'scr6' || screenId === 'aisy-workshop' || !screenId) {
    return Object.freeze({ id: 'unavailable', available: false, answerHelpAllowed: false, voiceBridgeAllowed: false });
  }
  if (screenId === 'scr16' || mockActive) {
    return Object.freeze({ id: 'mock', available: true, answerHelpAllowed: false, voiceBridgeAllowed: false });
  }
  if (DIAGNOSTIC_SCREENS.has(screenId) && diagnosticActive) {
    return Object.freeze({ id: 'diagnostic', available: true, answerHelpAllowed: false, voiceBridgeAllowed: false });
  }
  if (PRACTICE_SCREENS.has(screenId)) {
    return Object.freeze({ id: 'practice', available: true, answerHelpAllowed: true, voiceBridgeAllowed: true });
  }
  const id = screenId === 'scr1' ? 'today'
    : screenId === 'aisy-ege' ? 'ege-hub'
      : screenId === 'scr10' ? 'progress'
        : screenId === 'scr11' ? 'profile' : 'learning';
  return Object.freeze({ id, available: true, answerHelpAllowed: true, voiceBridgeAllowed: false });
}

function authorizeAsyaRequest(context, request = {}) {
  if (!context?.available) {
    return Object.freeze({ allowed: false, reason: 'Ася доступна только после входа в учебную часть Aisy.space.' });
  }
  const kind = String(request.kind || 'answer');
  if (!context.answerHelpAllowed && !['technical', 'timer', 'navigation'].includes(kind)) {
    return Object.freeze({ allowed: false, reason: STRICT_HELP_REFUSAL });
  }
  return Object.freeze({ allowed: true, reason: '' });
}

function classifyAsyaRequest(value) {
  const text = String(value || '').trim().toLocaleLowerCase('ru-RU');
  if (/(?:микрофон|звук|сеть|ошибк|не работает|завис|пропал)/u.test(text)) return Object.freeze({ kind: 'technical', text });
  if (/(?:таймер|сколько остал|времен)/u.test(text)) return Object.freeze({ kind: 'timer', text });
  if (/(?:как вернут|как открыт|где |перейт|навигац)/u.test(text)) return Object.freeze({ kind: 'navigation', text });
  return Object.freeze({ kind: 'answer', text });
}

function freezeConversation(value) {
  return Object.freeze({ ...value });
}

function createAsyaConversation({ now = Date.now(), timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  return freezeConversation({
    state: 'off',
    active: false,
    disclosureAccepted: false,
    microphoneEnabled: false,
    timeoutMs: boundedTimeout(timeoutMs),
    lastActivityAt: Number(now) || 0,
    timeoutAt: null,
    error: null,
  });
}

function reduceAsyaConversation(current, event = {}, now = Date.now()) {
  const conversation = current && CONVERSATION_STATES.has(current.state)
    ? current : createAsyaConversation({ now });
  const at = Number(now) || 0;
  const next = (changes) => freezeConversation({ ...conversation, ...changes, lastActivityAt: at });
  if (conversation.timeoutAt != null && at >= conversation.timeoutAt
    && !['finish', 'leave', 'microphone-off'].includes(event.type)) {
    return next({ state: 'paused', active: false, microphoneEnabled: false, timeoutAt: null, error: null });
  }
  switch (event.type) {
    case 'open':
      return next({ state: conversation.state === 'paused' ? 'paused' : 'off', error: null });
    case 'accept-disclosure':
      return next({ disclosureAccepted: true, error: null });
    case 'microphone-on':
      if (!conversation.disclosureAccepted) {
        return next({ state: 'error', error: 'DISCLOSURE_REQUIRED', microphoneEnabled: false });
      }
      return next({
        state: 'listening', active: false, microphoneEnabled: true,
        timeoutAt: at + conversation.timeoutMs, error: null,
      });
    case 'speech': {
      if (!conversation.microphoneEnabled || conversation.state === 'off') return conversation;
      if (!conversation.active && !exactWakeName(event.text)) return conversation;
      return next({
        state: 'transmitting', active: true,
        timeoutAt: at + conversation.timeoutMs, error: null,
      });
    }
    case 'keyboard-speech': {
      if (!conversation.active && !exactWakeName(event.text)) return conversation;
      return next({
        state: 'transmitting', active: true,
        timeoutAt: at + conversation.timeoutMs, error: null,
      });
    }
    case 'ready':
      if (!conversation.microphoneEnabled && !conversation.active) return conversation;
      return next({
        state: 'listening', timeoutAt: at + conversation.timeoutMs, error: null,
      });
    case 'pause':
    case 'timeout':
      return next({ state: 'paused', active: false, microphoneEnabled: false, timeoutAt: null, error: null });
    case 'microphone-off':
      return next({ state: 'paused', active: false, microphoneEnabled: false, timeoutAt: null, error: null });
    case 'finish':
    case 'leave':
      return next({ state: 'off', active: false, microphoneEnabled: false, timeoutAt: null, error: null });
    case 'error':
      return next({
        state: 'error', active: false, microphoneEnabled: false, timeoutAt: null,
        error: String(event.code || 'ASYA_UNAVAILABLE'),
      });
    default:
      return conversation;
  }
}

function diagnosticIsActive(document) {
  const section = document.getElementById('adaptive_diagnostic');
  if (!section || section.hidden) return false;
  const form = document.getElementById('adaptive_diagnostic_form');
  const complete = document.getElementById('adaptive_diagnostic_complete');
  if (form && complete) return form.hidden === false || complete.hidden === false;
  return Boolean(section.dataset.diagnosticId);
}

function contextualReply(document, context, request, authorization) {
  if (!authorization.allowed) return authorization.reason;
  if (request.kind === 'timer') {
    const timer = document.getElementById('ege_mock_timer');
    const value = timer?.textContent?.replace(/\s+/gu, ' ')?.trim();
    return value && value !== '—' ? `На таймере: ${value}.` : 'Таймер сейчас не показан.';
  }
  if (request.kind === 'navigation') {
    return context.id === 'mock'
      ? 'Используйте кнопку «Назад в раздел ЕГЭ»: ответы и сохранённое состояние останутся в попытке.'
      : 'Верхние разделы — Сегодня, Практика, ЕГЭ, Прогресс и Профиль. На глубоком экране есть кнопка возврата в его раздел.';
  }
  if (request.kind === 'technical') {
    return 'Закройте голосовую сессию, проверьте сеть и разрешение микрофона, затем повторите. Текущее задание не сбрасывается.';
  }
  return context.id === 'practice'
    ? 'В практике Ася может разобрать проверенную ошибку. Кнопка голосового разбора появится рядом с такой ошибкой.'
    : 'Ася помогает с планом, навигацией и объяснением после проверки. Ответ за ученика не выбирается.';
}

function installAsyaAssistant({
  document, currentScreen, registerRouteHook, getOwner = () => '', registerAuthorityReset = () => {},
  liveFactory = createAsyaLiveConversation,
} = {}) {
  const frame = document?.getElementById('frame');
  if (!frame || typeof currentScreen !== 'function' || typeof registerRouteHook !== 'function') throw new Error('Asya assistant requires the learner shell');
  if (document.getElementById('asya-assistant')) return null;
  const launcher = document.getElementById('asya-launcher') || document.createElement('button');
  if (!launcher.id) {
    launcher.id = 'asya-launcher'; launcher.type = 'button'; launcher.className = 'asya-launcher';
    launcher.setAttribute('aria-label', 'Открыть Асю'); launcher.setAttribute('aria-haspopup', 'dialog');
    launcher.innerHTML = '<img src="/assets/asya/listen-portrait-320.webp" alt="" width="34" height="34"><span>Ася</span>';
  }
  const root = document.createElement('div');
  root.id = 'asya-assistant'; root.className = 'asya-assistant'; root.hidden = true;
  root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-labelledby', 'asya-title');
  root.innerHTML = `<button class="asya-assistant__backdrop" type="button" tabindex="-1" aria-label="Закрыть Асю"></button>
    <section class="asya-assistant__panel aisy-surface">
      <header class="asya-assistant__header"><div><h2 id="asya-title">Поговорим с Асей</h2></div><button id="asya-close" class="asya-assistant__close" type="button" aria-label="Завершить разговор с Асей"><span aria-hidden="true">×</span></button></header>
      <div class="asya-assistant__presence"><div id="asya-illustration" class="asya-assistant__art"></div><div class="asya-assistant__note"><p id="asya-context" class="asya-assistant__context"></p><div id="asya-state" class="asya-assistant__state" data-state="off" role="status" aria-live="polite" aria-atomic="true"></div></div></div>
      <p id="asya-transmission" class="asya-assistant__disclosure">После начала разговора голос передаётся xAI. Aisy не сохраняет исходное аудио или полный текст разговора. Микрофон выключается при закрытии панели или уходе из приложения.</p>
      <p id="asya-capability" class="asya-assistant__disclosure"></p>
      <div id="asya-consent" class="asya-assistant__consent-panel" hidden>
        <p class="asya-assistant__disclosure">Во время разговора голос и введённые реплики передаются внешнему AI-провайдеру xAI. Aisy не сохраняет исходное аудио и полный текст разговора. Микрофон включится отдельной кнопкой и не работает в фоне. <a href="/privacy.html" target="_blank" rel="noopener">Политика приватности</a></p>
        <label class="asya-assistant__consent"><input id="asya-disclosure" type="checkbox"><span>Разрешаю обработку моего голоса по текущей политике</span></label>
        <button id="asya-save-consent" class="aisy-button aisy-button--secondary" type="button" disabled>Сохранить согласие</button>
      </div>
      <div class="asya-assistant__voice-actions"><button id="asya-microphone" class="aisy-button asya-assistant__microphone" type="button" disabled>Начать разговор</button><button id="asya-refresh" class="aisy-button aisy-button--secondary" type="button">Обновить доступность</button></div>
      <div id="asya-transcript" class="asya-assistant__transcript" role="log" aria-label="Реплики текущего разговора" aria-live="polite"></div>
      <form id="asya-keyboard" class="asya-assistant__keyboard"><label for="asya-input">Реплика в разговоре или помощь с приложением</label><div><input id="asya-input" maxlength="1000" autocomplete="off"><button type="submit" class="aisy-button aisy-button--secondary">Отправить</button></div><p id="asya-keyboard-hint">До подключения здесь доступны только навигация, таймер и техническая помощь. Alt+A — открыть Асю.</p></form>
      <p id="asya-reply" class="asya-assistant__reply" role="status" aria-live="polite"></p>
      <button id="asya-finish" class="aisy-button aisy-button--secondary asya-assistant__finish" type="button">Завершить разговор</button>
    </section>`;
  if (!launcher.isConnected) frame.append(launcher);
  frame.append(root);
  const node = selector => root.querySelector(selector);
  const microphone = node('#asya-microphone'), disclosure = node('#asya-disclosure'), input = node('#asya-input');
  let returnFocus = null, state = { phase: 'off', capability: null, error: '', session: null, captions: [] };
  const motionPreference = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const presenceAnimations = new Set();
  function stopPresenceMotion() { presenceAnimations.forEach(animation => animation.cancel()); presenceAnimations.clear(); }
  function revealPresence() {
    stopPresenceMotion();
    if (root.hidden || document.hidden || motionPreference?.matches) return;
    const sheet = node('.asya-assistant__note');
    if (!sheet?.animate) return;
    const animation = sheet.animate([{clipPath:'inset(8px 0 0 0 round 12px)',transform:'translateY(10px)',boxShadow:'2px 3px 8px rgb(91 49 35 / 4%)'}, {clipPath:'inset(0 0 0 0 round 12px)',transform:'translateY(0)',boxShadow:'6px 10px 22px rgb(91 49 35 / 12%)'}], {duration:360,easing:'cubic-bezier(.16,1,.3,1)'});
    presenceAnimations.add(animation);
    animation.finished.then(() => presenceAnimations.delete(animation), () => presenceAnimations.delete(animation));
  }
  function contextNow() {
    const screenId = currentScreen();
    return projectAsyaContext({ screenId, diagnosticActive: diagnosticIsActive(document), mockActive: screenId === 'scr16' });
  }
  const live = liveFactory({ getOwner, onChange: next => { state = next; render(); } });
  function render() {
    const context = contextNow(), phase = state.phase;
    const active = Boolean(state.session), busy = ['checking', 'connecting', 'microphone-permission', 'saving-consent'].includes(phase);
    const visualState = {checking:'connecting','saving-consent':'connecting','microphone-permission':'connecting','audio-blocked':'paused',thinking:'transmitting'}[phase] || phase;
    const changed = root.dataset.state !== visualState;
    root.dataset.state = visualState; root.dataset.conversationActive = String(active); root.setAttribute('aria-busy', String(busy));
    node('.asya-assistant__panel').setAttribute('aria-busy', String(busy));
    const labels = {
      off: 'Микрофон выключен.', checking: 'Проверяю доступность голоса…', connecting: 'Подключаю голосовой сервис…',
      'saving-consent': 'Сохраняю ваш выбор…', 'microphone-permission': 'Разрешите микрофон в запросе браузера.',
      listening: 'Слушаю. Можно говорить по-английски или задать вопрос о подготовке.', thinking: 'Думаю над вашей репликой…',
      speaking: 'Ася говорит.', paused: 'Разговор завершён. Микрофон выключен.', 'audio-blocked': 'Браузер приостановил звук. Нажмите «Включить звук».',
      error: state.error || 'Не удалось подключить голос.',
    };
    node('#asya-state').textContent = labels[phase] || labels.off;
    node('#asya-state').dataset.state = visualState; node('#asya-state').setAttribute('aria-busy', String(busy));
    node('#asya-context').textContent = context.answerHelpAllowed
      ? 'Практикуем английский и обсуждаем подготовку. Разбор конкретной ошибки — рядом с её результатом.'
      : STRICT_HELP_REFUSAL;
    node('#asya-transmission').textContent = active ? 'Голос передаётся xAI только в этом разговоре.' : 'После начала разговора голос передаётся xAI. Aisy не сохраняет исходное аудио или полный текст разговора. Микрофон выключается при закрытии панели или уходе из приложения.';
    node('#asya-capability').textContent = !context.answerHelpAllowed ? 'Разговор недоступен во время диагностики или пробника.'
      : state.capability?.reasons?.length ? state.capability.reasons.map(reason => reason.message).join(' ')
        : state.capability ? `Доступно до ${Math.ceil(state.capability.session_seconds / 60)} мин за разговор. Микрофон включится только после нажатия. После закрытия Ася не помнит этот разговор; оценки в прогресс не добавляются.` : '';
    node('#asya-consent').hidden = !context.answerHelpAllowed || !state.capability?.consent_required || active;
    node('#asya-save-consent').disabled = busy || !disclosure.checked;
    disclosure.disabled = busy;
    microphone.disabled = busy || (!active && (!state.capability?.available || !context.answerHelpAllowed));
    microphone.textContent = phase === 'audio-blocked' ? 'Включить звук' : active ? 'Остановить разговор' : 'Начать разговор';
    microphone.setAttribute('aria-pressed', String(active)); microphone.setAttribute('aria-busy', String(busy));
    node('#asya-refresh').hidden = active; node('#asya-refresh').disabled = busy;
    input.disabled = active && ['thinking', 'speaking', 'connecting', 'microphone-permission'].includes(phase);
    node('#asya-keyboard-hint').textContent = active && !state.capability?.text_allowed ? 'Для реплик с клавиатуры нужно отдельное согласие на обработку текста в настройках приватности профиля. Голосовой разговор доступен.' : active ? 'Можно ответить голосом или написать. Реплики передаются xAI в этой сессии; имя «Ася» повторять не нужно.' : 'До подключения здесь доступны только навигация, таймер и техническая помощь. Alt+A — открыть Асю.';
    const transcript = node('#asya-transcript');
    const followLatest = transcript.hidden || !transcript.textContent
      || transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight < 40;
    const captionText = state.captions.map(item => `${item.role === 'user' ? 'Вы' : 'Ася'}: ${item.text}`).join('\n\n');
    const captionsChanged = transcript.textContent !== captionText;
    if (captionsChanged) transcript.textContent = captionText;
    transcript.hidden = !state.captions.length;
    if (captionsChanged && followLatest) transcript.scrollTop = transcript.scrollHeight;
    const scene = {off:'access',listening:'listen-portrait',transmitting:'thinking',connecting:'thinking',speaking:'explain',paused:'pause',error:'recovery'}[visualState] || 'access';
    setIllustration(node('#asya-illustration'), scene, {size:'section'});
    if (changed) revealPresence();
  }
  function open() {
    const EventClass = document.defaultView?.CustomEvent || globalThis.CustomEvent;
    if (typeof document.dispatchEvent === 'function' && typeof EventClass === 'function'
      && !document.dispatchEvent(new EventClass('asya:before-open', { cancelable: true }))) return;
    if (document.body?.dataset.writingLearningControl === 'true'
      && document.body.dataset.writingLearningAssisted !== 'true') return;
    const privacySheet = document.getElementById('privacySheet');
    if (privacySheet?.classList.contains('open')) { privacySheet.querySelector('button:not([disabled]), input:not([disabled])')?.focus(); return; }
    if (!contextNow().available) return;
    returnFocus = document.activeElement; root.hidden = false; launcher.setAttribute('aria-expanded', 'true');
    node('#asya-reply').textContent = ''; disclosure.checked = false;
    render(); revealPresence(); node('#asya-close').focus();
    if (contextNow().answerHelpAllowed) void live.refresh();
  }
  function close(_type = 'finish', { restoreFocus = true } = {}) {
    void live.stop(); stopPresenceMotion(); root.hidden = true; launcher.setAttribute('aria-expanded', 'false');
    node('#asya-reply').textContent = ''; input.value = ''; disclosure.checked = false;
    const target = restoreFocus ? returnFocus : null; returnFocus = null; target?.focus?.();
  }
  document.addEventListener('writing-learning:control', event => {
    if (event.detail?.active === true && event.detail?.assisted !== true && !root.hidden)
      close('pause', { restoreFocus: false });
  });
  disclosure.addEventListener('change', render);
  node('#asya-save-consent').addEventListener('click', () => { if (disclosure.checked) void live.consent(); });
  node('#asya-refresh').addEventListener('click', () => { if (contextNow().answerHelpAllowed) void live.refresh(); });
  microphone.addEventListener('click', () => {
    if (!contextNow().answerHelpAllowed) return;
    if (state.phase === 'audio-blocked') void live.resumeAudio();
    else if (state.session) void live.stop({ phase: 'paused' });
    else void live.start();
  });
  node('#asya-keyboard').addEventListener('submit', event => {
    event.preventDefault(); const value = input.value.trim(); if (!value) return;
    const context = contextNow(), request = classifyAsyaRequest(value), authorization = authorizeAsyaRequest(context, request);
    if (!authorization.allowed) node('#asya-reply').textContent = authorization.reason;
    else if (state.session && live.sendText(value)) { input.value = ''; node('#asya-reply').textContent = ''; }
    else if (request.kind !== 'answer') { node('#asya-reply').textContent = contextualReply(document, context, request, authorization); input.value = ''; }
    else node('#asya-reply').textContent = state.session && !state.capability?.text_allowed ? 'Обработка текста не разрешена. Разрешите её в настройках приватности профиля, затем обновите доступность.' : state.session ? 'Дождитесь ответа Аси и отправьте реплику снова.' : 'Чтобы обсуждать английский с Асей, подключите разговор выше. Здесь без подключения доступна только помощь с приложением.';
  });
  function trapFocus(event) {
    if (event.key === 'Escape') { event.preventDefault(); close(); return; }
    if (event.key !== 'Tab') return;
    const panel = root.querySelector('.asya-assistant__panel');
    const controls = [...(panel?.querySelectorAll('button,input,select,a[href],textarea') || [])].filter(control => !control.disabled && control.offsetParent !== null);
    const first = controls[0], last = controls.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }
  launcher.addEventListener('click', open);
  for (const selector of ['.asya-assistant__backdrop', '#asya-close', '#asya-finish']) node(selector).addEventListener('click', () => close());
  root.addEventListener('keydown', trapFocus);
  document.addEventListener('keydown', event => { if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLocaleLowerCase('en-US') === 'a') { event.preventDefault(); if (root.hidden) open(); else input.focus(); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden && !root.hidden) close('leave'); });
  motionPreference?.addEventListener?.('change', () => { if (motionPreference.matches) stopPresenceMotion(); });
  registerRouteHook((screenId, previousScreenId) => { launcher.hidden = !contextNow().available; if (screenId !== previousScreenId && !root.hidden) close('leave'); });
  registerAuthorityReset(() => close('leave', { restoreFocus: false }));
  launcher.hidden = !contextNow().available; render();
  return Object.freeze({launcher,root,open,close,conversation:()=>state,context:contextNow});
}

export {
  ASYA_WAKE_NAME,
  ASYA_SESSION_STATES,
  authorizeAsyaRequest,
  classifyAsyaRequest,
  createAsyaConversation,
  exactWakeName,
  installAsyaAssistant,
  projectAsyaContext,
  reduceAsyaConversation,
};
