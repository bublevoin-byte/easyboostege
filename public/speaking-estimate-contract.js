// Browser entry point; the same strict contract is used by server and result readers.
import {
  isSpeakingTextEstimateReview as validateReview,
  isSpeakingTextEstimateScored as validateScoredReview,
} from '../shared/speaking-estimate-contract.js';

export {
  SPEAKING_ESTIMATE_VERSION, SPEAKING_ESTIMATE_CLIENT, SPEAKING_ESTIMATE_WARNING,
} from '../shared/speaking-estimate-contract.js';

export function isSpeakingTextEstimateReview(review) {
  return validateReview(review);
}

export function isSpeakingTextEstimateScored(review) {
  return validateScoredReview(review);
}
