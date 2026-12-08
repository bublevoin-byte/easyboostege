import { GRAMMAR_MISSION_ROLES, grammarMissionRolePlan } from './grammar-mission-domain.js';
import { grade } from './grammar-mission-grading.js';
import { grammarMissionReviewEligible } from './grammar-mission-review-policy.js';

const DAY = 86_400_000;
const checkpointRoles = new Set(['initial', 'delayed', 'maintenance']);
const productiveKinds = new Set(['input', 'correction', 'transform']);
const STABLE_ID = /^[a-z][a-z0-9._:-]{0,127}$/u;
const PILOT_OBJECTIVE = 'g3.finished_past_vs_present';
const PILOT_INTENTIONS = Object.freeze(['finished_past', 'up_to_present']);

function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
function key(id, revision) { return `${id}@${revision}`; }
function result(code, extra = {}) { return { ok: false, code, ...extra }; }
function sameRef(left, right) {
  return left?.objectiveId === right?.objectiveId && left?.objectiveRevision === right?.objectiveRevision;
}
function count(items, predicate) { return items.filter(predicate).length; }
function stableList(values, max = 16) {
  return Array.isArray(values) && values.length > 0 && values.length <= max
    && values.every((value) => typeof value === 'string' && STABLE_ID.test(value))
    && new Set(values).size === values.length;
}
function canonicalAnswer(item, variant) {
  return item.responseKind === 'choice' ? { selectedOptionId: variant } : variant;
}
// Grading normally requires approval. A transient copy lets authors machine-check draft
// keys without changing the registry or making that draft eligible for selection.
function machineValidationCatalog(registry) {
  return { version: registry.version, resolveItem(ref) {
    const item = registry.resolveItem(ref);
    return item && { ...item, review: { machine: 'passed', independentLanguage: 'passed',
      status: 'approved', reviewedRevision: item.itemRevision } };
  } };
}
function validItemShape(item) {
  return item && typeof item.itemId === 'string' && STABLE_ID.test(item.itemId)
    && Number.isSafeInteger(item.itemRevision) && item.itemRevision > 0
    && typeof item.familyId === 'string' && STABLE_ID.test(item.familyId)
    && typeof item.objectiveId === 'string' && STABLE_ID.test(item.objectiveId)
    && Number.isInteger(item.topicId) && item.topicId >= 1 && item.topicId <= 20
    && stableList(item.roleEligibility, GRAMMAR_MISSION_ROLES.length)
    && item.roleEligibility.every((role) => GRAMMAR_MISSION_ROLES.includes(role))
    && typeof item.expectedIntention === 'string' && STABLE_ID.test(item.expectedIntention)
    && stableList(item.evidenceFacets, 8)
    && ['choice', 'input', 'correction', 'transform'].includes(item.taskKind)
    && ['choice', 'slots', 'sentence'].includes(item.responseKind)
    && (item.responseKind === 'choice' ? item.taskKind === 'choice'
      : item.responseKind === 'slots' ? item.taskKind === 'input' : item.taskKind !== 'choice')
    && Array.isArray(item.acceptedVariants) && item.acceptedVariants.length > 0
    && item.acceptedVariants.length <= 16 && item.review && typeof item.review === 'object';
}

