import crypto from 'node:crypto';
// Same identity contracts/field order as D884 routes/ai.js. A phase is a physical primary/repair call.
export function writingProviderIdempotencyKey({ owner, attemptId, requestFingerprint, phase, attempt = 1 }) {
  const digest = crypto.createHash('sha256').update(JSON.stringify({
    contractVersion: 'writing-provider-call-v1', owner, attemptId, requestFingerprint, phase, attempt,
  })).digest('hex');
  return `writing:${digest}`;
}
export function writingProviderClaimId({ owner, attemptId, requestFingerprint, phase, attempt = 1, provider }) {
  const bytes = crypto.createHash('sha256').update(JSON.stringify({
    contractVersion: 'writing-provider-budget-v1', owner, attemptId, requestFingerprint,
    phase, attempt, provider,
  })).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40; bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const value = bytes.toString('hex');
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
}
export const digestText = text => crypto.createHash('sha256').update(text).digest('hex');
