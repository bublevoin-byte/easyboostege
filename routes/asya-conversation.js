import crypto from 'node:crypto';
import express from 'express';
import { bindResponseOwner, requireExpectedOwner } from '../middleware/expected-owner.js';
import { asyaStrictSessionActive } from '../voice-tutor/conversation.js';

const KEY = /^[A-Za-z0-9._:-]{8,100}$/u;
const ID = /^[0-9a-f-]{36}$/iu;
const REASONS = Object.freeze({
  ASYA_STRICT_SESSION_ACTIVE: 'Сначала завершите активную диагностику или пробный ЕГЭ. Во время проверки Ася не подсказывает ответы, в том числе в другой вкладке.',
  VOICE_TUTOR_PREMIUM_REQUIRED: 'Разговор с Асей доступен при активном Premium. Проверить доступ можно в профиле.',
  VOICE_TUTOR_DISABLED: 'Голос Аси временно отключён на стороне сервиса. Разделы подготовки и текстовые разборы продолжают работать.',
  VOICE_TUTOR_COST_KILL_SWITCH: 'Новые голосовые подключения временно приостановлены. Попробуйте позже.',
  VOICE_TUTOR_ZDR_NOT_CONFIRMED: 'Подключение голоса ожидает подтверждения настроек приватности сервиса. Аудио не передаётся.',
  VOICE_TUTOR_PROVIDER_NOT_CONFIGURED: 'Голос Аси пока не настроен на стороне сервиса. Попробуйте позже.',
  PRIVACY_CONSENT_REQUIRED: 'Нужно отдельное согласие на обработку голоса по текущей политике. Его можно дать здесь.',
  VOICE_TUTOR_SESSION_ACTIVE: 'Уже открыт голосовой разговор или разбор. Завершите его перед новым подключением.',
  VOICE_TUTOR_DAILY_QUOTA_EXHAUSTED: 'Голосовые минуты на сегодня закончились. Они обновятся завтра по UTC.',
  VOICE_TUTOR_MONTHLY_QUOTA_EXHAUSTED: 'Голосовые минуты на этот месяц закончились.',
  VOICE_TUTOR_SESSION_EXPIRED: 'Этот разговор завершён. Можно начать новый.',
  VOICE_TUTOR_SESSION_NOT_FOUND: 'Разговор не найден в этом аккаунте.',
  VOICE_TUTOR_PROXY_TICKET_ALREADY_ISSUED: 'Подключение уже готовится. Повторите запрос, чтобы восстановить тот же разговор.',
  VOICE_TUTOR_PROXY_TICKET_REPLAYED: 'Этот разговор уже подключался. Завершите его и начните новый.',
  VOICE_TUTOR_PROXY_TICKET_REISSUE_LIMIT: 'Повторное подключение не удалось. Завершите этот разговор и начните новый.',
  IDEMPOTENCY_CONFLICT: 'Этот запрос уже относится к другому голосовому разбору.',
});

