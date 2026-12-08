import crypto from 'node:crypto';
import { createGrammarMissionRegistry } from '../public/grammar-mission-content.js';
import { ownerTestSourcePack } from './grammar-mission-owner-test-pack.js';
import { pilotGrammarMissionPack } from '../public/grammar-mission-packs/index.js';
import { OWNER_TEST_GRAMMAR_CATALOG_VERSION } from '../public/grammar-mission-review-policy.js';

export const OWNER_TEST_SOURCE_VERSION = 'grammar-mission-pilot-v1';
export const OWNER_TEST_SOURCE_SHA256 = '7fac090edc1e64da177cdfb923357a21337ece41555f643d996101c2484dd7b5';
export const OWNER_TEST_OBJECTIVE = Object.freeze({ topicId: 3,
  objectiveId: 'g3.finished_past_vs_present' });

const sha256 = (value) => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const refKey = (id, revision) => `${id}@${revision}`;
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

function exactSourceSnapshot() {
  const pack = ownerTestSourcePack();
  if (pack.version !== OWNER_TEST_SOURCE_VERSION || sha256(pack) !== OWNER_TEST_SOURCE_SHA256
    || pack.objectives.length !== 1 || pack.items.length !== 54 || pack.forms.length !== 24
    || pack.objectives[0].objectiveId !== OWNER_TEST_OBJECTIVE.objectiveId
    || pack.objectives[0].topicId !== OWNER_TEST_OBJECTIVE.topicId
    || new Set(pack.items.map((row) => refKey(row.itemId, row.itemRevision))).size !== 54
    || new Set(pack.forms.map((row) => refKey(row.formId, row.formRevision))).size !== 24
    || pack.items.some((row) => row.review?.status !== 'draft'
      || row.review.machine !== 'passed' || row.review.independentLanguage !== 'pending')
    || pack.forms.some((row) => row.review?.status !== 'draft'
      || row.review.machine !== 'passed' || row.review.independentLanguage !== 'pending')) {
    throw new Error('OWNER_TEST_SOURCE_SNAPSHOT_MISMATCH');
  }
  return pack;
}

const frozenSource = exactSourceSnapshot();
export const OWNER_TEST_APPROVAL_PROVENANCE = freeze({
  kind: 'owner_authorized_closed_test',
  sourceVersion: OWNER_TEST_SOURCE_VERSION,
  sourceSha256: OWNER_TEST_SOURCE_SHA256,
  catalogVersion: OWNER_TEST_GRAMMAR_CATALOG_VERSION,
  machine: 'passed', independentLanguage: 'pending', humanEditorial: 'pending',
  independentEvidence: 'quality/grammar-missions/repair07-recheck.json',
  authorizationEvidence: '.scratch/grammar-missions-release-20261001/spec.md',
  itemRefs: frozenSource.items.map((row) => ({ itemId: row.itemId,
    itemRevision: row.itemRevision, sourceSha256: sha256(row) })),
  formRefs: frozenSource.forms.map((row) => ({ formId: row.formId,
    formRevision: row.formRevision, sourceSha256: sha256(row) })),
});

function buildOwnerTestPack() {
  const pack = ownerTestSourcePack();
  pack.version = OWNER_TEST_GRAMMAR_CATALOG_VERSION;
  for (const item of pack.items) {
    item.review = { machine: 'passed', independentLanguage: 'pending',
      status: 'owner_test', reviewedRevision: item.itemRevision };
  }
  for (const form of pack.forms) {
    form.catalogVersion = OWNER_TEST_GRAMMAR_CATALOG_VERSION;
    form.review = { machine: 'passed', independentLanguage: 'pending',
      status: 'owner_test', reviewedRevision: form.formRevision };
    for (const assignment of form.roleAssignments) {
      assignment.itemRef.catalogVersion = OWNER_TEST_GRAMMAR_CATALOG_VERSION;
    }
  }
  return pack;
}

// `catalog` is always available for completion/replay of already issued work.
// `issuanceAllowed` is a separate, default-off gate for creating new manifests.
export function createOwnerTestGrammarMissionCatalog({ enabled = false,
  expectedSourceSha256 = '', allowlist = [], currentSourcePack = pilotGrammarMissionPack,
} = {}) {
  const source = typeof currentSourcePack === 'function' ? currentSourcePack() : currentSourcePack;
  const currentSourceSha256 = sha256(source);
  const sourceMatches = source?.version === OWNER_TEST_SOURCE_VERSION
    && currentSourceSha256 === OWNER_TEST_SOURCE_SHA256
    && expectedSourceSha256 === OWNER_TEST_SOURCE_SHA256;
  const allowedObjective = Array.isArray(allowlist) && allowlist.length === 1
    && allowlist[0]?.topicId === OWNER_TEST_OBJECTIVE.topicId
    && allowlist[0]?.objectiveId === OWNER_TEST_OBJECTIVE.objectiveId;
  return Object.freeze({
    catalog: createGrammarMissionRegistry(buildOwnerTestPack()),
    provenance: OWNER_TEST_APPROVAL_PROVENANCE,
    sourceMatches,
    issuanceAllowed: enabled === true && sourceMatches && allowedObjective,
  });
}
