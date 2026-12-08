// Isolated A09 diagnostic. Run from the server repository; no audit artifact is overwritten.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';

const root = process.cwd();
const imp = (relative) => import(pathToFileURL(path.join(root, relative)));
const catalog = await imp('public/grammar-catalog.js');
const domain = await imp('public/grammar-domain-contract.js');
const { EasyBoostGrammar: grammar } = await imp('public/modules/grammar.js');
const { grammarInputExampleParts, grammarInputPresentation } = await imp('public/grammar-response-format.js');
const screenSource = (await fs.readFile(path.join(root, 'public/screens/grammar.js'), 'utf8'))
  .replace(/^import(?:[\s\S]*?)from '[^']+';\r?\n/gmu, '')
  .replace(/^import '[^']+';\r?\n/gmu, '')
  .replace(/^export \{[\s\S]*?\};\s*$/mu, '');
let uuid = 0;
const copy = (value) => JSON.parse(JSON.stringify(value));

function harness(state = { grammarMastery: {} }) {
  const nodes = new Map();
  let durable = copy(state);
  let crashAtAdvance = false;
  const element = (id) => {
    if (!nodes.has(id)) nodes.set(id, {
      innerHTML: '', textContent: '', value: '', style: {},
      classList: { add() {}, remove() {} }, setAttribute() {}, focus() {},
      replaceChildren() {}, querySelector() { return null; },
      parentElement: { setAttribute() {} },
    });
    return nodes.get(id);
  };
  const context = {
    ...catalog, ...domain, grammarModule: grammar,
    grammarInputExampleParts, grammarInputPresentation,
    S: state, SRV: false, TOKEN: null,
    crypto: { randomUUID: () => `00000000-0000-4000-8000-${String(++uuid).padStart(12, '0')}` },
    currentOwnerBinding: () => ({ username: 'audit-local', generation: 1 }),
    document: { getElementById: element, querySelector: () => null, querySelectorAll: () => [] },
    window: { addEventListener() {}, EasyBoostSync: {
      canQueueGrammarMasteryEvent: () => true,
      saveGrammarMasteryEvent: async () => false,
    } },
    navigator: { onLine: false },
    requestAnimationFrame: (callback) => callback(), clearInterval() {}, setInterval() {},
    illustrationMarkup: () => '', englishTextHelpMarkup: (s, e, options) => options?.displayHtml || e(s),
    attachEnglishTextHelp() {},
    ui: { escapeHtml: (value) => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;') },
    setTxt: (id, value) => { element(id).textContent = value; }, gSync() {},
    save() {
      durable = copy(state);
      if (crashAtAdvance && state.grammarRunner?.phase === 'advance') throw Error('AUDIT_SIMULATED_RELOAD');
    },
    registerRouteHook() {}, registerAuthorityReset() {}, registerScreenGenerator() {},
    apiGet: async () => { throw Error('No network in diagnostic'); },
    apiPost: async () => { throw Error('No network in diagnostic'); },
    generateAiContent: async () => { throw Error('No paid AI in diagnostic'); },
    apiIsAuthorityFailure: () => false, apiResponseOwner: () => null,
    invalidateLearningAuthority: async () => {}, trWord() {},
    registerVoiceTutorError: async () => null, voiceTutorButton: () => '',
    recordCompletedLearningActivity: async () => ({ saved: true }),
    examModule: { grammarDashboard: () => ({ stageCounts: { confirmed: 0, stable: 0 }, dueTopicIds: [], weakErrorTypes: [] }) },
    gExamFmt: () => '',
  };
  vm.createContext(context);
  vm.runInContext(screenSource, context);
  return { run: (code) => vm.runInContext(code, context), durable: () => durable,
    crashOnAdvance: () => { crashAtAdvance = true; } };
}

const first = harness();
first.run(`gStart(1);
  var firstItem=GS.queue[0];
  if(['c','c2','choice'].includes(firstItem.k)){
    var optionIds=grammarModule.choiceOptionIds(firstItem.q);
    GS.selectedOptionId=optionIds[firstItem.q.a];
    GS.selectedChoice=firstItem.q.a;
    gSubmitChoice(GS.uiToken);
  }else{
    document.getElementById('g_inp').value=firstItem.q.ans[0];
    gSubmit(GS.uiToken);
  }`);
first.crashOnAdvance();
assert.throws(() => first.run('gAfterExplain()'), /AUDIT_SIMULATED_RELOAD/u);
const snapshot = first.durable();
assert.deepEqual({ i: snapshot.grammarRunner.i, done: snapshot.grammarRunner.done,
  phase: snapshot.grammarRunner.phase, outcomes: snapshot.grammarRunner.itemOutcomes.length },
{ i: 1, done: 1, phase: 'advance', outcomes: 1 });
const expectedId = snapshot.grammarRunner.queue[1].id;
for (let reload = 1; reload <= 2; reload += 1) {
  const restored = harness(snapshot);
  restored.run('initGrammar()');
  const observed = copy(restored.run('({index:GS.i,done:GS.done,phase:GS.phase,item:GS.queue[GS.i].q.id,outcomes:GS.itemOutcomes.length})'));
  assert.deepEqual(observed, { index: 1, done: 1, phase: 'question', item: expectedId, outcomes: 1 },
    `reload ${reload}`);
  Object.assign(snapshot, restored.durable());
}
console.log('A09 PASS: saved advance restores the same next unanswered item twice.');