export function createGrammarMissionRegistry({ version, objectives = [], items = [], forms = [] } = {}) {
  const snapshot = freeze(structuredClone({ version, objectives, items, forms }));
  const objectiveIndex = new Map(snapshot.objectives.map((objective) =>
    [key(objective.objectiveId, objective.objectiveRevision), objective]));
  const itemIndex = new Map(snapshot.items.map((item) => [key(item.itemId, item.itemRevision), item]));
  const formIndex = new Map(snapshot.forms.map((form) => [key(form.formId, form.formRevision), form]));
  const registry = {
    version: snapshot.version,
    objectives: snapshot.objectives,
    items: snapshot.items,
    forms: snapshot.forms,
    resolveObjective(ref) { return objectiveIndex.get(key(ref?.objectiveId, ref?.objectiveRevision)) || null; },
    resolveItem(ref) {
      if (ref?.catalogVersion !== snapshot.version) return null;
      const found = itemIndex.get(key(ref.itemId, ref.itemRevision));
      return snapshot.items.filter((item) => item.itemId === ref.itemId
        && item.itemRevision === ref.itemRevision).length === 1 ? found : null;
    },
    resolveForm(ref) {
      if (ref?.catalogVersion !== snapshot.version) return null;
      const found = formIndex.get(key(ref.formId, ref.formRevision));
      return snapshot.forms.filter((form) => form.formId === ref.formId
        && form.formRevision === ref.formRevision).length === 1 ? found : null;
    },
  };
  return Object.freeze(registry);
}

export function resolveItem(ref, { registry } = {}) { return registry?.resolveItem(ref) || null; }
export function resolveForm(ref, { registry } = {}) { return registry?.resolveForm(ref) || null; }

function validateObjective(objective) {
  if (!objective || typeof objective.objectiveId !== 'string'
    || !Number.isSafeInteger(objective.objectiveRevision) || objective.objectiveRevision < 1
    || !Number.isInteger(objective.topicId) || objective.topicId < 1 || objective.topicId > 20
    || !stableList(objective.intentions)
    || !stableList(objective.facets)
    || !stableList(objective.requiredCheckpointFacets, 8)
    || objective.requiredCheckpointFacets.some((facet) => !objective.facets.includes(facet))
    || objective.objectiveId === PILOT_OBJECTIVE
      && (objective.topicId !== 3 || !objective.requiredCheckpointFacets.includes('time_choice')
        || objective.intentions.length !== PILOT_INTENTIONS.length
        || PILOT_INTENTIONS.some((intention) => !objective.intentions.includes(intention))
        || objective.requiredIntentionCoverage !== PILOT_INTENTIONS.length)
    || !Number.isInteger(objective.requiredIntentionCoverage)
    || objective.requiredIntentionCoverage < 1
    || objective.requiredIntentionCoverage > objective.intentions.length) return result('OBJECTIVE_TAXONOMY');
  return { ok: true };
}

