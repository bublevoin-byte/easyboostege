const TODAY_DURATIONS = Object.freeze([10, 20, 30, 40]);
const MIN_ADAPTIVE_DURATION = 15;
const MAX_ADAPTIVE_DURATION = 120;

export function createTodayDiagnosticDeferral(storageProvider) {
  const choices = new Map();
  const keyFor = (authority) => `easyboost.today.diagnostic-deferred.v1:${encodeURIComponent(authority.owner)}:g${authority.ownerGeneration}`;
  return {
    read(authority) {
      const key = keyFor(authority);
      if (choices.has(key)) return choices.get(key);
      try { return storageProvider().getItem(key) === 'true'; } catch (_) { return false; }
    },
    set(authority, deferred) {
      const key = keyFor(authority);
      choices.set(key, Boolean(deferred));
      try {
        if (deferred) storageProvider().setItem(key, 'true');
        else storageProvider().removeItem(key);
      } catch (_) {}
    },
    reset(authority) { if (authority) choices.delete(keyFor(authority)); else choices.clear(); },
  };
}

function isAdaptiveDuration(value) {
  return Number.isInteger(value)
    && value >= MIN_ADAPTIVE_DURATION
    && value <= MAX_ADAPTIVE_DURATION
    && value % 5 === 0;
}

const MODULE_LABELS = Object.freeze({
  vocabulary: 'Слова',
  grammar: 'Грамматика',
  reading: 'Чтение',
  listening: 'Аудирование',
  writing: 'Письмо',
  speaking: 'Говорение',
  exam: 'ЕГЭ',
});

const DESTINATION_LABELS = Object.freeze({
  reading: 'Эдинбург',
  listening: 'Ливерпуль',
  writing: 'Оксфорд',
  speaking: 'Лондон',
  vocabulary: 'Словарь',
  grammar: 'Грамматика',
});

const REASON_LABELS = Object.freeze({
  high_uncertainty: 'здесь пока мало самостоятельных результатов',
  due_review: 'этот навык пора повторить',
  critical_retention_expiry: 'важно освежить навык до потери прогресса',
  target_gap: 'план видит здесь главный пробел до цели',
  high_ege_impact: 'этот навык сильно влияет на результат ЕГЭ',
  deadline_pressure: 'экзамен приближается',
  maintenance: 'план помогает не потерять уже освоенный навык',
});

const RECOVERY_STATES = Object.freeze({
  loading: {
    title: 'Собираем план на сегодня',
    message: 'Проверяем прогресс и незавершённые занятия.',
    recovery: { kind: 'retry', label: 'Повторить' },
  },
  empty: {
    title: 'План ещё не собран',
    message: 'Укажите цель ЕГЭ, дату и доступное время — после этого план соберёт первый маршрут.',
    recovery: { kind: 'open-plan', label: 'Настроить цель' },
  },
  offline: {
    title: 'Нет сети',
    message: 'Актуальный план сейчас не проверить. Короткая практика остаётся доступной.',
    recovery: { kind: 'quick-practice', label: 'Практика офлайн' },
  },
  access: {
    title: 'Доступ нужно обновить',
    message: 'План и новое занятие недоступны, пока доступ не будет подтверждён.',
    recovery: { kind: 'open-profile', label: 'Открыть профиль' },
  },
  error: {
    title: 'Не удалось загрузить план',
    message: 'Прогресс не потерян. Повторите загрузку или вернитесь позже.',
    recovery: { kind: 'retry', label: 'Повторить' },
  },
});

function selectedDuration(value, fallback) {
  if (value === 10 || isAdaptiveDuration(value)) return value;
  if (fallback === 10 || isAdaptiveDuration(fallback)) return fallback;
  return 20;
}

function durationChoices(selected) {
  return TODAY_DURATIONS.includes(selected)
    ? [...TODAY_DURATIONS]
    : [...TODAY_DURATIONS, selected].sort((left, right) => left - right);
}

function dateTimeFormat(locale, options, timeZone) {
  return new Intl.DateTimeFormat(locale, timeZone ? { ...options, timeZone } : options);
}

function calendarContext(now, timeZone) {
  const value = Number.isFinite(Number(now)) ? Number(now) : Date.now();
  return dateTimeFormat('ru-RU', {
    weekday: 'long', day: 'numeric', month: 'long',
  }, timeZone).format(new Date(value));
}

