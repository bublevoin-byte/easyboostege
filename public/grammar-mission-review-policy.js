// Shared by the registry, grader and server service. The owner-test branch is
// only valid for the separately pinned catalog; it does not certify a teacher review.
export const OWNER_TEST_GRAMMAR_CATALOG_VERSION = 'grammar-mission-owner-test-20261001-v1';

export function grammarMissionReviewEligible(row, revision, catalogVersion) {
  const review = row?.review;
  if (!review || review.machine !== 'passed' || review.reviewedRevision !== revision) return false;
  if (review.status === 'approved') return review.independentLanguage === 'passed';
  return catalogVersion === OWNER_TEST_GRAMMAR_CATALOG_VERSION
    && review.status === 'owner_test' && review.independentLanguage === 'pending';
}

// The pure evidence reducer historically checked only approval and revision;
// the repository and grader perform the stronger machine/language checks.
export function grammarMissionEvidenceItemEligible(row, revision, catalogVersion) {
  if (row?.review?.status === 'approved') return row.review.reviewedRevision === revision;
  return grammarMissionReviewEligible(row, revision, catalogVersion);
}