function validateForm(form, registry, { requireApproval = true,
  gradingCatalog = machineValidationCatalog(registry) } = {}) {
  if (!form || form.catalogVersion !== registry.version || !registry.resolveForm({
    catalogVersion: registry.version, formId: form.formId, formRevision: form.formRevision,
  })) return result('FORM_IDENTITY');
  const objective = registry.resolveObjective(form.objectiveRef);
  if (!validateObjective(objective).ok) return result('OBJECTIVE_TAXONOMY');
  const plan = grammarMissionRolePlan(form);
  if (!plan.ok) return result(plan.code);
  const entries = [];
  const families = new Set();
  for (const assignment of form.roleAssignments) {
    const item = registry.resolveItem(assignment.itemRef);
    if (!item || item.familyId !== assignment.familyId || item.objectiveId !== objective.objectiveId
      || item.topicId !== objective.topicId) return result('ITEM_REF');
    if (!validItemShape(item)) return result('ITEM_SCHEMA');
    if (families.has(item.familyId)) return result('FAMILY_REUSED');
    families.add(item.familyId);
    if (!item.roleEligibility?.includes(assignment.role)) return result('ROLE_INELIGIBLE');
    if (!objective.intentions.includes(item.expectedIntention)
      || !item.evidenceFacets?.every((facet) => objective.facets.includes(facet))) {
      return result('INTENTION_TAXONOMY');
    }
    if (checkpointRoles.has(assignment.role)) {
      if (item.inherentSupport !== 'none'
        || objective.requiredCheckpointFacets.some((facet) => !item.evidenceFacets.includes(facet))) {
        return result('INDEPENDENT_FACET');
      }
      if (item.acceptedVariants.some((variant) => {
        const outcome = grade(assignment.itemRef, canonicalAnswer(item, variant),
          { catalog: gradingCatalog });
        return !outcome.correct || objective.requiredCheckpointFacets.some((facet) =>
          outcome.facetEvidence[facet] !== 'demonstrated');
      })) return result('INDEPENDENT_FACET');
    }
    if (assignment.optionIdsInOrder) {
      const ids = item.options?.map((option) => option.optionId) || [];
      if (item.responseKind !== 'choice' || ids.length !== assignment.optionIdsInOrder.length
        || new Set(assignment.optionIdsInOrder).size !== ids.length
        || assignment.optionIdsInOrder.some((id) => !ids.includes(id))) return result('OPTION_ORDER');
    }
    entries.push({ assignment, item });
  }
  const checkpoint = entries.filter(({ assignment }) => checkpointRoles.has(assignment.role));
  if (form.mode === 'guided' || form.mode === 'offlineTraining') {
    const worked = entries.filter(({ assignment }) => assignment.role === 'worked');
    const guided = entries.filter(({ assignment }) => assignment.role === 'guided');
    const repairs = entries.filter(({ assignment }) => assignment.role === 'repair');
    const kinds = guided.map(({ item }) => item.taskKind);
    if (worked.length !== 4 || guided.length !== 6 || repairs.length !== 2
      || count(kinds, (kind) => kind === 'choice') !== 2
      || count(kinds, (kind) => kind === 'input') !== 2
      || count(kinds, (kind) => kind === 'correction') !== 1
      || count(kinds, (kind) => kind === 'transform') !== 1) return result('FORM_QUOTA');
  }
  if (checkpoint.length) {
    const kinds = checkpoint.map(({ item }) => item.taskKind);
    const intentions = new Set(checkpoint.map(({ item }) => item.expectedIntention));
    if (intentions.size < objective.requiredIntentionCoverage) return result('INTENTION_COVERAGE');
    if (form.checkpointKind === 'initial') {
      const productive = kinds.filter((kind) => productiveKinds.has(kind));
      if (kinds.length !== 4 || count(kinds, (kind) => kind === 'choice') !== 1
        || productive.length !== 3 || new Set(productive).size < 2) return result('FORM_QUOTA');
    } else if (kinds.length !== 3 || count(kinds, (kind) => kind === 'input') !== 2
      || count(kinds, (kind) => kind === 'correction' || kind === 'transform') !== 1) {
      return result('FORM_QUOTA');
    }
  }
  if (requireApproval && (!grammarMissionReviewEligible(form, form.formRevision, registry.version)
    || entries.some(({ item }) => !grammarMissionReviewEligible(item,
      item.itemRevision, registry.version)))) {
    return result('content_not_approved');
  }
  return { ok: true, objective, entries };
}

export function validatePack(registry) {
  if (!registry || typeof registry.version !== 'string' || !Array.isArray(registry.objectives)
    || !Array.isArray(registry.items) || !Array.isArray(registry.forms)) return result('PACK_SHAPE');
  const issues = [];
  const gradingCatalog = machineValidationCatalog(registry);
  const duplicate = (rows, id, revision) => {
    const refs = rows.map((row) => key(row[id], row[revision]));
    return new Set(refs).size !== refs.length;
  };
  if (duplicate(registry.objectives, 'objectiveId', 'objectiveRevision')
    || duplicate(registry.items, 'itemId', 'itemRevision')
    || duplicate(registry.forms, 'formId', 'formRevision')) issues.push({ code: 'DUPLICATE_REVISION' });
  for (const objective of registry.objectives) {
    const checked = validateObjective(objective);
    if (!checked.ok) issues.push({ objectiveId: objective?.objectiveId, code: checked.code });
  }
  for (const item of registry.items) {
    if (!validItemShape(item)) {
      issues.push({ itemId: item?.itemId, code: 'ITEM_SCHEMA' });
      continue;
    }
    if (!registry.objectives.some((objective) => objective.objectiveId === item.objectiveId
      && objective.topicId === item.topicId && validateObjective(objective).ok
      && objective.intentions.includes(item.expectedIntention)
      && item.evidenceFacets.every((facet) => objective.facets.includes(facet)))) {
      issues.push({ itemId: item.itemId, code: 'INTENTION_TAXONOMY' });
    }
    const itemRef = { catalogVersion: registry.version, itemId: item.itemId,
      itemRevision: item.itemRevision };
    if (item.acceptedVariants.some((variant) => grade(itemRef, canonicalAnswer(item, variant),
      { catalog: gradingCatalog }).correct !== true)) issues.push({ itemId: item.itemId, code: 'GRADER_KEY' });
  }
  for (const form of registry.forms) {
    const checked = validateForm(form, registry, { requireApproval: false, gradingCatalog });
    if (!checked.ok) issues.push({ formId: form?.formId, code: checked.code });
  }
  const issuable = !issues.length && registry.forms.some((form) => validateForm(form, registry).ok);
  return issues.length ? result('PACK_INVALID', { issues, issuable: false })
    : { ok: true, issues: [], issuable };
}