function localCalendarDay(value, timeZone) {
  const parts = dateTimeFormat('en-CA', {
    year: 'numeric', month: '2-digit', day: '2-digit',
  }, timeZone).formatToParts(new Date(value));
  const read = (type) => Number(parts.find((part) => part.type === type)?.value);
  return { year: read('year'), month: read('month'), day: read('day') };
}

function countdown(goal, now, timeZone) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(String(goal?.examDate || ''));
  if (!match) return { days: null, label: 'Дата цели пока не указана' };
  const today = localCalendarDay(Number(now || Date.now()), timeZone);
  const examDay = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const todayDay = Date.UTC(today.year, today.month - 1, today.day);
  const days = Math.round((examDay - todayDay) / 86_400_000);
  if (days < 0) return { days: null, label: 'Выбранная дата прошла' };
  return { days, label: days === 0 ? 'Выбранная дата — сегодня' : `До выбранной даты — ${days} дн.` };
}

function diagnosticProjection(input) {
  if (input.overview?.access?.capabilities?.shortDiagnostic === false) return {
    visible: false, state: 'unavailable', action: null, blocksAdaptive: false,
  };
  const active = input.diagnostic?.diagnostic;
  const initialNeeded = input.overview?.profile?.needsDiagnostic === true;
  const refreshDue = input.overview?.retention?.rediagnostic?.due === true;
  if (input.source === 'offline' && (active || initialNeeded || refreshDue)) return {
    visible: true,
    state: 'offline',
    title: 'Диагностика доступна онлайн',
    copy: 'Сохранённая копия не подтверждает текущий статус. Подключитесь к сети, чтобы проверить диагностику.',
    action: null,
    blocksAdaptive: false,
  };
  if (active?.status === 'expired') return {
    visible: true,
    state: 'expired',
    title: 'Срок диагностики истёк',
    copy: 'Ответы из закрытой попытки не станут оценкой. Новую попытку можно начать, когда будет удобно.',
    action: { kind: 'open-diagnostic', label: 'Начать заново' },
    blocksAdaptive: initialNeeded,
  };
  if (active) return {
    visible: true,
    state: 'active',
    title: 'Диагностика начата',
    copy: 'Продолжите с того же места. План обновится только после завершения.',
    action: { kind: 'open-diagnostic', label: 'Продолжить диагностику' },
    blocksAdaptive: initialNeeded,
  };
  if (!initialNeeded && !refreshDue) return {
    visible: false, state: 'complete', action: null, blocksAdaptive: false,
  };
  if (input.diagnosticDeferred) return {
    visible: true,
    state: 'deferred',
    title: 'План пока предварительный',
    copy: initialNeeded
      ? 'Пропуск — это не оценка: маршрут будет уточняться по самостоятельным результатам.'
      : 'План остаётся доступен. К диагностике можно вернуться позже.',
    action: { kind: 'open-diagnostic', label: 'Вернуться к диагностике' },
    blocksAdaptive: initialNeeded,
  };
  return {
    visible: true,
    state: 'recommended',
    title: 'Уточните маршрут',
    copy: initialNeeded
      ? 'Короткая диагностика даст плану больше самостоятельных данных. Её можно отложить.'
      : 'После перерыва можно обновить профиль. Ваш план доступен и без повторной диагностики.',
    action: { kind: 'open-diagnostic', label: initialNeeded ? 'Пройти диагностику' : 'Уточнить маршрут' },
    blocksAdaptive: initialNeeded,
  };
}

function savedWritingProjection(draft) {
  if (![37, 38].includes(draft?.taskType) || typeof draft.taskId !== 'string' || !draft.taskId.trim()
    || typeof draft.key !== 'string' || !new RegExp(`^d${draft.taskType}_(0|[1-9]\\d*)$`, 'u').test(draft.key)) return null;
  const email = draft.taskType === 37;
  return {
    title: email ? 'Сохранённое письмо' : 'Сохранённый проект',
    reason: `В задании ${draft.taskType} есть сохранённый текст. Можно вернуться к нему в редакторе.`,
    estimatedMinutes: null,
    ctaLabel: email ? 'Продолжить письмо' : 'Продолжить проект',
    outcome: 'Откроется то же задание с сохранённым текстом.',
    action: { kind: 'continue-writing-draft', draftKey: draft.key, taskType: draft.taskType,
      taskId: draft.taskId, adaptiveMinutes: null },
  };
}

