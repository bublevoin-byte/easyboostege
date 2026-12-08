import { GRAMMAR_MISSION_STABLE_CRITERIA } from './grammar-mission-domain.js';

const MARKS = Object.freeze([
  { id: GRAMMAR_MISSION_STABLE_CRITERIA.guided, name: 'Разобрали',
    earned: 'Завершили обучение по этой цели.', pending: 'Появится после завершённого обучения.' },
  { id: GRAMMAR_MISSION_STABLE_CRITERIA.independent, name: 'Применил сам',
    earned: 'Прошёл контрольный блок на новых заданиях без помощи.',
    pending: 'Появится после успешной проверки на новых заданиях без помощи.' },
  ...GRAMMAR_MISSION_STABLE_CRITERIA.recall.map((id, index) => ({
    id, name: `Вспомнил позже · ${index + 1}`,
    earned: 'Подтверждено после перерыва на новых заданиях без помощи.',
    pending: 'Появится после самостоятельной отложенной проверки.',
  })),
]);

const STABLE_ID = /^[a-z0-9][a-z0-9._-]{0,119}$/u;

function validAlbum(rewards) {
  const album = rewards?.grammarAlbum;
  if (album?.version !== 1 || !Array.isArray(album.objectives) || album.objectives.length > 100) return null;
  const seen = new Set();
  const objectives = [];
  for (const objective of album.objectives) {
    if (typeof objective?.objectiveId !== 'string' || !STABLE_ID.test(objective.objectiveId)
      || seen.has(objective.objectiveId) || typeof objective.title !== 'string'
      || !objective.title.trim() || objective.title.length > 180
      || !Array.isArray(objective.unlocks) || objective.unlocks.length < 1
      || objective.unlocks.length > MARKS.length) return null;
    seen.add(objective.objectiveId);
    const unlocked = new Map();
    for (const fact of objective.unlocks) {
      if (!MARKS.some((mark) => mark.id === fact?.criterionId)
        || unlocked.has(fact.criterionId) || !Number.isSafeInteger(fact.unlockedAt)
        || fact.unlockedAt < 0) return null;
      unlocked.set(fact.criterionId, fact.unlockedAt);
    }
    objectives.push({ title: objective.title.trim(), unlocked });
  }
  return objectives;
}

function markNode(mark, earned) {
  const item = document.createElement('li');
  item.className = `gm-album__mark${earned ? ' is-earned' : ''}`;
  const name = document.createElement('strong');
  name.textContent = mark.name;
  const detail = document.createElement('span');
  detail.textContent = earned ? mark.earned : mark.pending;
  item.append(name, detail);
  return item;
}

function objectiveNode(objective) {
  const item = document.createElement('li');
  item.className = 'gm-album__objective';
  const title = document.createElement('h3');
  title.textContent = objective.title;
  const marks = document.createElement('ul');
  marks.className = 'gm-album__marks';
  marks.append(...MARKS.slice(0, 2).map((mark) => markNode(mark, objective.unlocked.has(mark.id))));
  const recalls = MARKS.slice(2).filter((mark) => objective.unlocked.has(mark.id));
  if (recalls.length) marks.append(...recalls.map((mark) => markNode(mark, true)));
  item.append(title, marks);
  return item;
}

export function renderGrammarMissionAlbum(root, { state, rewards } = {}) {
  const status = root?.querySelector('#gm_album_status');
  const list = root?.querySelector('#gm_album_list');
  if (!status || !list) return false;
  list.replaceChildren();
  root.dataset.state = state;
  if (state === 'loading') status.textContent = 'Проверяем коллекцию…';
  else if (state === 'offline') status.textContent = 'Нет сети. Проверим коллекцию после подключения.';
  else if (state === 'owner_changed') status.textContent = 'Аккаунт изменился. Открой альбом снова.';
  else if (state === 'unavailable') status.textContent = 'Не удалось загрузить коллекцию. Попробуй снова после подключения.';
  else if (state === 'ready') {
    const objectives = validAlbum(rewards);
    if (!objectives) {
      root.dataset.state = 'unavailable';
      status.textContent = 'Не удалось проверить коллекцию. Попробуй снова позже.';
      return false;
    }
    if (!objectives.length) status.textContent = 'Здесь появятся подтверждённые грамматические цели после занятия.';
    else {
      status.textContent = 'Отметки подтверждены сохранённой работой.';
      list.append(...objectives.map(objectiveNode));
    }
  } else {
    root.dataset.state = 'unavailable';
    status.textContent = 'Коллекция сейчас недоступна.';
    return false;
  }
  return true;
}
