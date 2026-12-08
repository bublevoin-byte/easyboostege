import express from 'express';
import { z } from 'zod';
import { bindResponseOwner } from '../middleware/expected-owner.js';
import { createWritingLearningService } from '../services/writing-learning.js';

const uuid = z.string().uuid();
const sourceId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const startSchema = z.object({
  requestId: uuid, sourceAttemptId: sourceId, goalId: z.string().min(1).max(120),
}).strict();
const eventSchema = z.object({
  eventId: uuid, expectedRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  type: z.enum(['continue', 'answer', 'help', 'start_delayed']),
  answer: z.string().min(1).max(300).refine((answer) => answer.trim().length > 0).optional(),
}).strict().refine((event) => (event.type === 'answer') === (event.answer !== undefined));
const optionsSchema = z.object({ attemptId: z.string().regex(/^[1-9][0-9]{0,15}$/u) }).strict()
  .transform((query) => Number(query.attemptId)).pipe(sourceId);

export function createWritingLearningRoutes({
  authentication, access, db, enabled = false, now = () => new Date(),
}) {
  const router = express.Router();
  const service = createWritingLearningService({ db, enabled, now });
  const prefix = '/api/v1/writing-learning';

  router.use(prefix, (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    next();
  }, authentication.auth, (req, res, next) => {
    if (req.get('X-EasyBoost-Expected-Owner') !== req.user) {
      return res.status(req.get('X-EasyBoost-Expected-Owner') == null ? 400 : 409).json({
        error: { code: req.get('X-EasyBoost-Expected-Owner') == null ? 'EXPECTED_OWNER_REQUIRED' : 'OWNER_CHANGED' },
      });
    }
    bindResponseOwner(res, req.user);
    next();
  });

  function handle(operation) {
    return async (req, res, next) => {
      try {
        const output = await operation(req, res);
        if (!res.headersSent) res.json(output);
      } catch (error) {
        if (res.headersSent) return;
        if (error.code?.startsWith('WRITING_LEARNING_') && Number.isInteger(error.status)) {
          return res.status(error.status).json({ error: { code: error.code } });
        }
        next(error);
      }
    };
  }

  function parse(schema, value) {
    const result = schema.safeParse(value);
    if (!result.success) throw Object.assign(new Error('WRITING_LEARNING_INPUT_INVALID'), {
      code: 'WRITING_LEARNING_INPUT_INVALID', status: 400,
    });
    return result.data;
  }

  router.get(`${prefix}/options`, handle((req) => service.options(req.user, parse(optionsSchema, req.query))));
  router.post(`${prefix}/sessions`, handle((req, res) => service.start(req.user, parse(startSchema, req.body), {
    async assertActiveAccess() {
      let allowed = false;
      let deniedError;
      await access.requireActiveSubscription(req, res, (error) => {
        deniedError = error;
        allowed = !error;
      });
      if (deniedError) throw deniedError;
      if (!allowed) throw Object.assign(new Error('WRITING_LEARNING_ACCESS_REQUIRED'), {
        code: 'WRITING_LEARNING_ACCESS_REQUIRED', status: 403,
      });
    },
  })));
  router.get(`${prefix}/sessions/:id`, handle((req) => service.get(req.user, parse(uuid, req.params.id))));
  router.post(`${prefix}/sessions/:id/events`, handle((req) => service.event(
    req.user, parse(uuid, req.params.id), parse(eventSchema, req.body),
  )));
  router.get(`${prefix}/progress`, handle((req) => service.progress(req.user)));
  return router;
}