// Today delegates editing to the existing Writing screen. Navigation owns its own revision after
// Today leaves, so the commit guard retains owner/task checks rather than a disposed Today view.
export async function launchTodayWritingDraft(action, {
  isCurrent, isOwnerCurrent, readDrafts, loadTarget, navigate,
}) {
  const currentDraft = () => readDrafts().some((draft) => draft.key === action?.draftKey
    && draft.taskType === action.taskType && draft.taskId === action.taskId);
  if (action?.kind !== 'continue-writing-draft' || !isCurrent() || !currentDraft()) return false;
  const target = await loadTarget();
  const allowed = () => {
    if (!isOwnerCurrent() || !currentDraft()) return false;
    const active = target.active();
    return !active || (active.module === 'writing' && active.activityId === 'writing_' + action.taskType
      && active.contentRef === action.taskId);
  };
  if (!isCurrent() || !allowed()) return false;
  navigate('scr8', (canCommit) => {
    if (canCommit() && allowed()) target.launchWritingTask(action.taskType, action.taskId);
  }, { beforeCommit: allowed });
  return true;
}

function workDestination(block) {
  if (!block || block.kind === 'break' || !DESTINATION_LABELS[block.module]) return null;
  return { module: block.module, activityId: block.activityId, contentRef: block.contentRef };
}

function activeBlock(input) {
  const blockId = input.execution?.currentBlockId || input.session?.currentBlockId;
  return input.session?.blocks?.find((block) => block.id === blockId);
}

function recommendationProjection(input, minutes, diagnostic) {
  const exam = projectTodayExam(input.exam);
  if (exam) return exam;
  const session = input.session;
  if (session && ['created', 'in_progress', 'planned', 'active', 'paused'].includes(session.status)) {
    const block = activeBlock(input);
    const destination = workDestination(block);
    const place = destination && DESTINATION_LABELS[destination.module];
    return {
      title: block?.activityLabel || 'Продолжить текущее занятие',
      reason: place
        ? `${place}. Вы уже начали этот маршрут — прогресс и место в нём сохранены.`
        : 'Вы уже начали этот маршрут — прогресс и место в нём сохранены.',
      estimatedMinutes: session.durationMinutes || null,
      ctaLabel: 'Продолжить занятие',
      outcome: 'После следующего блока прогресс сохранится, а план покажет следующий шаг.',
      action: {
        kind: 'continue-adaptive-session', sessionId: session.id,
        adaptiveMinutes: session.durationMinutes || null, destination,
      },
    };
  }

  const provisional = diagnostic.blocksAdaptive === true;
  const adaptiveAvailable = input.overview?.access?.capabilities?.adaptivePlan !== false;
  const offline = input.source === 'offline';
  const savedWriting = savedWritingProjection(input.writingDraft);
  const refreshDue = input.overview?.retention?.rediagnostic?.due === true;
  const offerRefresh = refreshDue && !savedWriting && minutes !== 10;
  if (!offline && diagnostic.action && ((!input.diagnosticDeferred && (provisional || offerRefresh))
    || (savedWriting && diagnostic.state === 'active'))) return {
    title: diagnostic.state === 'active' ? 'Продолжим знакомство с вашим уровнем'
      : provisional ? 'Начнём с короткой диагностики' : 'Уточним маршрут после перерыва',
    reason: provisional
      ? 'Пока профиль предварительный: самостоятельные ответы помогут выбрать первый учебный шаг.'
      : 'Повторная диагностика учтёт изменения после перерыва. Её можно отложить и перейти к практике.',
    estimatedMinutes: input.diagnostic?.diagnostic?.estimatedMinutes || 15,
    ctaLabel: diagnostic.action.label,
    outcome: 'Получите предварительный профиль; это ориентир для подготовки, а не официальный балл ЕГЭ.',
    action: { kind: 'open-diagnostic', adaptiveMinutes: null },
  };
  if (savedWriting && !input.diagnostic?.diagnostic) return savedWriting;
  if (savedWriting && diagnostic.state === 'expired') return savedWriting;
  if (minutes === 10 || provisional || !adaptiveAvailable || offline) return {
    title: 'Быстрая практика слов',
    reason: offline
      ? 'Пока нет сети, доступна только локальная практика; сохранённый план не выдаём за актуальный.'
      : provisional
      ? 'План пока предварительный: завершённая практика даст ему честные данные.'
      : 'Короткое повторение поможет сохранить учебный ритм.',
    estimatedMinutes: minutes,
    ctaLabel: 'Начать практику',
    outcome: 'Результаты сохранятся и помогут плану уточнить следующий фокус.',
    action: { kind: 'quick-practice', adaptiveMinutes: null },
  };

  const allocations = input.overview?.plan?.allocation?.modules || [];
  const allocation = allocations.filter((candidate) => MODULE_LABELS[candidate?.id]
    && Number(candidate?.percentage) > 0).reduce(function(priority, candidate) {
    return !priority||Number(candidate?.percentage) > Number(priority?.percentage) ? candidate : priority;
  }, null);
  if (!allocation) return {
    title: 'Быстрая практика слов',
    reason: 'План пока не назвал следующий учебный блок, поэтому показываем нейтральную практику без догадок о составе занятия.',
    estimatedMinutes: minutes,
    ctaLabel: 'Начать практику',
    outcome: 'Результат сохранится и даст плану данные для следующей рекомендации.',
    action: { kind: 'quick-practice', adaptiveMinutes: null },
  };
  const firstBlock = input.preview?.durationMinutes === minutes
    ? input.preview.blocks?.find((block) => workDestination(block)) : null;
  const destination = workDestination(firstBlock);
  const focus = MODULE_LABELS[allocation.id];
  const reasonCode = firstBlock?.reasonCodes?.[0] || allocation.reasonCodes?.[0];
  const detail = REASON_LABELS[reasonCode] || 'План выбрал следующий шаг по вашим самостоятельным результатам.';
  return {
    title: firstBlock?.activityLabel || 'Подбираем занятие',
    reason: destination ? `${DESTINATION_LABELS[destination.module]}. ${detail}`
      : `${focus} в фокусе недельного плана. ${detail}`,
    estimatedMinutes: minutes,
    ctaLabel: 'Начать занятие',
    outcome: 'После завершения результаты обновят план и его следующий фокус.',
    action: { kind: 'adaptive-session', adaptiveMinutes: minutes, destination },
  };
}