export function selectForm({ registry, objectiveRef, mode, checkpointKind, exposure = {},
  reservationId = null, now = 0 } = {}) {
  if (!registry || !registry.resolveObjective(objectiveRef)) return result('CATALOG_UNAVAILABLE');
  const objective = registry.resolveObjective(objectiveRef);
  const candidates = registry.forms.filter((form) => sameRef(form.objectiveRef, objectiveRef)
    && form.mode === mode && (checkpointKind === undefined || form.checkpointKind === checkpointKind))
    .sort((left, right) => left.formId.localeCompare(right.formId)
      || right.formRevision - left.formRevision);
  const reservations = Array.isArray(exposure.reservations) ? exposure.reservations : [];
  const resumed = reservationId && reservations.find((entry) => entry.reservationId === reservationId);
  if (resumed) {
    const original = registry.resolveForm(resumed.formRef);
    if (!original || !sameRef(original.objectiveRef, objectiveRef) || original.mode !== mode
      || checkpointKind !== undefined && original.checkpointKind !== checkpointKind
      || !Array.isArray(resumed.familyIds)
      || resumed.familyIds.length !== original.roleAssignments.length
      || resumed.familyIds.some((family, index) => family !== original.roleAssignments[index].familyId)) {
      return result('CATALOG_UNAVAILABLE');
    }
    return { ok: true, form: original, resumed: true };
  }
  const seen = new Set(Array.isArray(exposure.seenFamilyIds) ? exposure.seenFamilyIds : []);
  reservations.forEach((entry) => (entry.familyIds || []).forEach((family) => seen.add(family)));
  let unapproved = false;
  let quotaBlocked = false;
  let unavailable = false;
  const latest = new Set();
  for (const form of candidates) {
    if (latest.has(form.formId)) continue;
    latest.add(form.formId);
    const validated = validateForm(form, registry);
    if (!validated.ok) {
      if (validated.code === 'content_not_approved') unapproved = true;
      else unavailable = true;
      continue;
    }
    if (form.checkpointKind === 'initial'
      && Number.isFinite(exposure.lastInitialIssuedAt)
      && now - exposure.lastInitialIssuedAt < DAY
      || ['delayed', 'maintenance'].includes(mode)
        && Number.isFinite(exposure.retryNotBefore) && now < exposure.retryNotBefore) {
      quotaBlocked = true;
      continue;
    }
    if (validated.entries.some(({ assignment }) => seen.has(assignment.familyId))) continue;
    return { ok: true, form, resumed: false };
  }
  if (quotaBlocked) return result('quota_unavailable');
  if (unapproved) return result('content_not_approved');
  if (unavailable) return result('CONTENT_EXHAUSTED', { reason: 'missing_fresh_form' });
  return result('CONTENT_EXHAUSTED', { reason: 'missing_fresh_form', objectiveId: objective.objectiveId });
}
