import { createGrammarMissionRegistry } from '../public/grammar-mission-content.js';
import { pilotGrammarMissionPack } from '../public/grammar-mission-packs/index.js';

// Only the server's local test bootstrap calls this. No HTTP input can approve content.
export function createLocalGrammarMissionTestCatalog({ nodeEnv, bindHost, enabled } = {}) {
  if (!enabled || nodeEnv !== 'test' || !['127.0.0.1', '::1'].includes(bindHost)) return null;
  const pack = structuredClone(pilotGrammarMissionPack());
  for (const form of pack.forms) {
    form.review = { status: 'approved', machine: 'passed', independentLanguage: 'passed',
      reviewedRevision: form.formRevision };
  }
  for (const item of pack.items) {
    item.review = { status: 'approved', machine: 'passed', independentLanguage: 'passed',
      reviewedRevision: item.itemRevision };
  }
  return createGrammarMissionRegistry(pack);
}