function sessionRoute(input) {
  const blocks = Array.isArray(input.session?.blocks) ? input.session.blocks : [];
  if (!blocks.length) return null;
  const completed = new Set(Array.isArray(input.execution?.completedBlockIds)
    ? input.execution.completedBlockIds : []);
  const currentId = input.execution?.currentBlockId || input.session?.currentBlockId || null;
  const currentIndex = Math.max(0, blocks.findIndex((block) => block.id === currentId));
  const start = Math.min(Math.max(0, currentIndex - 1), Math.max(0, blocks.length - 3));
  const steps = blocks.slice(start, start + 3).map((block, index) => {
    const state = completed.has(block.id) ? 'complete' : block.id === currentId ? 'current' : 'next';
    const status = state === 'complete' ? 'готово' : state === 'current' ? 'сейчас' : 'дальше';
    const minutes = Number.isFinite(Number(block.plannedMinutes)) ? `${Number(block.plannedMinutes)} мин` : 'по плану';
    return {
      position: Number.isInteger(block.position) ? block.position : start + index + 1,
      label: block.kind === 'break'
        ? 'Перерыв'
        : String(block.activityLabel || MODULE_LABELS[block.module] || 'Учебный блок'),
      detail: `${minutes} · ${status}`,
      state,
    };
  });
  return {
    label: `Маршрут текущего занятия на ${input.session.durationMinutes || '—'} минут`,
    steps,
  };
}

function plannedRoute(input, minutes, recommendation) {
  const current = recommendation.action.kind === 'continue-adaptive-session' ? sessionRoute(input) : null;
  if (current) return current;
  const guidance = recommendation.action.kind === 'open-diagnostic'
    ? 'Начнём с короткой диагностики. Самостоятельные ответы помогут уточнить маршрут.'
    : recommendation.action.kind === 'quick-practice'
      ? `Начните со слов. ${minutes} минут — ориентир, закончить можно в удобный момент.`
      : recommendation.action.kind === 'open-exam'
        ? 'Откройте пробник, чтобы проверить текущее состояние и продолжить работу.'
        : recommendation.action.kind === 'continue-writing-draft'
          ? 'Продолжите сохранённый текст в том же задании. Проверку можно запустить отдельно из редактора.'
        : recommendation.action.destination
          ? 'Откроется указанная работа из вашего плана.'
          : 'Проверяем, какую работу включить первой.';
  return { label: 'Первый шаг', guidance, steps: [] };
}

