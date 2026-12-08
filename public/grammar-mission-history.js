import { apiGet, apiIsAuthorityFailure, apiResponseOwner, currentOwnerBinding,
  invalidateLearningAuthority } from './app.js';
import { OWNER_TEST_GRAMMAR_CATALOG_VERSION } from './grammar-mission-review-policy.js';

const labels = {
  training: 'Тренировка', initial: 'Первая проверка', delayed: 'Отложенная проверка',
  guided: 'Тренировка с помощью', independent_pass: 'Самостоятельно применено',
  independent_fail: 'Нужно потренироваться', expired_practice: 'Сохранено как практика',
  partial: 'Часть работы сохранена',
};
const roleLabels = { guided: 'Тренировка', repair: 'Восстановительный пример',
  initial: 'Первая проверка', delayed: 'Отложенная проверка', maintenance: 'Повторение' };
const helpLabels = { context_hint: 'Подсказка о контексте', rule: 'Объяснение правила',
  answer_reveal: 'Показ ответа', context_translation: 'Перевод контекста',
  worked_analogue: 'Разобранный аналог', asya_explanation: 'Объяснение Аси',
  format_help: 'Помощь по формату', accessibility: 'Средство доступности' };
const assistanceLabels = { used: 'с содержательной помощью',
  none_recorded: 'содержательная помощь не зарегистрирована',
  unknown: 'данные о помощи недоступны' };
const planLabels = { pending: 'план ожидает согласования', applied: 'план обновлён',
  conflict: 'план не согласован, работа сохранена', not_applicable: 'выполнено отдельно от плана' };
export function grammarMissionProjectionText(summary) {
  if (!summary || typeof summary !== 'object') return null;
  const result = labels[summary.resultKind] || 'результат сохранён';
  const plan = planLabels[summary.planSync] || 'состояние плана неизвестно';
  const testNotice = summary.catalogVersion === OWNER_TEST_GRAMMAR_CATALOG_VERSION
    ? ' Тестовое содержание; редакторская проверка не завершена.' : '';
  return `Последняя миссия: «${summary.objectiveTitle}» — ${result}; ${plan}. Общая тема и маршрут имеют отдельные шкалы.${testNotice}`;
}
const reasonLabels = { UNKNOWN_LOCAL_HISTORY: 'На этом устройстве не было сохранённых ответов проверки',
  STALE_EVIDENCE: 'Состояние цели изменилось до сохранения результата',
  EXPIRED_PRACTICE: 'Срок выданной проверки истёк' };
const node = (tag, value, className) => {
  const element = document.createElement(tag);
  element.textContent = String(value ?? '');
  if (className) element.className = className;
  return element;
};
const date = (stamp) => Number.isFinite(stamp)
  ? new Date(stamp).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })
  : 'Дата неизвестна';
const answerText = (answer) => answer.action === 'dont_know' ? 'Не знаю'
  : answer.selectedOptionText || (typeof answer.rawAnswer === 'string' ? answer.rawAnswer
    : Object.entries(answer.rawAnswer || {}).map(([slot, value]) => `${slot}: ${value}`).join(' · '));
const acceptedText = (variant) => typeof variant === 'string' ? variant
  : typeof variant === 'object' && variant ? Object.values(variant).join(' · ') : String(variant);

