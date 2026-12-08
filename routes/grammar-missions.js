import express from 'express';
import { bindResponseOwner, requireExpectedOwner } from '../middleware/expected-owner.js';
import { grammarMissionAbandonRequestSchema, grammarMissionCompletionEnvelopeSchema,
  grammarMissionIssueRequestSchema, grammarMissionPlanBindSchema } from '../validation/grammar-mission.js';

const missionIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const planBlockPattern = /^asb_[0-9a-f]{16}_[0-9]{2}$/u;

export function createGrammarMissionRoutes({ authentication, access, service }) {
  const router = express.Router();
  const guards = [authentication.auth, access.requireActiveSubscription];
  const report = (error, res, next) => {
    if (!error?.code || !Number.isInteger(error.status)) return next(error);
    return res.status(error.status).json({ error: { code: error.code, message: error.code } });
  };
  const owner = (req, res, next) => {
    if (!requireExpectedOwner(req, res)) return undefined;
    bindResponseOwner(res, req.user);
    return next();
  };

  router.post('/api/v1/grammar/missions', ...guards, owner, async (req, res, next) => {
    const parsed = grammarMissionIssueRequestSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid issue request' } });
    try {
      const manifest = await service.issue(req.user, parsed.data);
      return res.status(201).json({ manifest });
    } catch (error) {
      if (error?.code === 'ACTIVE_MISSION_EXISTS') {
        try {
          return res.status(409).json({ error: { code: error.code, message: error.code },
            active: await service.active(req.user) });
        } catch (lookupError) { return next(lookupError); }
      }
      return report(error, res, next);
    }
  });

  router.get('/api/v1/grammar/missions/history', ...guards, owner, async (req, res, next) => {
    const { cursor, limit } = req.query;
    if (Array.isArray(cursor) || Array.isArray(limit)
      || (cursor != null && !missionIdPattern.test(cursor))
      || (limit != null && !/^[1-9][0-9]?$/u.test(limit))) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid history page' } });
    }
    try {
      return res.json(await service.history(req.user, { cursor: cursor || null,
        limit: limit == null ? 10 : Number(limit) }));
    } catch (error) { return report(error, res, next); }
  });

  router.get('/api/v1/grammar/missions/history/:missionId', ...guards, owner, async (req, res, next) => {
    if (!missionIdPattern.test(req.params.missionId)) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid mission id' } });
    }
    try {
      const detail = await service.historyDetail(req.user, req.params.missionId);
      return detail ? res.json(detail) : res.status(404).json({ error: {
        code: 'MISSION_NOT_FOUND', message: 'Mission not found',
      } });
    } catch (error) { return report(error, res, next); }
  });

  router.get('/api/v1/grammar/missions/plan-block/:sessionId/:blockId', ...guards, owner,
    async (req, res, next) => {
      if (!missionIdPattern.test(req.params.sessionId) || !planBlockPattern.test(req.params.blockId)) {
        return res.status(400).json({ error: { code: 'VALIDATION_ERROR' } });
      }
      try { return res.json({ item: await service.planForBlock(req.user,
        req.params.sessionId, req.params.blockId) }); }
      catch (error) { return report(error, res, next); }
    });

  router.get('/api/v1/grammar/missions/active', ...guards, owner, async (req, res, next) => {
    try {
      const active = await service.active(req.user);
      return res.json({ active: active ? {
        missionId: active.missionId, status: active.status, recovery: active.recovery,
        topicId: active.manifest.topicId, objectiveId: active.manifest.objectiveRef.objectiveId,
        mode: active.manifest.mode, catalogVersion: active.manifest.catalogVersion,
        missionRevision: active.missionRevision,
        issuedAt: active.manifest.issuedAt,
        expiresAt: active.manifest.expiresAt,
      } : null });
    } catch (error) { return report(error, res, next); }
  });

  router.get('/api/v1/grammar/missions/:missionId', ...guards, owner, async (req, res, next) => {
    if (!missionIdPattern.test(req.params.missionId)) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid mission id' } });
    }
    try {
      const mission = await service.get(req.user, req.params.missionId);
      if (!mission) return res.status(404).json({ error: { code: 'MISSION_NOT_FOUND', message: 'Mission not found' } });
      return res.json(mission);
    } catch (error) { return report(error, res, next); }
  });

  router.post('/api/v1/grammar/missions/:missionId/plan-binding', ...guards, owner, async (req, res, next) => {
    const parsed = grammarMissionPlanBindSchema.safeParse(req.body);
    if (!missionIdPattern.test(req.params.missionId) || !parsed.success) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR' } });
    }
    try { return res.json({ binding: await service.bindPlan(req.user, req.params.missionId, parsed.data) }); }
    catch (error) { return report(error, res, next); }
  });

  router.post('/api/v1/grammar/missions/:missionId/completions', ...guards, owner, async (req, res, next) => {
    if (!missionIdPattern.test(req.params.missionId)) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid mission id' } });
    }
    const parsed = grammarMissionCompletionEnvelopeSchema.safeParse(req.body);
    if (!parsed.success || parsed.data.missionId !== req.params.missionId) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid completion' } });
    }
    try {
      const receipt = await service.complete(req.user, parsed.data);
      return res.status(200).json({ receipt,
        plan: await service.planStatus(req.user, parsed.data.missionId) });
    }
    catch (error) { return report(error, res, next); }
  });

  router.get('/api/v1/grammar/missions/:missionId/receipt', ...guards, owner, async (req, res, next) => {
    if (!missionIdPattern.test(req.params.missionId)) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid mission id' } });
    }
    try {
      const receipt = await service.receipt(req.user, req.params.missionId);
      return receipt ? res.json({ receipt,
        plan: await service.planStatus(req.user, req.params.missionId) }) : res.status(404).json({ error: {
        code: 'RECEIPT_NOT_FOUND', message: 'Receipt not found',
      } });
    } catch (error) { return report(error, res, next); }
  });

  router.get('/api/v1/grammar/missions/:missionId/plan-status', ...guards, owner, async (req, res, next) => {
    if (!missionIdPattern.test(req.params.missionId)) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR' } });
    }
    try {
      const plan = await service.planStatus(req.user, req.params.missionId);
      return plan ? res.json({ plan }) : res.status(404).json({ error: { code: 'RECEIPT_NOT_FOUND' } });
    } catch (error) { return report(error, res, next); }
  });

  router.post('/api/v1/grammar/missions/:missionId/abandon', ...guards, owner, async (req, res, next) => {
    if (!missionIdPattern.test(req.params.missionId)) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid mission id' } });
    }
    const parsed = grammarMissionAbandonRequestSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: {
      code: 'VALIDATION_ERROR', message: 'Invalid abandon request',
    } });
    try {
      return res.json({ receipt: await service.abandon(req.user, req.params.missionId,
        parsed.data.expectedMissionRevision) });
    } catch (error) { return report(error, res, next); }
  });

  router.get('/api/v1/grammar/objectives', ...guards, owner, async (req, res, next) => {
    try { return res.json({ items: await service.objectives(req.user) }); }
    catch (error) { return report(error, res, next); }
  });
  router.get('/api/v1/grammar/catalog', ...guards, owner, (req, res, next) => {
    try { return res.json(service.catalog()); }
    catch (error) { return report(error, res, next); }
  });
  return router;
}
