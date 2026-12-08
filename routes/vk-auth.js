import crypto from 'node:crypto';
import express from 'express';

import { createPkcePair, hashVkState } from '../services/vk-id.js';
import { isDirectLoopbackRequest } from '../security/request-origin.js';
import { ANDROID_OPAQUE, androidChallenge, androidDigest, isCookieFreeNativeRequest } from '../security/android-session.js';

const FLOW_COOKIE = 'eb_vk_flow';
const REPLAY_COOKIE = 'eb_vk_replay';
const CALLBACK_PATH = '/api/v1/auth/vk/callback';
const FLOW_COOKIE_PATH = CALLBACK_PATH;
const FLOW_COOKIE_GRACE_SECONDS = 300;
const STATE_PATTERN = /^[A-Za-z0-9_-]{43}$/u;
const NAVIGATION_ERROR_CODES = new Set([
  'cancelled', 'expired', 'replayed', 'provider', 'unconfigured', 'invalid', 'failed',
  'rate_limited', 'start_failed',
]);
function secureSuffix(req, config) {
  return config.secureCookies || req.secure === true || req.protocol === 'https' ? '; Secure' : '';
}

function setPrivateRedirectHeaders(res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Referrer-Policy', 'no-referrer');
}

function boundedQuery(req, name, maximum) {
  const value = req.query[name];
  return typeof value === 'string' && value.length <= maximum ? value : '';
}

function sameOpaqueValue(left, right) {
  const first = Buffer.from(String(left || ''), 'utf8');
  const second = Buffer.from(String(right || ''), 'utf8');
  return first.length === second.length && first.length > 0 && crypto.timingSafeEqual(first, second);
}

function errorRedirect(res, code) {
  setPrivateRedirectHeaders(res);
  const publicCode = NAVIGATION_ERROR_CODES.has(code) ? code : 'failed';
  return res.redirect(303, `/?auth_error=${publicCode}`);
}

function isTopLevelNavigation(req) {
  const fetchMode = String(req.get('sec-fetch-mode') || '').trim().toLowerCase();
  const accept = String(req.get('accept') || '').toLowerCase();
  return fetchMode === 'navigate' || accept.split(',').some((value) => value.trim().startsWith('text/html'));
}

function isJsonStartHandshake(req) {
  return req.path === '/api/v1/auth/vk/start' && req.query.response === 'json';
}

function isDirectLocalRequest(req, config) {
  if (config.mode !== 'local') return true;
  try { return isDirectLoopbackRequest(req, config.localAuthority || new URL(config.redirectUri).host); }
  catch { return false; }
}

function startFailure(req, res, { authError, status, code, message }) {
  if (!isJsonStartHandshake(req) && isTopLevelNavigation(req)) return errorRedirect(res, authError);
  return res.status(status).json({ error: { code, message } });
}

export function createVkRateLimitHandler() {
  return function vkRateLimitHandler(req, res, _next, options = {}) {
    setPrivateRedirectHeaders(res);
    if (!isJsonStartHandshake(req) && isTopLevelNavigation(req)) return errorRedirect(res, 'rate_limited');
    const status = Number(options.statusCode) || 429;
    const message = options.message && typeof options.message === 'object'
      ? options.message
      : { error: { code: 'RATE_LIMITED', message: 'Слишком много попыток входа. Попробуйте позже.' } };
    return res.status(status).json(message);
  };
}