export function createAsyaConversationRoutes({ authentication, db, limits, policy = () => ({}),
  configured = false, privacyPolicyVersion, sessionStartLimiter = (_req, _res, next) => next(),
  now = () => new Date(), stopSession = async () => {}, ticketTtlSeconds = 30,
} = {}) {
  const router = express.Router();
  router.use('/api/v1/asya', authentication.auth, (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireExpectedOwner(req, res)) return;
    bindResponseOwner(res, req.user);
    next();
  });

  async function capability(username) {
    const [access, consent, strict] = await Promise.all([
      db.getVoiceTutorAccess(username, limits, now()), db.getPrivacyConsent(username),
      asyaStrictSessionActive(db, username, now()),
    ]);
    const currentPolicy = policy();
    const reasons = [];
    if (strict) reasons.push('ASYA_STRICT_SESSION_ACTIVE');
    if (!access.entitlements?.voice_tutor) reasons.push('VOICE_TUTOR_PREMIUM_REQUIRED');
    if (currentPolicy.enabled !== true) reasons.push('VOICE_TUTOR_DISABLED');
    else if (currentPolicy.costKillSwitch) reasons.push('VOICE_TUTOR_COST_KILL_SWITCH');
    else if (currentPolicy.requireZdr && !currentPolicy.zdrAttested) reasons.push('VOICE_TUTOR_ZDR_NOT_CONFIRMED');
    if (!configured) reasons.push('VOICE_TUTOR_PROVIDER_NOT_CONFIGURED');
    const currentConsent = consent?.voice_processing === true && consent.policy_version === privacyPolicyVersion;
    if (!currentConsent) reasons.push('PRIVACY_CONSENT_REQUIRED');
    if (access.voice_tutor?.active_session) reasons.push('VOICE_TUTOR_SESSION_ACTIVE');
    if (access.entitlements?.voice_tutor && !access.voice_tutor?.daily_remaining_seconds) reasons.push('VOICE_TUTOR_DAILY_QUOTA_EXHAUSTED');
    if (access.entitlements?.voice_tutor && !access.voice_tutor?.monthly_remaining_seconds) reasons.push('VOICE_TUTOR_MONTHLY_QUOTA_EXHAUSTED');
    return {
      available: reasons.length === 0,
      reasons: reasons.map(code => ({ code, message: REASONS[code] })),
      consent_required: !currentConsent,
      text_allowed: consent?.text_processing === true && consent.policy_version === privacyPolicyVersion,
      policy_version: privacyPolicyVersion,
      ...access,
      session_seconds: limits.sessionSeconds,
    };
  }
  function reject(res, code, status = 409) {
    return res.status(status).json({ error: { code, message: REASONS[code] || 'Не удалось подключить Асю. Обновите доступность и повторите.' } });
  }

  router.get('/api/v1/asya/capability', async (req, res, next) => {
    try { res.json(await capability(req.user)); } catch (error) { next(error); }
  });
  router.post('/api/v1/asya/sessions', sessionStartLimiter, async (req, res, next) => {
    const key = String(req.get('Idempotency-Key') || '');
    if (!KEY.test(key) || !req.body || Object.keys(req.body).length) return reject(res, 'VALIDATION_ERROR', 400);
    try {
      const available = await capability(req.user);
      // The repository resolves a same-key replay before charging quota. A different key
      // still goes through its atomic one-active-session and quota checks.
      const gate = available.reasons.find(reason => !['VOICE_TUTOR_SESSION_ACTIVE', 'VOICE_TUTOR_DAILY_QUOTA_EXHAUSTED', 'VOICE_TUTOR_MONTHLY_QUOTA_EXHAUSTED'].includes(reason.code));
      if (gate) return reject(res, gate.code, gate.code === 'PRIVACY_CONSENT_REQUIRED' ? 403 : 409);
      const result = await db.reserveVoiceTutorSession(req.user, {
        id: crypto.randomUUID(), idempotencyKey: key, limits, sessionKind: 'conversation',
      });
      const stored = await db.getVoiceTutorSession(req.user, result.session.id);
      if (stored.session_kind !== 'conversation') return reject(res, 'IDEMPOTENCY_CONFLICT');
      if (stored.status !== 'active') return reject(res, 'VOICE_TUTOR_SESSION_EXPIRED');
      const ticket = crypto.randomBytes(32).toString('base64url');
      const expiresAt = new Date(Math.min(new Date(stored.expires_at).getTime(), now().getTime() + ticketTtlSeconds * 1000));
      await db.issueVoiceTutorProxyTicket(req.user, stored.id, {
        ticketHash: crypto.createHash('sha256').update(ticket).digest('hex'),
        idempotencyKey: key, expiresAt, reissue: Boolean(stored.proxy_ticket_hash),
      });
      return res.status(result.created ? 201 : 200).json({
        session: { id: stored.id, session_kind: 'conversation', expires_at: stored.expires_at, reserved_seconds: stored.reserved_seconds },
        realtime: { ticket, expires_at: expiresAt.toISOString(), proxy_url: '/api/v1/voice-tutor/realtime' },
      });
    } catch (error) {
      if (REASONS[error.code]) return reject(res, error.code);
      return next(error);
    }
  });
  router.post('/api/v1/asya/sessions/:id/finish', async (req, res, next) => {
    if (!ID.test(req.params.id)) return reject(res, 'VOICE_TUTOR_SESSION_NOT_FOUND', 404);
    try {
      const stored = await db.getVoiceTutorSession(req.user, req.params.id);
      if (stored?.session_kind !== 'conversation') return reject(res, 'VOICE_TUTOR_SESSION_NOT_FOUND', 404);
      await stopSession(req.user, stored.id);
      await db.finishVoiceTutorSession(req.user, stored.id, { limits, now: now() });
      return res.json({ finished: true });
    } catch (error) { return next(error); }
  });
  return router;
}
