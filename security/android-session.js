import crypto from 'node:crypto';

export const ANDROID_OPAQUE = /^[A-Za-z0-9_-]{43}$/u;
const ANDROID_BEARER = /^Bearer ad1_([A-Za-z0-9_-]{43})$/iu;

export function androidDigest(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function androidChallenge(verifier) {
  return crypto.createHash('sha256').update(verifier, 'utf8').digest('base64url');
}

export function hasAndroidAuthorization(req) {
  return /^Bearer\s+ad1_/iu.test(String(req.headers.authorization || ''));
}

export function androidCredentialDigest(req) {
  const match = ANDROID_BEARER.exec(String(req.headers.authorization || ''));
  return match ? androidDigest('ad1_' + match[1]) : null;
}

// The native bridge sends no browser authority. A bearer or ad-hoc platform
// header alone cannot opt a browser cookie session out of the CSRF boundary.
export function isCookieFreeNativeRequest(req) {
  return !['cookie', 'origin', 'referer', 'sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest', 'sec-fetch-user']
    .some(name => req.headers[name] !== undefined);
}
