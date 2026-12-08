import assert from 'node:assert/strict';
import test from 'node:test';

import { createGrammarMissionRegistry, resolveForm, resolveItem, selectForm, validatePack }
  from '../public/grammar-mission-content.js';
import { grade } from '../public/grammar-mission-grading.js';
import { grammarMissionItemSchema } from '../validation/grammar-mission.js';

const version = 'grammar-mission-pilot-v1';
const objectiveRef = { objectiveId: 'g3.finished_past_vs_present', objectiveRevision: 1 };
const objective = { ...objectiveRef, topicId: 3,
  intentions: ['finished_past', 'up_to_present'], facets: ['time_choice', 'verb_group_form'],
  requiredCheckpointFacets: ['time_choice'],
  requiredIntentionCoverage: 2 };
const review = { machine: 'passed', independentLanguage: 'passed', status: 'approved', reviewedRevision: 1 };
const feedbackRu = { principle: 'Выбор зависит от времени', contextClue: 'Время задано',
  change: 'Выбери форму', workedSentence: 'We finished it yesterday.' };
const intention = (index) => index % 2 ? 'up_to_present' : 'finished_past';

function item(index, role, kind, familyId = `pilot.g.3.family.${index}`) {
  const common = { itemId: `pilot.g.3.item.${index}`, itemRevision: 1, familyId,
    objectiveId: objectiveRef.objectiveId, topicId: 3, roleEligibility: [role],
    taskKind: kind, promptRu: 'Выбери форму', instructionRu: 'Ответь на вопрос',
    contextEn: 'We _____ it yesterday.', expectedIntention: intention(index),
    evidenceFacets: ['time_choice', 'verb_group_form'],
    inherentSupport: role === 'worked' ? 'worked_answer' : 'none', feedbackRu,
    knownWrongPatterns: [], normalizationPolicy: { terminalPunctuation: 'strict' }, review };
  if (kind === 'choice') return grammarMissionItemSchema.parse({ ...common,
    responseKind: 'choice', options: [{ optionId: 'option.past', textEn: 'finished' },
      { optionId: 'option.present', textEn: 'have finished' }],
    correctOptionId: 'option.past', acceptedVariants: ['option.past'] });
  if (kind === 'input') return grammarMissionItemSchema.parse({ ...common,
    responseKind: 'slots', segments: ['We ', ' it yesterday.'],
    slots: [{ id: 'verb', labelRu: 'Глагол', baseWord: 'FINISH', maxLength: 30 }],
    acceptedVariants: [{ verb: 'finished' }] });
  return grammarMissionItemSchema.parse({ ...common, responseKind: 'sentence',
    acceptedVariants: ['We finished it yesterday.'] });
}
function form(formId, mode, checkpointKind, assignedItems, extra = {}) {
  return { formId, formRevision: 1, catalogVersion: version, objectiveRef,
    mode, checkpointKind, review, ...extra,
    roleAssignments: assignedItems.map((row, order) => ({
      itemRef: { catalogVersion: version, itemId: row.itemId, itemRevision: row.itemRevision },
      familyId: row.familyId, role: row.roleEligibility[0], order,
      ...(row.responseKind === 'choice' ? { optionIdsInOrder: row.options.map((option) => option.optionId) } : {}),
    })) };
}
function fixture() {
  let index = 0;
  const make = (role, kind) => item(index++, role, kind);
  const worked = Array.from({ length: 4 }, () => make('worked', 'choice'));
  const guided = ['choice', 'choice', 'input', 'input', 'correction', 'transform']
    .map((kind) => make('guided', kind));
  const repairs = [make('repair', 'input'), make('repair', 'choice')];
  const initial = ['choice', 'input', 'correction', 'transform']
    .map((kind) => make('initial', kind));
  const delayed = ['input', 'input', 'correction'].map((kind) => make('delayed', kind));
  const maintenance = ['input', 'input', 'transform'].map((kind) => make('maintenance', kind));
  const items = [...worked, ...guided, ...repairs, ...initial, ...delayed, ...maintenance];
  const forms = [
    form('form.guided.a', 'guided', 'initial', [...worked, ...guided, ...repairs, ...initial]),
    form('form.initial.a', 'initial', 'initial', initial),
    form('form.delayed.a', 'delayed', 'delayed', delayed),
    form('form.maintenance.a', 'maintenance', 'maintenance', maintenance),
  ];
  return { version, objectives: [structuredClone(objective)], items, forms };
}
const registry = (pack = fixture()) => createGrammarMissionRegistry(pack);
const ref = (row) => ({ catalogVersion: version, itemId: row.itemId, itemRevision: row.itemRevision });

