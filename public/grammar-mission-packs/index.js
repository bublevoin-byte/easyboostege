import { TOPIC3_CATALOG_VERSION, TOPIC3_OBJECTIVE, topic3LearningForm,
  topic3LearningItems } from './topic3-learning.js';
import { topic3InitialForms, topic3InitialItems } from './topic3-initial.js';
import { topic3RecallAForms, topic3RecallAItems,
  topic3RecallAMaintenanceForms } from './topic3-recall-a.js';
import { topic3RecallBForms, topic3RecallBItems,
  topic3RecallBMaintenanceForms } from './topic3-recall-b.js';

// Later content tickets add their own items/forms here without changing the generic registry.
export function pilotGrammarMissionPack() {
  return { version: TOPIC3_CATALOG_VERSION, objectives: [TOPIC3_OBJECTIVE],
    items: [...topic3LearningItems, ...topic3InitialItems, ...topic3RecallAItems,
      ...topic3RecallBItems],
    forms: [topic3LearningForm, ...topic3InitialForms, ...topic3RecallAForms,
      ...topic3RecallBForms, ...topic3RecallAMaintenanceForms,
      ...topic3RecallBMaintenanceForms] };
}