export function createGrammarMissionHistory(root, { visible = () => true } = {}) {
  root.classList.add('gm-history');
  let cursor = null;
  let generation = 0;
  let flight = 0;
  let owner = null;
  let busy = false;
  const heading = node('h2', 'История грамматических миссий', 'grammar-section-title');
  const status = node('p', '', 'grammar-copy');
  status.setAttribute('role', 'status');
  const list = document.createElement('ol');
  list.className = 'progress-work-list';
  const more = node('button', 'Показать ещё', 'profile-quiet-action');
  more.type = 'button';
  more.hidden = true;
  const retry = node('button', 'Повторить загрузку', 'profile-quiet-action');
  retry.type = 'button';
  retry.hidden = true;
  root.replaceChildren(heading, status, list, more, retry);

  function current(token, bound) {
    const now = currentOwnerBinding();
    return token === generation && visible() && now?.username === bound?.username
      && now?.generation === bound?.generation;
  }
  async function request(path, bound) {
    const payload = await apiGet(path, { headers: { 'X-EasyBoost-Expected-Owner': bound.username } });
    if (apiResponseOwner(payload) !== bound.username) {
      await invalidateLearningAuthority({ owner: bound.username, ownerGeneration: bound.generation });
      throw Object.assign(new Error('Owner changed'), { code: 'OWNER_CHANGED' });
    }
    return payload;
  }
  async function localPending(bound, token) {
    try {
      const inspected = await window.EasyBoostGrammarMissionOutbox?.inspect();
      if (!current(token, bound) || !inspected?.ok) return;
      const pending = [...inspected.pending, ...inspected.quarantine];
      for (const entry of pending) {
        const row = document.createElement('li');
        row.className = 'gm-history__pending';
        row.append(node('strong', 'Результат на этом устройстве'),
          node('span', entry.state === 'unknown' ? 'Проверяем подтверждение сервера'
            : entry.state === 'blocked' ? 'Нужна повторная синхронизация'
              : 'Ожидает синхронизации · на других устройствах пока недоступен', 'progress-work__detail'));
        list.prepend(row);
      }
    } catch (_) { /* A missing local queue does not change server history. */ }
  }
  function detailView(detail) {
    const container = document.createElement('div');
    container.className = 'grammar-copy';
    container.append(node('p', `Версия содержания: ${detail.catalogVersion} · политика: ${detail.policyVersion}`));
    if (detail.catalogVersion === OWNER_TEST_GRAMMAR_CATALOG_VERSION) {
      container.append(node('p', 'Тестовое содержание: языковая редакторская проверка ещё не завершена.'));
    }
    if (!detail.detailAvailable) {
      container.append(node('p', 'Подробные ответы больше не хранятся; итог сохранён.'));
      return container;
    }
    if (!detail.answers.length) container.append(node('p', 'Ответов в этой попытке нет.'));
    if (detail.supportKinds?.length) container.append(node('p', `Во время работы отмечено: ${detail.supportKinds.map((kind) => helpLabels[kind] || kind).join(', ')}`));
    if (detail.resultCode) container.append(node('p', `Причина: ${reasonLabels[detail.resultCode] || detail.resultCode}`));
    const answers = document.createElement('ol');
    answers.className = 'gm-review-list';
    for (const answer of detail.answers) {
      const item = document.createElement('li');
      item.className = 'gm-review-row';
      item.append(node('h3', `${roleLabels[answer.role] || answer.role} · ${answer.correct == null ? 'без оценки' : answer.correct ? 'верно' : 'разобрать ответ'}`),
        node('p', `Редакция задания: ${answer.itemRef.itemRevision}`));
      if (answer.noveltyAtIssue === 'new_checkpoint_family') item.append(node('p', 'Семейство задания было новым при выдаче этой проверки.'));
      if (answer.contentAvailable) {
        item.append(node('p', answer.promptRu), node('p', answer.contextEn));
        item.lastChild.lang = 'en';
      } else item.append(node('p', 'Разбор этой редакции задания недоступен. Исходный ответ сохранён без подстановки нового ключа.'));
      const raw = node('p', `Твой ответ: ${answerText(answer)}`);
      raw.lang = answer.action === 'dont_know' ? 'ru' : 'en';
      item.append(raw);
      if (answer.contentAvailable) {
        const accepted = (answer.acceptedVariants || []).map(acceptedText).join(' · ');
        const variants = node('p', `Принятые варианты: ${accepted}`);
        variants.lang = 'en';
        item.append(variants, node('p', answer.feedbackRu?.contextClue || ''),
          node('p', answer.feedbackRu?.principle || ''), node('p', answer.feedbackRu?.change || ''));
      }
      item.append(node('p', answer.supportKinds.length
        ? `Показана помощь: ${answer.supportKinds.map((kind) => helpLabels[kind] || kind).join(', ')}`
        : answer.assisted ? 'Работа с содержательной помощью' : 'Помощь не зарегистрирована'));
      for (const help of answer.shownHelp || []) if (help.text) item.append(node('p', help.text));
      answers.append(item);
    }
    container.append(answers);
    return container;
  }
  function appendSummary(summary, bound, token) {
    const row = document.createElement('li');
    const button = node('button', '', 'progress-work gm-history__item');
    button.type = 'button';
    button.setAttribute('aria-expanded', 'false');
    button.append(node('strong', summary.objectiveTitle),
      node('span', `${labels[summary.workType]} · ${labels[summary.resultKind] || summary.resultKind}`, 'progress-work__detail'),
      node('span', `${date(summary.acceptedAt)} · ${assistanceLabels[summary.assistanceState] || assistanceLabels.unknown} · подтверждено сервером`, 'progress-work__meta'),
      node('span', planLabels[summary.planSync] || 'план: состояние неизвестно', 'progress-work__meta'));
    if (summary.catalogVersion === OWNER_TEST_GRAMMAR_CATALOG_VERSION) {
      button.append(node('span', 'Тестовое содержание · редакторская проверка не завершена',
        'progress-work__meta'));
    }
    const panel = document.createElement('div');
    panel.hidden = true;
    button.addEventListener('click', async () => {
      if (!current(token, bound)) return;
      if (!panel.hidden) { panel.hidden = true; button.setAttribute('aria-expanded', 'false'); return; }
      button.disabled = true;
      panel.replaceChildren(node('p', 'Загружаем разбор…'));
      panel.hidden = false;
      try {
        const detail = await request(`/api/v1/grammar/missions/history/${summary.missionId}`, bound);
        if (current(token, bound)) {
          panel.replaceChildren(detailView(detail));
          button.setAttribute('aria-expanded', 'true');
        }
      } catch (error) {
        if (current(token, bound)) panel.replaceChildren(node('p', apiIsAuthorityFailure(error)
          ? 'Сессия изменилась. Войдите снова.' : 'Не удалось загрузить разбор. Повтори открытие.'));
      } finally { if (current(token, bound)) button.disabled = false; }
    });
    row.append(button, panel);
    list.append(row);
  }
  async function load({ reset = false } = {}) {
    const bound = currentOwnerBinding();
    if (!bound || !visible()) return;
    if (reset || owner?.username !== bound.username || owner?.generation !== bound.generation) {
      generation += 1; flight += 1; busy = false; owner = bound; cursor = null; list.replaceChildren();
    }
    if (busy) return;
    const token = generation;
    const requestFlight = ++flight;
    busy = true; more.disabled = true; retry.hidden = true;
    status.textContent = cursor ? 'Загружаем следующую страницу…' : 'Загружаем историю…';
    try {
      if (!cursor) {
        list.querySelectorAll('.gm-history__pending').forEach((row) => row.remove());
        await localPending(bound, token);
      }
      if (!current(token, bound)) return;
      const page = await request(`/api/v1/grammar/missions/history?limit=10${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, bound);
      if (!current(token, bound)) return;
      page.items.forEach((item) => appendSummary(item, bound, token));
      cursor = page.nextCursor;
      more.hidden = !cursor;
      status.textContent = list.children.length ? '' : 'Подтверждённых миссий пока нет.';
    } catch (error) {
      if (!current(token, bound)) return;
      status.textContent = apiIsAuthorityFailure(error) ? 'Сессия изменилась. Войдите снова.'
        : 'Не удалось загрузить историю. Проверьте сеть и повторите попытку.';
      retry.hidden = false;
    } finally { if (requestFlight === flight) { busy = false; more.disabled = false; } }
  }
  more.addEventListener('click', () => { void load(); });
  retry.addEventListener('click', () => { void load(); });
  return { load, clear() { generation += 1; flight += 1; busy = false; owner = null; cursor = null; list.replaceChildren(); status.textContent = ''; } };
}