test('a small approved pack resolves pinned historical items and the real checker accepts each authored answer', () => {
  const source = registry();
  assert.equal(validatePack(source).ok, true);
  for (const row of source.items) {
    const resolved = resolveItem(ref(row), { registry: source });
    assert.equal(resolved, row);
    const answer = row.responseKind === 'choice' ? { selectedOptionId: row.correctOptionId }
      : row.acceptedVariants[0];
    assert.equal(grade(ref(row), answer, { catalog: source }).correct, true, row.itemId);
  }
  assert.equal(resolveItem({ ...ref(source.items[0]), itemRevision: 2 }, { registry: source }), null);
  assert.equal(resolveItem({ ...ref(source.items[0]), catalogVersion: 'other-v1' }, { registry: source }), null);
  assert.equal(resolveForm({ catalogVersion: version, formId: 'form.initial.a', formRevision: 1 },
    { registry: source })?.formId, 'form.initial.a');
});

test('registry snapshots are immutable and exact form revision lookup never substitutes the newest content', () => {
  const pack = fixture();
  const first = pack.forms.find((entry) => entry.formId === 'form.initial.a');
  const second = structuredClone(first);
  second.formRevision = 2;
  const source = registry({ ...pack, forms: [...pack.forms, second] });
  pack.items[0].contextEn = 'Changed after registry construction';
  assert.notEqual(source.items[0].contextEn, pack.items[0].contextEn);
  assert.equal(Object.isFrozen(source.items[0]), true);
  assert.equal(resolveForm({ catalogVersion: version, formId: first.formId, formRevision: 1 },
    { registry: source })?.formRevision, 1);
  assert.equal(resolveForm({ catalogVersion: version, formId: first.formId, formRevision: 2 },
    { registry: source })?.formRevision, 2);
  assert.equal(resolveForm({ catalogVersion: version, formId: first.formId, formRevision: 3 },
    { registry: source }), null);
});

test('selection is deterministic, same-reservation resume is exact, and a new ID with an old family is not novel', () => {
  const pack = fixture();
  const original = pack.forms.find((entry) => entry.formId === 'form.initial.a');
  const duplicateItems = original.roleAssignments.map((assignment, index) => {
    const source = pack.items.find((row) => row.itemId === assignment.itemRef.itemId);
    return { ...source, itemId: `pilot.g.3.fresh.name.${index}` };
  });
  const renamedForm = form('form.initial.b', 'initial', 'initial', duplicateItems);
  const source = registry({ ...pack, items: [...pack.items, ...duplicateItems],
    forms: [...pack.forms, renamedForm] });
  const chosen = selectForm({ registry: source, objectiveRef, mode: 'initial', now: 1_000 });
  assert.equal(chosen.ok, true);
  assert.equal(chosen.form.formId, 'form.initial.a');
  assert.equal(selectForm({ registry: source, objectiveRef, mode: 'initial', now: 1_000 }).form,
    chosen.form, 'selection does not mutate exposure or choose randomly');
  const familyIds = chosen.form.roleAssignments.map((entry) => entry.familyId);
  assert.equal(selectForm({ registry: source, objectiveRef, mode: 'initial', now: 2_000,
    exposure: { seenFamilyIds: familyIds } }).code, 'CONTENT_EXHAUSTED');
  const exposure = { seenFamilyIds: familyIds,
    reservations: [{ reservationId: 'existing-issue', familyIds,
      formRef: { catalogVersion: version, formId: chosen.form.formId, formRevision: 1 } }] };
  const resumed = selectForm({ registry: source, objectiveRef, mode: 'initial', exposure,
    reservationId: 'existing-issue', now: 2_000 });
  assert.equal(resumed.ok, true);
  assert.equal(resumed.resumed, true);
  assert.equal(resumed.form, chosen.form);
  assert.equal(selectForm({ registry: source, objectiveRef, mode: 'initial', exposure,
    reservationId: 'other-issue', now: 2_000 }).code, 'CONTENT_EXHAUSTED');
});

