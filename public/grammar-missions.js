// Lazy entrypoint for Grammar Missions contracts and pure grading.
import * as domain from './grammar-mission-domain.js';
import { grade, normalizeGrammarMissionText } from './grammar-mission-grading.js';
import { createGrammarMissionRegistry, resolveForm, resolveItem, selectForm, validatePack }
  from './grammar-mission-content.js';
import { pilotGrammarMissionPack } from './grammar-mission-packs/index.js';
import { createGrammarMissionOutbox } from './grammar-mission-outbox.js';
import { createGrammarMissionSnapshot, grammarMissionCompletionEnvelope,
  restoreGrammarMissionSnapshot, transition } from './grammar-mission-runner.js';

export const GrammarMissionRuntime = Object.freeze({ ...domain, grade, normalizeGrammarMissionText,
  createGrammarMissionRegistry, resolveForm, resolveItem, selectForm, validatePack,
  pilotGrammarMissionPack, createGrammarMissionOutbox, createGrammarMissionSnapshot,
  grammarMissionCompletionEnvelope, restoreGrammarMissionSnapshot, transition });
