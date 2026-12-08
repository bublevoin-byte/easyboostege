import { meaningGoals } from './writing-practice-meaning.js';
import { formGoals } from './writing-practice-form.js';

export const PRACTICE_VERSION = 'writing-practice-v1';
const order = ['complete-answer', 'relevant-question', 'question-order', 'email-contact', 'email-order'];
export const GOALS = [...meaningGoals, ...formGoals].map(goal => ({ ...goal,
  items: goal.items.map(item => ({ ...item, answerSeparator: goal.id === 'email-order' ? '\n' : ' ' })),
})).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