test('quota, incomplete form, draft approval and unknown intention return explicit unavailable reasons', () => {
  const pack = fixture();
  const source = registry(pack);
  assert.equal(selectForm({ registry: source, objectiveRef, mode: 'initial', now: 10_000,
    exposure: { lastInitialIssuedAt: 9_999 } }).code, 'quota_unavailable');
  assert.equal(selectForm({ registry: source, objectiveRef, mode: 'delayed', now: 10_000,
    exposure: { retryNotBefore: 10_001 } }).code, 'quota_unavailable');
  const incomplete = structuredClone(pack);
  incomplete.forms = incomplete.forms.filter((entry) => entry.mode === 'initial');
  incomplete.forms[0].roleAssignments.pop();
  const incompleteRegistry = registry(incomplete);
  assert.equal(validatePack(incompleteRegistry).ok, false);
  assert.equal(selectForm({ registry: incompleteRegistry, objectiveRef, mode: 'initial' }).code,
    'CONTENT_EXHAUSTED');
  const draft = structuredClone(pack);
  draft.forms = draft.forms.filter((entry) => entry.mode === 'initial');
  const draftItemId = draft.forms[0].roleAssignments[0].itemRef.itemId;
  draft.items.find((entry) => entry.itemId === draftItemId).review.status = 'draft';
  assert.equal(selectForm({ registry: registry(draft), objectiveRef, mode: 'initial' }).code,
    'content_not_approved');
  const foreignIntention = structuredClone(pack);
  foreignIntention.forms = foreignIntention.forms.filter((entry) => entry.mode === 'initial');
  const foreignId = foreignIntention.forms[0].roleAssignments[0].itemRef.itemId;
  foreignIntention.items.find((entry) => entry.itemId === foreignId).expectedIntention = 'participle_vs_adjective';
  assert.equal(validatePack(registry(foreignIntention)).issues.some((entry) => entry.code === 'INTENTION_TAXONOMY'), true);
  assert.equal(selectForm({ registry: source, objectiveRef: { ...objectiveRef, objectiveRevision: 2 },
    mode: 'initial' }).code, 'CATALOG_UNAVAILABLE');
});

test('form approval is tied to its exact revision; old reservation resumes only that revision', () => {
  const pack = fixture();
  const old = pack.forms.find((entry) => entry.mode === 'initial');
  const revised = structuredClone(old);
  revised.formRevision = 2;
  revised.review = { ...review, reviewedRevision: 1, status: 'draft' };
  const source = registry({ ...pack, forms: [...pack.forms, revised] });
  assert.equal(selectForm({ registry: source, objectiveRef, mode: 'initial' }).code,
    'content_not_approved');
  const familyIds = old.roleAssignments.map((entry) => entry.familyId);
  const resumed = selectForm({ registry: source, objectiveRef, mode: 'initial',
    reservationId: 'old', exposure: { reservations: [{ reservationId: 'old', familyIds,
      formRef: { catalogVersion: version, formId: old.formId, formRevision: 1 } }] } });
  assert.equal(resumed.form, resolveForm({ catalogVersion: version, formId: old.formId,
    formRevision: 1 }, { registry: source }));
  assert.equal(selectForm({ registry: source, objectiveRef, mode: 'initial',
    checkpointKind: 'delayed', reservationId: 'old', exposure: { reservations: [
      { reservationId: 'old', familyIds, formRef: { catalogVersion: version,
        formId: old.formId, formRevision: 1 } }] } }).code, 'CATALOG_UNAVAILABLE');
});

test('independent items must demonstrate the objective required facet without built-in help', () => {
  const pack = fixture();
  const initial = pack.forms.find((entry) => entry.mode === 'initial');
  const row = pack.items.find((entry) => entry.itemId === initial.roleAssignments[0].itemRef.itemId);
  row.evidenceFacets = ['verb_group_form'];
  const source = registry(pack);
  assert.equal(validatePack(source).issues.some((entry) => entry.code === 'INDEPENDENT_FACET'), true);
  assert.equal(selectForm({ registry: source, objectiveRef, mode: 'initial' }).code, 'CONTENT_EXHAUSTED');
  row.evidenceFacets = ['time_choice'];
  row.inherentSupport = 'construction_named';
  assert.equal(validatePack(registry(pack)).ok, false);
  const weakened = fixture();
  weakened.objectives[0].requiredCheckpointFacets = ['verb_group_form'];
  assert.equal(validatePack(registry(weakened)).issues.some((entry) =>
    entry.code === 'OBJECTIVE_TAXONOMY'), true);
});

