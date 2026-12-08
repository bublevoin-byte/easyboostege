import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ownerTestSourcePack } from '../services/grammar-mission-owner-test-pack.js';
import { selectForm, validatePack } from '../public/grammar-mission-content.js';
import { grade } from '../public/grammar-mission-grading.js';
import { OWNER_TEST_GRAMMAR_CATALOG_VERSION,
  grammarMissionReviewEligible } from '../public/grammar-mission-review-policy.js';
import { createOwnerTestGrammarMissionCatalog, OWNER_TEST_APPROVAL_PROVENANCE,
  OWNER_TEST_SOURCE_SHA256 } from '../services/grammar-mission-owner-test-catalog.js';
import { grammarMissionItemSchema } from '../validation/grammar-mission.js';

const allowlist = [{ topicId: 3, objectiveId: 'g3.finished_past_vs_present' }];
const sourceHash = (pack) => crypto.createHash('sha256')
  .update(JSON.stringify(pack)).digest('hex');

test('owner-test snapshot pins the original draft bytes, refs and honest review provenance', () => {
  const source = ownerTestSourcePack();
  assert.equal(sourceHash(source), OWNER_TEST_SOURCE_SHA256);
  assert.equal(source.items.length, 54);
  assert.equal(source.forms.length, 24);
  assert.ok(source.items.every((item) => item.review.status === 'draft'
    && item.review.independentLanguage === 'pending'));
  assert.ok(source.forms.every((form) => form.review.status === 'draft'
    && form.review.independentLanguage === 'pending'));
  const { catalog, provenance } = createOwnerTestGrammarMissionCatalog();
  assert.equal(catalog.version, OWNER_TEST_GRAMMAR_CATALOG_VERSION);
  assert.equal(provenance, OWNER_TEST_APPROVAL_PROVENANCE);
  assert.equal(provenance.humanEditorial, 'pending');
  assert.equal(provenance.itemRefs.length, 54);
  assert.equal(provenance.formRefs.length, 24);
  const editorManifest = JSON.parse(readFileSync(new URL(
    '../quality/grammar-missions/human-review/source-manifest.json', import.meta.url), 'utf8'));
  assert.equal(editorManifest.packSha256, provenance.sourceSha256);
  assert.deepEqual(provenance.itemRefs, editorManifest.itemRefs.map((row) => ({
    itemId: row.itemId, itemRevision: row.itemRevision, sourceSha256: row.itemSha256,
  })));
  assert.deepEqual(provenance.formRefs, editorManifest.formRefs.map((row) => ({
    formId: row.formId, formRevision: row.formRevision, sourceSha256: row.formSha256,
  })));
  assert.ok(catalog.items.every((item) => item.review.status === 'owner_test'
    && item.review.machine === 'passed' && item.review.independentLanguage === 'pending'
    && item.review.reviewedRevision === item.itemRevision
    && grammarMissionReviewEligible(item, item.itemRevision, catalog.version)));
  assert.ok(catalog.items.every((item) => grammarMissionItemSchema.safeParse(item).success));
  assert.ok(catalog.forms.every((form) => form.review.status === 'owner_test'
    && form.review.reviewedRevision === form.formRevision
    && form.catalogVersion === catalog.version
    && form.roleAssignments.every(({ itemRef }) => itemRef.catalogVersion === catalog.version)));
});

test('new issuance requires explicit server switch, exact hash and one pilot objective', () => {
  const valid = { enabled: true, expectedSourceSha256: OWNER_TEST_SOURCE_SHA256, allowlist };
  assert.equal(createOwnerTestGrammarMissionCatalog().issuanceAllowed, false);
  assert.equal(createOwnerTestGrammarMissionCatalog({ ...valid, enabled: false }).issuanceAllowed, false);
  assert.equal(createOwnerTestGrammarMissionCatalog({ ...valid,
    expectedSourceSha256: '0'.repeat(64) }).issuanceAllowed, false);
  assert.equal(createOwnerTestGrammarMissionCatalog({ ...valid,
    allowlist: [...allowlist, { topicId: 4, objectiveId: 'other' }] }).issuanceAllowed, false);
  assert.equal(createOwnerTestGrammarMissionCatalog(valid).issuanceAllowed, true);
});

test('a future draft edit stops new issue but the pinned catalog can finish old manifests', () => {
  const changedDraft = ownerTestSourcePack();
  changedDraft.items[0].contextEn += ' Changed after tester issue.';
  const { catalog, issuanceAllowed, sourceMatches } = createOwnerTestGrammarMissionCatalog({
    enabled: true, expectedSourceSha256: OWNER_TEST_SOURCE_SHA256, allowlist,
    currentSourcePack: changedDraft,
  });
  assert.equal(sourceMatches, false);
  assert.equal(issuanceAllowed, false);
  assert.equal(catalog.items[0].contextEn, ownerTestSourcePack().items[0].contextEn);
  const ref = { catalogVersion: catalog.version, itemId: catalog.items[0].itemId,
    itemRevision: catalog.items[0].itemRevision };
  assert.equal(catalog.resolveItem(ref)?.itemId, ref.itemId);
  assert.equal(catalog.resolveItem({ ...ref, catalogVersion: changedDraft.version }), null);
});

test('real form selection and grading work on the pinned owner-test catalog', () => {
  const { catalog } = createOwnerTestGrammarMissionCatalog();
  assert.equal(validatePack(catalog).issuable, true);
  const selected = selectForm({ registry: catalog,
    objectiveRef: { objectiveId: 'g3.finished_past_vs_present', objectiveRevision: 1 },
    mode: 'guided', now: Date.now() });
  assert.equal(selected.ok, true);
  assert.equal(selected.form.catalogVersion, catalog.version);
  const ref = selected.form.roleAssignments[0].itemRef;
  const item = catalog.resolveItem(ref);
  const variant = item.acceptedVariants[0];
  const answer = item.responseKind === 'choice' ? { selectedOptionId: variant } : variant;
  assert.equal(grade(ref, answer, { catalog }).correct, true);
  assert.equal(grade({ ...ref, itemRevision: ref.itemRevision + 1 }, answer,
    { catalog }).correct, false);
});

test('owner-test status never implies editorial approval or accepts a different revision', () => {
  const { catalog } = createOwnerTestGrammarMissionCatalog();
  const item = catalog.items[0];
  assert.equal(grammarMissionReviewEligible(item, item.itemRevision + 1, catalog.version), false);
  assert.equal(grammarMissionReviewEligible(item, item.itemRevision, 'grammar-mission-pilot-v1'), false);
  assert.equal(grammarMissionReviewEligible({ ...item, review: { ...item.review,
    independentLanguage: 'passed' } }, item.itemRevision, catalog.version), false);
  assert.equal(grammarMissionReviewEligible({ ...item, review: { ...item.review,
    status: 'draft' } }, item.itemRevision, catalog.version), false);
});
