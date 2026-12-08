// The list contains server summaries only. Full answers and feedback are read by writing.js.
const CONTRACT = 'writing-attempt-history-v1';

function sameOwner(first, second) {
  return Boolean(first && second && first.owner === second.owner
    && first.ownerGeneration === second.ownerGeneration);
}

function validId(value) { return Number.isSafeInteger(value) && value > 0; }

export function writingDraftRows(state, banks) {
  return Object.entries(state?.drafts || {}).flatMap(([key, value]) => {
    const match = /^d(37|38)_(0|[1-9]\d*)$/u.exec(key);
    if (!match || typeof value !== 'string' || !value.trim()) return [];
    const taskType = Number(match[1]);
    const index = Number(match[2]);
    const pool = (banks[taskType] || []).concat(state?.writeAi?.['t' + taskType] || []);
    const task = Number.isSafeInteger(index) ? pool[index] : null;
    if (!task || typeof task.id !== 'string' || !task.id) return [];
    const subject = taskType === 37 ? task.from : task.topic;
    const label = typeof subject === 'string' ? subject.trim().slice(0, 80) : '';
    return [{ key, taskType, taskId: task.id,
      title: label ? (taskType === 37 ? 'Письмо для ' : 'Проект: ') + label
        : taskType === 37 ? 'Черновик письма · задание 37' : 'Черновик эссе · задание 38' }];
  });
}

export function writingHistoryPage(payload) {
  if (payload?.contractVersion !== CONTRACT || !Array.isArray(payload.items)
    || payload.items.length > 50
    || (payload.nextBeforeId !== null && !validId(payload.nextBeforeId))) {
    throw new Error('Некорректный ответ истории работ. Попробуйте обновить список.');
  }
  const seen = new Set();
  const items = payload.items.map((item) => {
    if (!validId(item?.attemptId) || seen.has(item.attemptId)
      || !['writing_37', 'writing_38'].includes(item.taskType)
      || typeof item.reviewAvailable !== 'boolean') {
      throw new Error('Некорректная запись истории работ. Попробуйте обновить список.');
    }
    seen.add(item.attemptId);
    const summary = item.reviewAvailable && item.summary;
    const score = summary && Number.isFinite(summary.got) && Number.isFinite(summary.max)
      && summary.max > 0 && summary.got >= 0 && summary.got <= summary.max
      ? `${summary.got} из ${summary.max}` : null;
    const dateValue = item.evaluatedAt || item.createdAt;
    const date = typeof dateValue === 'string' && Number.isFinite(Date.parse(dateValue))
      ? new Date(dateValue).toISOString() : null;
    return {
      attemptId: item.attemptId, taskType: item.taskType,
      title: item.taskType === 'writing_37' ? 'Письмо · задание 37' : 'Эссе · задание 38',
      reviewAvailable: item.reviewAvailable, score, date,
    };
  });
  if (items.some((item, index) => index > 0 && item.attemptId >= items[index - 1].attemptId)
    || (payload.nextBeforeId !== null
      && (!items.length || payload.nextBeforeId !== items.at(-1).attemptId))) {
    throw new Error('Некорректная последовательность истории работ. Обновите список.');
  }
  return { items, nextBeforeId: payload.nextBeforeId };
}

export function createWritingHistoryController({
  captureOwner, isOwnerCurrent, getPage, responseOwner, invalidateOwner,
  isAuthorityFailure, isOffline, presentError, render,
}) {
  let owner = null;
  let request = 0;
  let active = false;
  let pending = false;
  let state = { status: 'idle', items: [], nextBeforeId: null, message: '' };
  const publish = () => render({ ...state, items: [...state.items] });
  const current = (authority, token) => active && token === request
    && sameOwner(owner, authority) && isOwnerCurrent(authority);

  function reset(authority) {
    if (authority && !sameOwner(authority, owner)) return false;
    request += 1;
    active = false;
    pending = false;
    owner = null;
    state = { status: 'idle', items: [], nextBeforeId: null, message: '' };
    publish();
    return true;
  }

  async function load({ more = false } = {}) {
    const authority = captureOwner();
    if (!active || !authority || !isOwnerCurrent(authority) || pending) return false;
    if (!sameOwner(owner, authority)) {
      owner = Object.freeze({ ...authority });
      state = { status: 'idle', items: [], nextBeforeId: null, message: '' };
    }
    const beforeId = more ? state.nextBeforeId : null;
    if (more && beforeId === null) return false;
    const token = ++request;
    pending = true;
    state = { ...state, status: 'loading', message: 'Загружаем сохранённые работы…',
      items: more ? state.items : [], nextBeforeId: more ? beforeId : null };
    publish();
    try {
      const payload = await getPage(beforeId, authority);
      if (!current(authority, token)) return false;
      if (responseOwner(payload) !== authority.owner) {
        await invalidateOwner(authority);
        if (current(authority, token)) reset(authority);
        return false;
      }
      const page = writingHistoryPage(payload);
      if (more && page.items.some((item) => item.attemptId >= beforeId)) {
        throw new Error('Список работ изменился. Обновите историю.');
      }
      const items = [...state.items, ...page.items];
      state = { status: items.length ? 'ready' : 'empty', items,
        nextBeforeId: page.nextBeforeId,
        message: items.length ? 'Сохранённые проверки. Балл относится к отправленной версии ответа.'
          : 'Здесь появятся отправленные ответы и разборы после первой проверки.' };
      publish();
      return true;
    } catch (error) {
      if (!current(authority, token)) return false;
      if (isAuthorityFailure(error)) {
        await invalidateOwner(authority);
        if (current(authority, token)) reset(authority);
        return false;
      }
      state = { ...state, status: isOffline(error) ? 'offline' : 'error',
        message: isOffline(error)
          ? 'Для истории работ нужна сеть. Сохранённые черновики доступны на устройстве.'
          : presentError(error) };
      publish();
      return false;
    } finally {
      if (token === request) pending = false;
    }
  }

  function activate() { active = true; return load(); }
  function deactivate() { active = false; pending = false; request += 1; }
  return { activate, deactivate, load, reset };
}