test('taxonomy accepts another objective vocabulary and the real grader demonstrates its facet', () => {
  const pack = fixture();
  const other = { objectiveId: 'g9.articles', objectiveRevision: 1, topicId: 9,
    intentions: ['specific_reference', 'generic_reference'], facets: ['article_choice'],
    requiredCheckpointFacets: ['article_choice'], requiredIntentionCoverage: 2 };
  const initial = structuredClone(pack.forms.find((entry) => entry.mode === 'initial'));
  initial.formId = 'form.articles';
  initial.objectiveRef = { objectiveId: other.objectiveId, objectiveRevision: 1 };
  const items = initial.roleAssignments.map((assignment, index) => {
    const original = pack.items.find((row) => row.itemId === assignment.itemRef.itemId);
    const changed = { ...original, itemId: `articles.item.${index}`, familyId: `articles.family.${index}`,
      objectiveId: other.objectiveId, topicId: 9,
      expectedIntention: index % 2 ? 'generic_reference' : 'specific_reference',
      evidenceFacets: ['article_choice'] };
    assignment.itemRef.itemId = changed.itemId;
    assignment.familyId = changed.familyId;
    assert.equal(grammarMissionItemSchema.safeParse(changed).success, true);
    return changed;
  });
  const source = registry({ version, objectives: [other], items, forms: [initial] });
  assert.equal(validatePack(source).ok, true);
  assert.equal(grade(ref(items[0]), { selectedOptionId: items[0].correctOptionId },
    { catalog: source }).facetEvidence.article_choice, 'demonstrated');
});

test('pack validation checks all canonical keys through the grader and rejects duplicate revisions', () => {
  const pack = fixture();
  const row = pack.items.find((entry) => entry.responseKind === 'slots');
  row.acceptedVariants.push({ verb: 'FINISHED' });
  assert.equal(validatePack(registry(pack)).ok, true, JSON.stringify(validatePack(registry(pack)).issues));
  row.acceptedVariants.push({ wrong_slot: 'finished' });
  assert.equal(validatePack(registry(pack)).issues.some((entry) => entry.code === 'GRADER_KEY'), true);
  const duplicate = fixture();
  duplicate.forms.push(structuredClone(duplicate.forms[0]));
  assert.equal(validatePack(registry(duplicate)).issues.some((entry) => entry.code === 'DUPLICATE_REVISION'), true);
});

test('quota cannot count a choice response as productive or a slot response as correction', () => {
  const choiceAsInput = fixture();
  const initial = choiceAsInput.forms.find((formRow) => formRow.mode === 'initial');
  const choice = choiceAsInput.items.find((row) => row.itemId === initial.roleAssignments[0].itemRef.itemId);
  const input = choiceAsInput.items.find((row) => row.itemId === initial.roleAssignments[1].itemRef.itemId);
  input.responseKind = 'choice';
  input.options = structuredClone(choice.options);
  input.correctOptionId = choice.correctOptionId;
  input.acceptedVariants = structuredClone(choice.acceptedVariants);
  delete input.slots;
  delete input.segments;
  assert.equal(grammarMissionItemSchema.safeParse(input).success, false);
  const choiceRegistry = registry(choiceAsInput);
  assert.equal(grade(ref(input), { selectedOptionId: input.correctOptionId },
    { catalog: choiceRegistry }).correct, true, 'grader alone cannot validate task-kind quota');
  assert.equal(validatePack(choiceRegistry).issues.some((entry) => entry.code === 'ITEM_SCHEMA'), true);
  assert.equal(selectForm({ registry: choiceRegistry, objectiveRef, mode: 'initial' }).ok, false);

  const slotsAsCorrection = fixture();
  const secondInitial = slotsAsCorrection.forms.find((formRow) => formRow.mode === 'initial');
  const slotItem = slotsAsCorrection.items.find((row) =>
    row.itemId === secondInitial.roleAssignments[1].itemRef.itemId);
  const correction = slotsAsCorrection.items.find((row) =>
    row.itemId === secondInitial.roleAssignments[2].itemRef.itemId);
  correction.responseKind = 'slots';
  correction.slots = structuredClone(slotItem.slots);
  correction.segments = structuredClone(slotItem.segments);
  correction.acceptedVariants = structuredClone(slotItem.acceptedVariants);
  assert.equal(grammarMissionItemSchema.safeParse(correction).success, false);
  const slotsRegistry = registry(slotsAsCorrection);
  assert.equal(grade(ref(correction), correction.acceptedVariants[0],
    { catalog: slotsRegistry }).correct, true);
  assert.equal(validatePack(slotsRegistry).issues.some((entry) => entry.code === 'ITEM_SCHEMA'), true);
  assert.equal(selectForm({ registry: slotsRegistry, objectiveRef, mode: 'initial' }).ok, false);
});