export function projectTodayExam(exam) {
  const attempt = exam?.source === 'online' ? exam.currentAttempt : null;
  const local = exam?.source === 'offline' ? exam.localContinuation : null;
  if (attempt && !['written_in_progress', 'oral_ready', 'oral_in_progress'].includes(attempt.state)) return null;
  if (!(typeof attempt?.id === 'string' && attempt.id.trim())
    && !(typeof local?.attemptId === 'string' && local.attemptId.trim())) return null;
  return {
    title: local ? 'Сохранённый пробник' : attempt?.state === 'oral_ready' ? 'Осталась устная часть' : 'Вернёмся к пробному ЕГЭ',
    reason: local
      ? 'На устройстве есть сохранённая попытка. Без сети её серверный статус пока не подтверждён.'
      : 'Есть незавершённая попытка. Проверьте её состояние, прежде чем выбирать следующее занятие.',
    estimatedMinutes: null,
    ctaLabel: local ? 'Открыть сохранённый пробник' : 'Открыть текущий пробник',
    outcome: local ? 'Сохранённая копия не подтверждает, сколько времени осталось. Запущенный таймер продолжает идти и без сети.' : attempt?.state === 'oral_ready'
      ? 'Письменная часть завершена. Время устной части начнётся после её отдельного запуска.'
      : 'Запущенный экзаменационный таймер не останавливается при выходе из приложения.',
    action: { kind: 'open-exam', adaptiveMinutes: null },
  };
}

export function projectToday(input = {}) {
  let status = Object.hasOwn(RECOVERY_STATES, input.status) ? input.status : 'ready';
  const adaptiveAvailable = input.overview?.access?.capabilities?.adaptivePlan !== false;
  const missingPlan = input.source !== 'offline' && input.overview && !input.session && adaptiveAvailable
    && input.overview.profile?.needsDiagnostic !== true
    && (!input.overview.goal || !input.overview.plan);
  const diagnostic = diagnosticProjection(input);
  const pendingDiagnostic = diagnostic.action && !input.diagnosticDeferred;
  if (status === 'ready' && missingPlan && !projectTodayExam(input.exam)
    && !savedWritingProjection(input.writingDraft) && !pendingDiagnostic) status = 'empty';
  const minutes = selectedDuration(
    input.selectedMinutes,
    input.preferences?.preferredSessionMinutes,
  );
  const isQuickPractice = minutes === 10;

  if (status !== 'ready') return {
    status,
    greeting: `Здравствуйте${input.displayName ? `, ${input.displayName}` : ''}`,
    context: calendarContext(input.now, input.timeZone),
    state: RECOVERY_STATES[status],
  };

  const recommendation = recommendationProjection(input, minutes, diagnostic);
  const hasCurrentSession = recommendation.action.kind === 'continue-adaptive-session';

  return {
    status,
    greeting: `Здравствуйте${input.displayName ? `, ${input.displayName}` : ''}`,
    context: calendarContext(input.now, input.timeZone),
    duration: {
      visible: !['open-exam', 'continue-writing-draft'].includes(recommendation.action.kind),
      choices: durationChoices(minutes),
      selected: minutes,
      preferenceMinutes: isQuickPractice ? null : minutes,
      help: recommendation.action.kind === 'open-diagnostic'
        ? `Диагностика занимает около ${recommendation.estimatedMinutes} минут. Выбранное время сохранено для занятий.`
        : isQuickPractice
        ? hasCurrentSession
          ? '10 минут — отдельная быстрая практика; длительность текущего занятия не изменится.'
          : 'Быстрая практика на 10 минут не меняет обычную длительность занятия.'
        : hasCurrentSession
        ? `Выбор ${minutes} минут применится к следующему занятию.`
        : recommendation.action.kind === 'quick-practice'
        ? `${minutes} минут — ориентир для практики; она завершится по вашему действию.`
        : `План занятия на ${minutes} минут.`,
    },
    recommendation,
    route: plannedRoute(input, minutes, recommendation),
    diagnostic,
    rhythm: {
      todayMinutes: Math.max(0, Number(input.localProgress?.dayMin) || 0),
      streakDays: Math.max(0, Number(input.localProgress?.streak) || 0),
      weeklyTargetMinutes: Math.max(0, Number(input.overview?.goal?.weeklyMinutes) || 0),
    },
    countdown: countdown(input.overview?.goal, input.now, input.timeZone),
    source: input.source === 'offline' ? 'offline' : 'online',
  };
}
