export const GOAL_ID = 'direct-wh-question-be';
export const CONTENT_VERSION = 'writing-wh-be-v1';
export const CONTENT_STATUS = 'draft';
export const REPEAT_DELAY_MS = 24 * 60 * 60 * 1000;

const rule = 'В этих заданиях мы спрашиваем о признаке, месте или обстоятельстве уже указанного предмета или человека. Модель вопроса: вопросительное слово или группа слов → am/is/are → подлежащее → остальная часть. Выбирай форму be по подлежащему. Это модель выбранных заданий; другие типы вопросов требуют отдельных правил.';
const example = Object.freeze({ question: 'Где находится твой класс?', answer: 'Where is your classroom?', explanation: 'Where → is → your classroom. Глагол is стоит перед подлежащим.' });
function item(id, family, prompt, answers, wrong, explanation) {
  return Object.freeze({ id, family, prompt, answers: Object.freeze(answers), wrong: Object.freeze(wrong), explanation });
}
const practice = [
  item('practice-location', 'location', 'Спроси собеседника, где находится его класс. Используй be.',
    ['Where is your classroom?', 'Where is your classroom located?'], ['Where your classroom is?'], 'Сначала Where, затем is, затем your classroom.'),
  item('practice-feeling', 'reason-for-feeling', 'Спроси собеседника, почему он счастлив. Используй be.',
    ['Why are you happy?', 'Why are you so happy?'], ['Why you are happy?', 'Why is you happy?'], 'С подлежащим you нужна форма are: Why are you happy?'),
];
const initial = [
  item('control-price', 'price', 'Спроси, сколько стоит этот билет. Составь вопрос с be.',
    ['How much is this ticket?', 'How much is the ticket?'], ['How much this ticket is?', 'How much the ticket is?'], 'How much → is → this/the ticket.'),
  item('control-weather', 'weather', 'Спроси собеседника, какая сегодня погода. Составь вопрос с be.',
    ['What is the weather like today?', "What's the weather like today?", 'How is the weather today?'], ['What the weather is like today?', 'How the weather is today?'], 'Вопрос может начинаться What is the weather like… или How is the weather…'),
  item('control-colour', 'colour', 'Спроси собеседника, какого цвета его куртка. Составь вопрос с be.',
    ['What colour is your jacket?', 'What color is your jacket?', 'What is the colour of your jacket?', 'What is the color of your jacket?'], ['What colour your jacket is?', 'What color your jacket is?'], 'What colour → is → your jacket. Другой допустимый вариант: What is the colour of your jacket?'),
  item('control-event-time', 'event-time', 'Спроси собеседника, во сколько его следующий урок. Составь вопрос с be.',
    ['What time is your next lesson?', 'When is your next lesson?', 'At what time is your next lesson?'], ['What time your next lesson is?', 'When your next lesson is?'], 'What time/When → is → your next lesson.'),
  item('control-identity', 'identity', 'Спроси собеседника, кто его любимый певец. Используй be.',
    ['Who is your favourite singer?', 'Who is your favorite singer?', "Who's your favourite singer?", "Who's your favorite singer?"], ['Who your favourite singer is?', 'Who your favorite singer is?'], 'Who → is → your favourite singer.'),
  item('control-duration', 'duration', 'Спроси собеседника о продолжительности его поездки. Составь вопрос с be.',
    ['How long is your trip?', 'How long is your journey?'], ['How long your trip is?', 'How long your journey is?'], 'How long → is → your trip/journey.'),
  item('control-date', 'calendar-date', 'Спроси собеседника, когда у него день рождения. Используй be.',
    ['When is your birthday?', 'What is the date of your birthday?'], ['When your birthday is?'], 'When → is → your birthday.'),
  item('control-ownership', 'ownership', 'Спроси, чья это сумка. Используй be.',
    ['Whose bag is this?', 'Whose is this bag?', 'Whose bag is it?'], ['Whose this bag is?'], 'Допустимы Whose bag is this? и Whose is this bag? Здесь мы не штрафуем за выбор другого правильного варианта.'),
  item('control-condition', 'object-condition', 'Спроси собеседника, в каком состоянии его велосипед. Используй be.',
    ['What condition is your bike in?', 'What condition is your bicycle in?', 'What is the condition of your bike?', 'What is the condition of your bicycle?'], ['What condition your bike is in?'], 'What condition → is → your bike → in.'),
];
const delayed = [
  item('repeat-purpose', 'purpose', 'Спроси, для чего нужен этот инструмент. Составь вопрос с be.',
    ['What is this tool for?', "What's this tool for?", 'What is the purpose of this tool?', 'What is this tool used for?'], ['What this tool is for?'], 'What → is → this tool → for. У предлога for здесь допустима конечная позиция.'),
  item('repeat-height', 'height', 'Спроси о высоте этого здания. Составь вопрос с be.',
    ['How tall is this building?', 'How high is this building?', 'What is the height of this building?'], ['How tall this building is?', 'How high this building is?'], 'How tall/high → is → this building.'),
  item('repeat-profession', 'profession', 'Спроси собеседника, какая у него профессия. Составь вопрос с be.',
    ['What is your job?', "What's your job?", 'What is your profession?', 'What is your occupation?'], ['What your job is?', 'What your profession is?'], 'What → is → your job/profession/occupation.'),
  item('repeat-origin', 'origin', 'Спроси собеседника, из какой страны его учитель. Составь вопрос с be.',
    ['What country is your teacher from?', 'Which country is your teacher from?', 'From which country is your teacher?', 'Where is your teacher from?'], ['What country your teacher is from?', 'Where your teacher is from?'], 'What/Which country → is → your teacher → from.'),
  item('repeat-shape', 'shape', 'Спроси, какой формы это зеркало. Составь вопрос с be.',
    ['What shape is this mirror?', 'What is the shape of this mirror?'], ['What shape this mirror is?'], 'What shape → is → this mirror.'),
  item('repeat-opening', 'opening-hours', 'Спроси, в какое время библиотека открыта. Составь вопрос с be.',
    ['When is the library open?', 'What time is the library open?', 'At what time is the library open?'], ['When the library is open?', 'What time the library is open?'], 'When/What time → is → the library → open.'),
  item('repeat-location', 'location', 'Спроси, где сейчас котёнок. Используй be.',
    ['Where is the kitten now?', 'Where is the kitten?', "Where's the kitten now?"], ['Where the kitten is now?'], 'Where → is → the kitten → now.'),
  item('repeat-interest', 'interests', 'Спроси собеседника, чем он интересуется. Составь вопрос с be.',
    ['What are you interested in?', 'What are your interests?'], ['What you are interested in?'], 'What → are → you → interested in.'),
  item('repeat-weight', 'weight', 'Спроси, сколько весит эта коробка. Составь вопрос с be.',
    ['How heavy is this box?', 'What is the weight of this box?'], ['How heavy this box is?'], 'How heavy → is → this box.'),
];
const catalog = Object.freeze({ goalId: GOAL_ID, version: CONTENT_VERSION, status: CONTENT_STATUS,
  title: 'Прямые вопросы с be', rule, example, practice: Object.freeze(practice),
  initial: Object.freeze(initial), delayed: Object.freeze(delayed) });
export function getCatalog() { return catalog; }
export function normalizeLearningAnswer(value) {
  return String(value ?? '').normalize('NFKC').replace(/[’‘]/gu, "'").trim()
    .replace(/\s+/gu, ' ').replace(/[?!.]+$/u, '').trim().toLowerCase();
}
export function gradeLearningAnswer(task, answer) {
  const normalized = normalizeLearningAnswer(answer);
  const correct = task.answers.some((value) => normalizeLearningAnswer(value) === normalized);
  const incorrect = task.wrong.some((value) => normalizeLearningAnswer(value) === normalized);
  return { outcome: correct ? 'correct' : incorrect ? 'incorrect' : 'uncertain',
    title: correct ? 'Приём применён' : incorrect ? 'Проверь порядок слов' : 'Нужна дополнительная проверка формулировки',
    explanation: correct || incorrect ? task.explanation
      : 'Этот вариант не входит в проверенный список, поэтому пока не можем подтвердить его правильность. Мы не объявляем его ошибкой и не засчитываем освоение автоматически. Сравни смысл и порядок слов с показанным вариантом. Это поможет выбрать другую формулировку для следующего ответа.',
    correctAnswer: task.answers[0] };
}
