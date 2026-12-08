import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { bindResponseOwner, requireExpectedOwner } from '../middleware/expected-owner.js';
import { moduleAttemptSchema } from '../validation/module-attempt.js';
import { prepareFullReadingSubmission } from '../reading/full-submissions.js';

import {
  buildReadingReport,
  READING_REPORT_MAX_ROWS,
  readingReportResponseSchema,
} from '../reading/report.js';

const FULL_SUBMISSION_MAX_BYTES = 8 * 1024;
const fullSubmissionLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false,
  keyGenerator: (req) => req.user,
  message: { error: { code: 'RATE_LIMITED', message: 'Слишком много сдач раздела чтения.' } },
});

// One owner-bound API contract serves the useful Base summary and, after a fresh server check,
// the Premium expansion. The client may request a scope; it never supplies the entitlement.
export function createReadingRoutes({
  authentication, db, voiceTutorLimits = {}, now = () => new Date(),
}) {
  const router = express.Router();
  const { auth } = authentication;

  router.post('/api/v1/reading/full-submissions', auth, fullSubmissionLimiter, async (req, res, next) => {
    if (!requireExpectedOwner(req, res, { allowBearerWithoutExpected: false })) return undefined;
    bindResponseOwner(res, req.user);
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body;
    if (Buffer.byteLength(JSON.stringify(body ?? null)) > FULL_SUBMISSION_MAX_BYTES) {
      return res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE' } });
    }
    if (Object.keys(req.query).length || !body || Object.keys(body).length !== 1
      || !Array.isArray(body.attempts) || body.attempts.length !== 2) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR' } });
    }
    const parsed = body.attempts.map((attempt) => moduleAttemptSchema.safeParse(attempt));
    const submission = parsed.every((attempt) => attempt.success)
      ? prepareFullReadingSubmission(parsed.map((attempt) => attempt.data)) : null;
    if (!submission) return res.status(400).json({ error: { code: 'VALIDATION_ERROR' } });
    try {
      if ((await db.getSub(req.user))?.active !== true) {
        return res.status(403).json({ error: { code: 'SUBSCRIPTION_REQUIRED' } });
      }
      const receipt = await db.commitFullReadingSubmission(req.user, submission, { now: now() });
      return res.status(receipt.duplicate ? 200 : 201).json(receipt);
    } catch (error) {
      const conflict = ['READING_ATTEMPT_ID_CONFLICT', 'READING_LEGACY_PARTIAL_CONFLICT'].includes(error?.message);
      if (conflict) return res.status(409).json({ error: { code: error.message } });
      if (error?.message === 'USER_NOT_FOUND') return res.status(409).json({ error: { code: 'OWNER_CHANGED' } });
      return next(error);
    }
  });

  router.get('/api/v1/reading/report', auth, async (req, res, next) => {
    const scope = String(req.query.scope || 'base');
    if (!['base', 'expanded'].includes(scope)) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Неизвестный вид отчёта Reading.' } });
    }
    if (!requireExpectedOwner(req, res)) return undefined;
    bindResponseOwner(res, req.user);
    try {
      res.setHeader('Cache-Control', 'no-store');
      const subscription = await db.getSub(req.user);
      if (subscription?.active !== true) {
        return res.status(403).json({ error: { code: 'SUBSCRIPTION_REQUIRED', message: 'Для Reading нужен активный доступ.' } });
      }
      if (scope === 'expanded') {
        const access = await db.getVoiceTutorAccess(req.user, voiceTutorLimits, now());
        if (access?.entitlements?.voice_tutor !== true) {
          return res.status(403).json({ error: { code: 'READING_PREMIUM_REQUIRED', message: 'Расширенный отчёт доступен с Premium.' } });
        }
      }
      const rows = await db.getReadingCompletedAttempts(req.user, { limit: READING_REPORT_MAX_ROWS });
      const report = buildReadingReport({ rows, scope, generatedAt: now() });
      const validated = readingReportResponseSchema.safeParse(report);
      if (!validated.success) throw new Error('READING_REPORT_RESPONSE_INVALID');
      return res.json(validated.data);
    } catch (error) { return next(error); }
  });

  return router;
}