export function createVkAuthRoutes({
  config,
  provider,
  flowCipher,
  authentication,
  aisyPasswordAuth,
  db,
  limiters = {},
  now = () => new Date(),
  randomBytes = crypto.randomBytes,
  androidSessionTtlMs = 8 * 60 * 60 * 1000,
}) {
  const router = express.Router();
  const startLimiter = limiters.start || ((req, res, next) => next());
  const callbackLimiter = limiters.callback || ((req, res, next) => next());
  const androidLimiter = limiters.android || ((req, res, next) => next());
  const { appendCookie, issueToken, readCookie, setAuthCookie } = authentication;
  const returnUrl = config.androidReturnUrl;
  const androidEnabled = Boolean(returnUrl && config.enabled === true && provider);
  const opaque = () => randomBytes(32).toString('base64url');

  router.use((req, res, next) => {
    if (isDirectLocalRequest(req, config)) return next();
    setPrivateRedirectHeaders(res);
    return res.status(404).end();
  });

  function appendResponseCookie(res, value) {
    if (typeof appendCookie === 'function') appendCookie(res, value);
    else {
      const existing = res.getHeader('Set-Cookie');
      res.setHeader('Set-Cookie', existing ? [existing, value].flat() : value);
    }
  }

  function setFlowCookie(req, res, state) {
    appendResponseCookie(res, `${FLOW_COOKIE}=${encodeURIComponent(state)}; Path=${FLOW_COOKIE_PATH}; Max-Age=${config.flowTtlSeconds + FLOW_COOKIE_GRACE_SECONDS}; HttpOnly; SameSite=Lax${secureSuffix(req, config)}`);
  }

  function clearFlowCookie(req, res) {
    appendResponseCookie(res, `${FLOW_COOKIE}=; Path=${FLOW_COOKIE_PATH}; Max-Age=0; HttpOnly; SameSite=Lax${secureSuffix(req, config)}`);
  }

  function setReplayCookie(req, res, state) {
    appendResponseCookie(res, `${REPLAY_COOKIE}=${encodeURIComponent(state)}; Path=${FLOW_COOKIE_PATH}; Max-Age=${FLOW_COOKIE_GRACE_SECONDS}; HttpOnly; SameSite=Lax${secureSuffix(req, config)}`);
  }

  function clearReplayCookie(req, res) {
    appendResponseCookie(res, `${REPLAY_COOKIE}=; Path=${FLOW_COOKIE_PATH}; Max-Age=0; HttpOnly; SameSite=Lax${secureSuffix(req, config)}`);
  }

  router.get('/api/v1/auth/providers', (req, res) => {
    setPrivateRedirectHeaders(res);
    res.json({
      vk: { enabled: config.enabled === true },
      ...(aisyPasswordAuth?.enabled ? { aisy: {
        enabled: true, androidEnabled: Boolean(aisyPasswordAuth.androidAudience),
      } } : {}),
      ...(returnUrl ? { android: { enabled: androidEnabled } } : {}),
    });
  });

  function androidError(res, status, code) {
    return res.status(status).json({ error: { code, message: 'Начните вход в приложении заново.' } });
  }

  function androidReturn(res, flowId, handoff) {
    const appLink = new URL(returnUrl);
    appLink.hash = new URLSearchParams({ flow: flowId, ...handoff }).toString();
    const href = appLink.href.replaceAll('&', '&amp;');
    res.setHeader('Content-Security-Policy', "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    return res.type('html').send('<!doctype html><html lang="ru"><head><meta charset="utf-8">'
      + '<meta name="viewport" content="width=device-width, initial-scale=1">'
      + '<title>Возврат в Aisy</title></head><body><main><h1>Возврат в Aisy</h1>'
      + '<p>Нажмите кнопку, чтобы продолжить в приложении. Если оно не открылось, вернитесь в Aisy и начните вход заново.</p>'
      + '<p><a data-android-return href="' + href + '">Вернуться в Aisy</a></p></main></body></html>');
  }

  function requireNative(req, res, next) {
    setPrivateRedirectHeaders(res);
    if (!androidEnabled) return androidError(res, 503, 'ANDROID_AUTH_UNAVAILABLE');
    if (!isCookieFreeNativeRequest(req) || req.headers.authorization !== undefined) {
      return androidError(res, 403, 'ANDROID_NATIVE_REQUIRED');
    }
    return next();
  }

  function validAndroidBody(req, keys) {
    const { body } = req;
    return body && typeof body === 'object' && !Array.isArray(body) && Object.keys(body).length === keys.length
      && keys.every(key => typeof body[key] === 'string' && ANDROID_OPAQUE.test(body[key]));
  }

  router.post('/api/v1/auth/android/flows', requireNative, androidLimiter, async (req, res) => {
    if (!validAndroidBody(req, ['challenge'])) return androidError(res, 400, 'ANDROID_INPUT_INVALID');
    const flowId = opaque();
    const launch = opaque();
    const instant = Number(now());
    const expiresAt = instant + Math.min(config.flowTtlSeconds, 300) * 1000;
    const startUrl = new URL('/api/v1/auth/android/start', config.redirectUri);
    startUrl.searchParams.set('launch', launch);
    try {
      await db.createAndroidAuthFlow({
        flowId, launchHash: androidDigest(launch), challenge: req.body.challenge, returnUrl, expiresAt, now: instant,
      });
      return res.status(201).json({ flowId, startUrl: startUrl.href, expiresAt });
    } catch {
      return androidError(res, 503, 'ANDROID_AUTH_UNAVAILABLE');
    }
  });

  router.get('/api/v1/auth/android/start', (req, res, next) => {
    setPrivateRedirectHeaders(res);
    next();
  }, androidLimiter, async (req, res) => {
    if (!androidEnabled) return errorRedirect(res, 'unconfigured');
    const launch = boundedQuery(req, 'launch', 43);
    if (!ANDROID_OPAQUE.test(launch) || Object.keys(req.query).length !== 1) return errorRedirect(res, 'invalid');
    try {
      const instant = new Date(now());
      const { state, codeVerifier, codeChallenge } = createPkcePair(randomBytes);
      const stateHash = hashVkState(state);
      const flow = await db.claimAndroidBrowserLaunch({
        launchHash: androidDigest(launch), stateHash, returnUrl, now: instant.getTime(),
      });
      if (!flow) return errorRedirect(res, 'invalid');
      await db.createOAuthTransaction({
        provider: 'vk_android', stateHash, verifierSealed: flowCipher.seal(codeVerifier),
        redirectUri: config.redirectUri, expiresAt: new Date(flow.expiresAt), now: instant,
      });
      clearReplayCookie(req, res);
      setFlowCookie(req, res, state);
      return res.redirect(302, provider.authorizationUrl({ state, codeChallenge }));
    } catch {
      return errorRedirect(res, 'start_failed');
    }
  });

  router.post('/api/v1/auth/android/redeem', requireNative, androidLimiter, async (req, res) => {
    if (!validAndroidBody(req, ['flowId', 'ticket', 'verifier'])) return androidError(res, 400, 'ANDROID_INPUT_INVALID');
    const { flowId, ticket, verifier } = req.body;
    const credential = 'ad1_' + opaque();
    const instant = Number(now());
    const expiresAt = instant + androidSessionTtlMs;
    try {
      const result = await db.redeemAndroidAuthFlow({
        flowId, challenge: androidChallenge(verifier), returnUrl, ticketHash: androidDigest(ticket),
        now: instant, sessionId: crypto.randomUUID(), credentialHash: androidDigest(credential), expiresAt,
      });
      if (result === 'expired') return androidError(res, 410, 'ANDROID_FLOW_EXPIRED');
      if (result !== 'created') return androidError(res, 409, 'ANDROID_FLOW_INVALID');
      return res.status(201).json({ credential, expiresAt });
    } catch {
      return androidError(res, 503, 'ANDROID_AUTH_UNAVAILABLE');
    }
  });

  router.post('/api/v1/auth/android/cancel', requireNative, androidLimiter, async (req, res) => {
    if (!validAndroidBody(req, ['flowId', 'verifier'])) return androidError(res, 400, 'ANDROID_INPUT_INVALID');
    const { flowId, verifier } = req.body;
    try {
      const cancelled = await db.cancelAndroidAuthFlow({
        flowId, challenge: androidChallenge(verifier), returnUrl, now: Number(now()),
      });
      if (!cancelled) return androidError(res, 409, 'ANDROID_FLOW_INVALID');
      return res.json({ cancelled: true });
    } catch {
      return androidError(res, 503, 'ANDROID_AUTH_UNAVAILABLE');
    }
  });

  router.get('/api/v1/auth/vk/start', (req, res, next) => {
    setPrivateRedirectHeaders(res);
    next();
  }, startLimiter, async (req, res) => {
    if (config.enabled !== true || !provider) {
      return startFailure(req, res, {
        authError: 'unconfigured', status: 503,
        code: 'VK_ID_UNAVAILABLE', message: 'VK ID пока не подключён.',
      });
    }
    try {
      const instant = new Date(now());
      const { state, codeVerifier, codeChallenge } = createPkcePair(randomBytes);
      await db.createOAuthTransaction({
        provider: 'vk',
        stateHash: hashVkState(state),
        verifierSealed: flowCipher.seal(codeVerifier),
        redirectUri: config.redirectUri,
        expiresAt: new Date(instant.getTime() + config.flowTtlSeconds * 1_000),
        now: instant,
      });
      clearReplayCookie(req, res);
      setFlowCookie(req, res, state);
      const authorizationUrl = provider.authorizationUrl({ state, codeChallenge });
      if (isJsonStartHandshake(req)) return res.json({ authorizationUrl });
      return res.redirect(302, authorizationUrl);
    } catch {
      return startFailure(req, res, {
        authError: 'start_failed', status: 503,
        code: 'VK_ID_START_FAILED', message: 'Не удалось начать вход. Попробуйте ещё раз.',
      });
    }
  });

  router.get(CALLBACK_PATH, (req, res, next) => {
    setPrivateRedirectHeaders(res);
    clearFlowCookie(req, res);
    next();
  }, callbackLimiter, async (req, res) => {
    if (config.enabled !== true || !provider) return errorRedirect(res, 'unconfigured');

    const state = boundedQuery(req, 'state', 256);
    let cookieState = '';
    let replayState = '';
    try {
      cookieState = readCookie(req, FLOW_COOKIE);
      replayState = readCookie(req, REPLAY_COOKIE);
    } catch { return errorRedirect(res, 'invalid'); }
    if (!STATE_PATTERN.test(state)) return errorRedirect(res, 'invalid');
    if (!sameOpaqueValue(state, cookieState)) {
      return sameOpaqueValue(state, replayState) ? errorRedirect(res, 'replayed') : errorRedirect(res, 'invalid');
    }
    setReplayCookie(req, res, state);

    let consumed;
    let androidFlow;
    try {
      const stateHash = hashVkState(state);
      const bound = androidEnabled && await db.getAndroidAuthFlowByState(stateHash);
      if (bound && bound.returnUrl === returnUrl) androidFlow = bound;
      consumed = await db.consumeOAuthTransaction(stateHash, { now: new Date(now()) });
    }
    catch { return errorRedirect(res, 'failed'); }
    if (consumed.status !== 'ready') {
      const result = ['expired', 'missing'].includes(consumed.status)
        ? 'expired' : consumed.status === 'replayed' ? 'replayed' : 'invalid';
      if (androidFlow && result === 'expired') return androidReturn(res, androidFlow.flowId, { status: 'expired' });
      return errorRedirect(res, result);
    }
    const isAndroid = consumed.transaction.provider === 'vk_android';
    if (consumed.transaction.redirectUri !== config.redirectUri
        || (isAndroid ? !androidFlow : consumed.transaction.provider !== 'vk' || androidFlow)) {
      return errorRedirect(res, 'invalid');
    }
    function fail(code) {
      return isAndroid
        ? androidReturn(res, androidFlow.flowId, { status: code === 'cancelled' ? 'cancelled' : 'failed' })
        : errorRedirect(res, code);
    }
    if (isAndroid && androidFlow.cancelledAt) return fail('cancelled');
    if (isAndroid && androidFlow.expiresAt <= Number(now())) {
      return androidReturn(res, androidFlow.flowId, { status: 'expired' });
    }

    const providerError = boundedQuery(req, 'error', 64);
    if (providerError) {
      return fail(['access_denied', 'user_denied', 'cancel'].includes(providerError) ? 'cancelled' : 'provider');
    }
    const code = boundedQuery(req, 'code', 2_048);
    const deviceId = boundedQuery(req, 'device_id', 256);
    const responseType = boundedQuery(req, 'type', 32);
    if (!code || !deviceId || responseType !== 'code_v2') return fail('invalid');

    let verifier;
    try { verifier = flowCipher.open(consumed.transaction.verifierSealed); }
    catch { return fail('invalid'); }

    let identity;
    try {
      identity = await provider.authenticate({ code, state, deviceId, codeVerifier: verifier });
    } catch {
      return fail('provider');
    }
    if (!identity || identity.provider !== 'vk') return fail('provider');

    try {
      const user = await db.findOrCreateProviderUser({ ...identity, now: new Date(now()) });
      if (isAndroid) {
        const instant = Number(now());
        if (androidFlow.expiresAt <= instant) return androidReturn(res, androidFlow.flowId, { status: 'expired' });
        const ticket = opaque();
        const ticketExpiresAt = Math.min(androidFlow.expiresAt, instant + (config.mode === 'local' ? 30_000 : 60_000));
        const ready = await db.completeAndroidAuthFlow({
          flowId: androidFlow.flowId, returnUrl, username: user.username, ticketHash: androidDigest(ticket),
          ticketExpiresAt, now: instant,
        });
        if (!ready) return fail('failed');
        return androidReturn(res, androidFlow.flowId, { ticket });
      }
      const token = await issueToken(user.username, { verifiedLogin: true });
      setAuthCookie(req, res, token);
      return res.redirect(303, '/');
    } catch {
      return fail('failed');
    }
  });

  return router;
}
