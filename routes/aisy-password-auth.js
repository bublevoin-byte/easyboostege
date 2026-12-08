import { randomBytes, randomUUID } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { androidDigest, isCookieFreeNativeRequest } from '../security/android-session.js';
import { createAisyPasswordService, parseAisyCredentials } from '../security/aisy-password.js';
import { bindResponseOwner, requireExpectedOwner } from '../middleware/expected-owner.js';

const PASSWORD_PATH = '/api/v1/auth/aisy';
const WINDOW_MS = 15 * 60 * 1000;

const errors = Object.freeze({
  input: [400, 'AISY_INPUT_INVALID', 'Проверьте логин и пароль.'],
  invalid: [401, 'AISY_INVALID_CREDENTIALS', 'Логин или пароль не подошёл.'],
  occupied: [409, 'AISY_LOGIN_UNAVAILABLE', 'Этот логин недоступен.'],
  linked: [409, 'AISY_ALREADY_LINKED', 'У этого аккаунта уже есть логин Aisy.'],
  recent: [403, 'AISY_RECENT_LOGIN_REQUIRED', 'Войдите в этот аккаунт заново и повторите привязку.'],
  forbidden: [403, 'FORBIDDEN', 'Этот способ входа доступен ученикам.'],
  origin: [403, 'CROSS_SITE_REQUEST_REJECTED', 'Межсайтовый запрос отклонён.'],
  native: [403, 'ANDROID_NATIVE_REQUIRED', 'Войдите через приложение Aisy.'],
  unavailable: [503, 'AISY_AUTH_UNAVAILABLE', 'Вход Aisy сейчас недоступен. Повторите позже.'],
});

function fail(res, problem) {
  const [status, code, message] = errors[problem];
  return res.status(status).json({ error: { code, message } });
}

function limiter(limit, keyGenerator) {
  return rateLimit({
    windowMs: WINDOW_MS,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    ...(keyGenerator ? { keyGenerator } : {}),
    message: { error: { code: 'RATE_LIMITED', message: 'Слишком много попыток. Попробуйте позже.' } },
  });
}

export function createAisyPasswordRoutes({ config, authentication, db, androidSessionTtlMs }) {
  const router = Router();
  const passwords = createAisyPasswordService();
  const loginIpLimit = limiter(25);
  const loginAccountLimit = limiter(10, (req) => req.aisyCredentials.login);
  const registerLimit = limiter(8);
  const linkLimit = limiter(8, (req) => req.user);
  const { auth, issueToken, setAuthCookie } = authentication;

  function enabled(req, res, next) {
    return config.enabled ? next() : fail(res, 'unavailable');
  }

  function sameOrigin(req) {
    return req.get('origin') === config.applicationOrigin && req.get('sec-fetch-site') !== 'cross-site';
  }

  function webTransport(req, res, next) {
    if (!sameOrigin(req) || req.headers.authorization !== undefined) return fail(res, 'origin');
    return next();
  }

  function nativeTransport(req, res, next) {
    if (!config.androidAudience) return fail(res, 'unavailable');
    if (!isCookieFreeNativeRequest(req) || req.headers.authorization !== undefined) return fail(res, 'native');
    return next();
  }

  function studentOwner(req, res, next) {
    if (req.role !== 'student') return fail(res, 'forbidden');
    if (!requireExpectedOwner(req, res, { allowBearerWithoutExpected: false })) return undefined;
    bindResponseOwner(res, req.user);
    return next();
  }

  function credentials(req, res, next) {
    if (!req.is('application/json') || Object.keys(req.query).length) return fail(res, 'input');
    const parsed = parseAisyCredentials(req.body);
    if (!parsed) return fail(res, 'input');
    req.aisyCredentials = parsed;
    return next();
  }

  async function startSession(req, res, username, status, native) {
    if (native) {
      const credential = 'ad1_' + randomBytes(32).toString('base64url');
      const expiresAt = Date.now() + androidSessionTtlMs;
      const created = await db.createAndroidAisySession({
        username, sessionId: randomUUID(), credentialHash: androidDigest(credential),
        audience: config.androidAudience, expiresAt,
      });
      if (!created) return fail(res, 'unavailable');
      return res.status(status).json({ credential, expiresAt });
    }
    const token = await issueToken(username, { verifiedLogin: true, learnerOnly: true });
    setAuthCookie(req, res, token);
    return res.status(status).json({ authenticated: true });
  }

  function register(native) {
    return async (req, res) => {
      const { login, password } = req.aisyCredentials;
      try {
        const result = await db.registerAisyPasswordUser({ login, passwordHash: await passwords.hash(password) });
        if (result.status === 'login_unavailable') return fail(res, 'occupied');
        return await startSession(req, res, result.username, 201, native);
      } catch {
        return fail(res, 'unavailable');
      }
    };
  }

  function login(native) {
    return async (req, res) => {
      const { login, password } = req.aisyCredentials;
      try {
        const record = await db.getAisyPasswordCredential(login);
        if (!await passwords.verify(password, record?.passwordHash) || !record) return fail(res, 'invalid');
        return await startSession(req, res, record.username, 200, native);
      } catch {
        return fail(res, 'unavailable');
      }
    };
  }

  router.post(PASSWORD_PATH + '/register', enabled, webTransport, registerLimit, credentials, register(false));
  router.post(PASSWORD_PATH + '/login', enabled, webTransport, loginIpLimit, credentials, loginAccountLimit, login(false));
  router.post(PASSWORD_PATH + '/android/register', enabled, nativeTransport, registerLimit, credentials, register(true));
  router.post(PASSWORD_PATH + '/android/login', enabled, nativeTransport, loginIpLimit, credentials, loginAccountLimit, login(true));

  router.get(PASSWORD_PATH + '/link', auth, studentOwner, async (req, res) => {
    try {
      const linked = config.enabled && await db.hasAisyPasswordCredential(req.user);
      return res.json({ enabled: config.enabled, linked });
    } catch {
      return fail(res, 'unavailable');
    }
  });

  router.post(PASSWORD_PATH + '/link', enabled, auth, studentOwner, linkLimit, credentials, async (req, res) => {
    const { login: requestedLogin, password } = req.aisyCredentials;
    const recentAfter = Date.now() - WINDOW_MS;
    if (!req.androidSession && !sameOrigin(req)) return fail(res, 'origin');
    if (!req.sessionId) return fail(res, 'recent');
    try {
      const result = await db.linkAisyPasswordCredential({
        username: req.user, sessionId: req.sessionId, login: requestedLogin,
        passwordHash: await passwords.hash(password), recentAfter,
      });
      if (result === 'already_linked') return fail(res, 'linked');
      if (result === 'login_unavailable') return fail(res, 'occupied');
      if (result === 'recent_login_required') return fail(res, 'recent');
      return res.json({ enabled: true, linked: true });
    } catch {
      return fail(res, 'unavailable');
    }
  });

  return router;
}