test('choice option order is an exact permutation and pilot intention coverage cannot be weakened', () => {
  const badOrder = fixture();
  const initial = badOrder.forms.find((entry) => entry.mode === 'initial');
  initial.roleAssignments[0].optionIdsInOrder = ['option.past', 'option.past'];
  const source = registry(badOrder);
  assert.equal(validatePack(source).issues.some((entry) => entry.code === 'OPTION_ORDER'), true);
  assert.equal(selectForm({ registry: source, objectiveRef, mode: 'initial' }).ok, false);

  const weakCoverage = fixture();
  weakCoverage.objectives[0].requiredIntentionCoverage = 1;
  for (const assignment of weakCoverage.forms.find((entry) => entry.mode === 'initial').roleAssignments) {
    weakCoverage.items.find((row) => row.itemId === assignment.itemRef.itemId)
      .expectedIntention = 'finished_past';
  }
  assert.equal(validatePack(registry(weakCoverage)).issues.some((entry) =>
    entry.code === 'OBJECTIVE_TAXONOMY'), true);
  assert.equal(selectForm({ registry: registry(weakCoverage), objectiveRef, mode: 'initial' }).ok, false);
  const missingIntention = fixture();
  missingIntention.objectives[0].intentions = ['finished_past'];
  missingIntention.objectives[0].requiredIntentionCoverage = 1;
  assert.equal(validatePack(registry(missingIntention)).issues.some((entry) =>
    entry.code === 'OBJECTIVE_TAXONOMY'), true);
});

test('draft machine validation checks real grader keys and whole-form quotas without granting approval', () => {
  const validDraft = fixture();
  const initial = validDraft.forms.find((entry) => entry.mode === 'initial');
  validDraft.forms = [initial];
  initial.review = { ...review, status: 'draft', reviewedRevision: null };
  for (const row of validDraft.items) row.review = { ...review, status: 'draft', reviewedRevision: null };
  const draftRegistry = registry(validDraft);
  assert.deepEqual(validatePack(draftRegistry), { ok: true, issues: [], issuable: false });
  assert.equal(draftRegistry.items[0].review.status, 'draft');
  assert.equal(draftRegistry.forms[0].review.status, 'draft');
  assert.equal(selectForm({ registry: draftRegistry, objectiveRef, mode: 'initial' }).code,
    'content_not_approved');

  const brokenKey = structuredClone(validDraft);
  brokenKey.forms = [];
  brokenKey.items.find((row) => row.responseKind === 'slots').acceptedVariants =
    [{ wrong_slot: 'finished' }];
  const keyRegistry = registry(brokenKey);
  assert.equal(validatePack(keyRegistry).issues.some((entry) => entry.code === 'GRADER_KEY'), true);
  assert.equal(keyRegistry.items[0].review.status, 'draft');

  const missingQuota = structuredClone(validDraft);
  missingQuota.forms[0].roleAssignments.pop();
  assert.equal(validatePack(registry(missingQuota)).issues.some((entry) =>
    ['INITIAL_ROLES', 'FORM_QUOTA'].includes(entry.code)), true);
  assert.equal(selectForm({ registry: registry(missingQuota), objectiveRef, mode: 'initial' }).ok, false);
});
