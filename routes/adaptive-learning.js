import crypto from 'node:crypto';
import express from 'express';
import { bindResponseOwner, validateExpectedOwner } from '../middleware/expected-owner.js';
import { GRAMMAR_CATALOG } from '../public/grammar-catalog.js';
import { buildGrammarRecommendation } from '../services/grammar-recommendation.js';

import { buildAdaptiveLearningProfile } from '../adaptive-learning/profile.js';
import { adaptiveLearningGoalPublicDto } from '../adaptive-learning/goal-dto.js';
import {
  adaptiveLearningProfilePublicDto,
  adaptiveLearningProfileSnapshotDto,
} from '../adaptive-learning/repository-dto.js';
import { adaptiveDiagnosticPublicDto } from '../adaptive-learning/diagnostic-dto.js';
import {
  adaptivePlanInputFingerprint,
  buildAdaptiveLearningPlan,
} from '../adaptive-learning/plan.js';
import { adaptiveLearningPlanPublicDto } from '../adaptive-learning/plan-dto.js';
import {
  ADAPTIVE_ACTIVITY_REGISTRY,
  adaptiveActivityRequiresPremiumDepth,
  adaptiveSessionWeekStart,
  buildAdaptiveSessionPreview,
  buildAdaptiveSessionReplacement,
  createAdaptiveLearningSessionFromPreview,
} from '../adaptive-learning/session.js';
import { adaptiveLearningSessionPublicDto } from '../adaptive-learning/session-dto.js';
import {
  applyAdaptiveRetentionState,
  buildAdaptiveLanguageOrientation,
  buildAdaptiveRetentionState,
} from '../adaptive-learning/retention.js';
import { buildAdaptiveDetailedReport } from '../adaptive-learning/report.js';
import { buildEgeMockDashboardSummary } from '../ege-mock/result.js';
import {
  ADAPTIVE_EXECUTION_CLAIM_TTL_MS,
  adaptiveCompletedBlockDto,
  adaptiveEvidenceContext,
  adaptiveExecutionRequestHash,
  adaptiveExecutionSummary,
  adaptiveExecutionToken,
  adaptiveExecutionTokenHash,
  adaptivePlanDelta,
  adaptiveProfileDelta,
} from '../adaptive-learning/session-execution.js';
import {
  DIAGNOSTIC_REGISTRY,
  getDiagnosticItem,
  getDiagnosticPolicy,
  selectDiagnosticItem,
} from '../adaptive-learning/diagnostic-catalog.js';
import {
  adaptiveDiagnosticAnswerSchema,
  adaptiveDiagnosticCompleteSchema,
  adaptiveDiagnosticStartSchema,
  adaptiveGoalSchema,
  adaptiveSessionCreateSchema,
  adaptiveSessionAdvanceSchema,
  adaptiveSessionAttemptBindSchema,
  adaptiveSessionFinishSchema,
  adaptiveSessionPreviewSchema,
  adaptiveSessionReplacementSchema,
  adaptiveSessionStartSchema,
  isFutureExamDate,
} from '../validation/adaptive-learning.js';

const IDEMPOTENCY_KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{15,119}$/u;
const DIAGNOSTIC_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const SESSION_ID = DIAGNOSTIC_ID;
const DIAGNOSTIC_START_RATE_LIMIT = 12;
const DIAGNOSTIC_START_RATE_WINDOW_MS = 60 * 60 * 1_000;
const DIAGNOSTIC_START_RATE_MAX_USERS = 10_000;

function createDiagnosticStartRateGate() {
  const windows = new Map();
  return {
    take(username, instant) {
      const instantMs = instant.getTime();
      const current = windows.get(username);
      if (current && current.resetAt > instantMs) {
        if (current.count >= DIAGNOSTIC_START_RATE_LIMIT) return false;
        current.count += 1;
        windows.delete(username);
        windows.set(username, current);
        return true;
      }
      if (!current && windows.size >= DIAGNOSTIC_START_RATE_MAX_USERS) {
        windows.delete(windows.keys().next().value);
      }
      windows.delete(username);
      windows.set(username, {
        count: 1,
        resetAt: instantMs + DIAGNOSTIC_START_RATE_WINDOW_MS,
      });
      return true;
    },
  };
}

function requestHash(goal) {
  return crypto.createHash('sha256').update(JSON.stringify([
    goal.targetExam, goal.targetScore, goal.examDate, goal.weeklyMinutes,
  ])).digest('hex');
}

function diagnosticStopReason({ answeredItems, startedAt, now: instant, hasNextItem, policy }) {
  const elapsedSeconds = Math.max(0, (instant.getTime() - new Date(startedAt).getTime()) / 1_000);
  if (answeredItems >= policy.maximumItems) return 'maximum_items';
  if (answeredItems >= policy.targetItems) return 'target_coverage';
  if (elapsedSeconds >= policy.maximumSeconds) return 'maximum_time';
  if (answeredItems >= policy.minimumItems
    && elapsedSeconds >= policy.targetSeconds) return 'target_time';
  if (!hasNextItem) return 'catalog_exhausted';
  return null;
}

function unsupportedDiagnosticCatalog(res) {
  return res.status(409).json({ error: { code: 'DIAGNOSTIC_CATALOG_UNSUPPORTED' } });
}

function adaptiveStartPublicSnapshot(snapshot, executionTokenSecret) {
  if (snapshot?.recoveryAttempt) {
    const attempt = snapshot.recoveryAttempt;
    const validAttempt = ['module', 'voice_tutor_repeat'].includes(attempt?.type)
      ? DIAGNOSTIC_ID.test(String(attempt.id || ''))
      : ['writing', 'speaking'].includes(attempt?.type)
        && Number.isSafeInteger(Number(attempt.id)) && Number(attempt.id) > 0;
    if (!validAttempt || Object.hasOwn(snapshot, 'executionClaimId')
      || Object.hasOwn(snapshot, 'executionClaim')
      || !snapshot.block || !snapshot.execution) {
      throw new Error('ADAPTIVE_SESSION_EXECUTION_SNAPSHOT_INVALID');
    }
    return snapshot;
  }
  const claimId = snapshot?.executionClaimId;
  if (!DIAGNOSTIC_ID.test(String(claimId || ''))) {
    throw new Error('ADAPTIVE_SESSION_EXECUTION_SNAPSHOT_INVALID');
  }
  const { executionClaimId, ...publicSnapshot } = snapshot;
  return {
    ...publicSnapshot,
    executionClaim: adaptiveExecutionToken(executionClaimId, executionTokenSecret),
  };
}

export function createAdaptiveLearningRoutes({
  authentication,
  db,
  now = () => new Date(),
  enabled = false,
  executionTokenSecret,
  diagnosticRegistry = DIAGNOSTIC_REGISTRY,
  activityRegistry = ADAPTIVE_ACTIVITY_REGISTRY,
  voiceTutorLimits = {},
}) {
  const router = express.Router();
  const { auth } = authentication;
  router.use('/api/v1/adaptive-learning', auth, (req, res, next) => {
    if (!validateExpectedOwner(req, res)) return;
    bindResponseOwner(res, req.user);
    next();
  });
  if (enabled && (typeof executionTokenSecret !== 'string' || executionTokenSecret.length < 32)) {
    throw new Error('ADAPTIVE_EXECUTION_TOKEN_CONFIG_INVALID');
  }
  const diagnosticStartRateGate = createDiagnosticStartRateGate();

  async function adaptiveAccess(username) {
    const [subscription, voice, usage] = await Promise.all([
      typeof db.getSub === 'function' ? db.getSub(username) : { active: false },
      typeof db.getVoiceTutorAccess === 'function'
        ? db.getVoiceTutorAccess(username, voiceTutorLimits, now())
        : { entitlements: { voice_tutor: false } },
      typeof db.getAdaptiveLearningCommercialUsage === 'function'
        ? db.getAdaptiveLearningCommercialUsage(username)
        : {
          shortDiagnosticsCompleted: 0, deepDiagnosticsCompleted: 0,
          sessionsCreated: 0, sessionsCompleted: 0,
        },
    ]);
    const base = subscription?.active === true;
    const premium = base && voice?.entitlements?.voice_tutor === true;
    const tier = premium ? 'premium' : base ? 'base' : 'free';
    return {
      tier,
      capabilities: {
        resultSummary: true,
        shortDiagnostic: base,
        deepDiagnostic: premium,
        demoSession: false,
        continuousPlan: base,
        arbitrarySessions: base,
        adaptivePlan: base,
        premiumDepth: premium,
        writingSpeakingDepth: premium,
        voiceTutorHandoff: premium,
        languageOrientation: premium,
        detailedReports: premium,
      },
      usage: {
        shortDiagnosticCompleted: Number(usage.shortDiagnosticsCompleted) > 0,
        deepDiagnosticsCompleted: Number(usage.deepDiagnosticsCompleted),
        demoSessionUsed: Number(usage.sessionsCreated) > 0,
        sessionsCreated: Number(usage.sessionsCreated),
        sessionsCompleted: Number(usage.sessionsCompleted),
      },
      limits: { freeDemoDurationMinutes: 15 },
    };
  }

  function commercialError(code) {
    return Object.assign(new Error(code), { code });
  }

  function requireSessionAccess(access, { durationMinutes = null, existingSession = false } = {}) {
    if (access.tier !== 'free') return;
    if (durationMinutes != null && Number(durationMinutes) !== access.limits.freeDemoDurationMinutes) {
      throw commercialError('ADAPTIVE_BASE_REQUIRED');
    }
    if (existingSession) return;
    if (access.usage.demoSessionUsed) throw commercialError('ADAPTIVE_FREE_DEMO_USED');
  }

  function owedRepeatBlock(block) {
    return block?.kind === 'learning' && block?.launch?.kind === 'voice_tutor_recovery';
  }

  async function requireStoredSessionAccess(username, session, { block = null, allowFinish = false } = {}) {
    const access = await adaptiveAccess(username);
    if (access.tier !== 'free') return access;
    const scope = await db.getAdaptiveLearningSessionCommercialScope(username, session.id);
    if (scope === 'free_demo') {
      requireSessionAccess(access, { existingSession: true });
      return access;
    }
    if (owedRepeatBlock(block)) return access;
    if (allowFinish && (session.blocks || []).every((item) => (
      item.kind === 'break' || owedRepeatBlock(item)
    ))) return access;
    throw commercialError('ADAPTIVE_BASE_REQUIRED');
  }

  async function requireDiagnosticAccess(username, policy) {
    const access = await adaptiveAccess(username);
    if (policy?.depth === 'deep' && !access.capabilities.deepDiagnostic) {
      throw commercialError('ADAPTIVE_PREMIUM_REQUIRED');
    }
    if (policy?.depth !== 'deep' && access.tier === 'free'
      && access.usage.shortDiagnosticCompleted) {
      throw commercialError('ADAPTIVE_FREE_DIAGNOSTIC_USED');
    }
    return access;
  }

  async function requireDiagnosticContinuationAccess(username, policy) {
    if (policy?.depth !== 'deep') return adaptiveAccess(username);
    const access = await adaptiveAccess(username);
    if (!access.capabilities.deepDiagnostic) throw commercialError('ADAPTIVE_PREMIUM_REQUIRED');
    return access;
  }

  async function requireCurrentPremiumDepth(username, block) {
    if (!adaptiveActivityRequiresPremiumDepth(block)) return;
    const access = await adaptiveAccess(username);
    if (!access.capabilities.premiumDepth) throw new Error('ADAPTIVE_PREMIUM_REQUIRED');
  }

  async function retentionState(username, profile, sources) {
    const recoveryMap = typeof db.getVoiceTutorRecoveryMap === 'function'
      ? await db.getVoiceTutorRecoveryMap(username, { limits: voiceTutorLimits, now: now() })
      : {};
    return buildAdaptiveRetentionState({
      profile,
      recoveryMap,
      diagnosticCompletions: sources?.diagnosticCompletions || [],
      now: now(),
    });
  }

  function adaptiveOverviewRetryRequired() {
    return Object.assign(new Error('ADAPTIVE_PROFILE_RETRY_REQUIRED'), {
      code: 'ADAPTIVE_PROFILE_RETRY_REQUIRED', status: 409, retryable: true,
    });
  }

  async function overview(username, { remainingPlanRetries = 2, includePlan = enabled } = {}) {
    const egeMockHistory = typeof db.getEgeMockHistory === 'function'
      ? await db.getEgeMockHistory(username) : { baselineAttemptId: null, attempts: [] };
    const [goal, sources, access, grammarMastery] = await Promise.all([
      db.getAdaptiveLearningGoal(username),
      db.getAdaptiveLearningEvidenceSources(username),
      adaptiveAccess(username),
      typeof db.migrateGrammarMastery === 'function' ? db.migrateGrammarMastery(username) : {},
    ]);
    const egeMock = buildEgeMockDashboardSummary(egeMockHistory);
    const grammarRecommendation = buildGrammarRecommendation({
      mastery: grammarMastery,
      catalog: GRAMMAR_CATALOG,
      examDate: goal?.examDate ?? goal?.exam_date ?? null,
      now: now(),
    });
    const baseProfile = buildAdaptiveLearningProfile(sources, { diagnosticRegistry });
    const retention = await retentionState(username, baseProfile, sources);
    const profile = applyAdaptiveRetentionState(baseProfile, retention);
    let authoritativeProfile;
    try {
      authoritativeProfile = await db.saveAdaptiveLearningProfile(username, profile, {
        now: now(), verifyCurrentEvidence: true, diagnosticRegistry,
      });
    } catch (error) {
      if (error?.message === 'ADAPTIVE_PROFILE_EVIDENCE_STALE' && remainingPlanRetries > 0) {
        return overview(username, {
          remainingPlanRetries: remainingPlanRetries - 1,
          includePlan,
        });
      }
      if (error?.message !== 'ADAPTIVE_PROFILE_EVIDENCE_STALE') throw error;
      throw adaptiveOverviewRetryRequired();
    }
    const publicProfile = adaptiveLearningProfilePublicDto(authoritativeProfile);
    let plan = null;
    if (goal && includePlan) {
      const previousPlan = await db.getCurrentAdaptiveLearningPlan(username);
      if (access.tier === 'free' && access.usage.demoSessionUsed && previousPlan) {
        return {
          goal: adaptiveLearningGoalPublicDto(goal),
          profile: publicProfile,
          plan: adaptiveLearningPlanPublicDto(previousPlan),
          grammarRecommendation,
          retention,
          access,
          egeMock,
        };
      }
      const basePlanRevision = previousPlan?.revision ?? null;
      const instant = now();
      const calculated = buildAdaptiveLearningPlan({
        goal,
        profile: publicProfile,
        previousPlan,
        now: instant,
      });
      try {
        const saved = await db.saveAdaptiveLearningPlan(username, {
          id: crypto.randomUUID(),
          inputFingerprint: adaptivePlanInputFingerprint({
            goal, profile: publicProfile, basePlanRevision, now: instant,
          }),
          basePlanRevision,
          goalId: goal.id,
          goalRevision: goal.revision,
          taxonomyVersion: publicProfile.taxonomyVersion,
          profileCalculationRevision: publicProfile.profileCalculationRevision,
          profileEvidenceWatermarkVersion: publicProfile.evidenceWatermarkVersion,
          profileEvidenceObservedAt: publicProfile.evidenceObservedAt,
          profileEvidenceSourceCount: publicProfile.evidenceSourceCount,
          profileEvidenceFingerprint: publicProfile.evidenceFingerprint,
          recalculationBucket: calculated.recalculationBucket,
          plan: calculated,
          now: instant,
        }, { diagnosticRegistry });
        if (saved.conflict) {
          throw new Error('ADAPTIVE_PLAN_RECALCULATION_CONFLICT');
        }
        if (Number(saved.plan?.goal_revision) !== Number(goal.revision)) {
          throw new Error('ADAPTIVE_PLAN_RECALCULATION_CONFLICT');
        }
        plan = adaptiveLearningPlanPublicDto(saved.plan);
      } catch (error) {
        if (['ADAPTIVE_PLAN_GOAL_STALE', 'ADAPTIVE_PLAN_PROFILE_STALE',
          'ADAPTIVE_PLAN_EVIDENCE_STALE', 'ADAPTIVE_PLAN_RECALCULATION_CONFLICT']
          .includes(error?.message)) {
          if (remainingPlanRetries > 0) {
            return overview(username, {
              remainingPlanRetries: remainingPlanRetries - 1,
              includePlan,
            });
          }
          throw adaptiveOverviewRetryRequired();
        }
        throw error;
      }
    }
    return {
      goal: includePlan ? adaptiveLearningGoalPublicDto(goal) : null,
      profile: publicProfile,
      plan,
      grammarRecommendation,
      retention,
      access,
      egeMock,
    };
  }

  router.get('/api/v1/adaptive-learning/overview', auth, async (req, res, next) => {
    if (!validateExpectedOwner(req, res)) return;
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json(await overview(req.user));
    } catch (error) { next(error); }
  });

  function profileRetryError(error, req, res, next) {
    if (error?.code !== 'ADAPTIVE_PROFILE_RETRY_REQUIRED'
      && error?.message !== 'ADAPTIVE_PROFILE_RETRY_REQUIRED') return next(error);
    res.setHeader('Retry-After', '1');
    return res.status(409).json({
      error: { code: 'ADAPTIVE_PROFILE_RETRY_REQUIRED', retryable: true },
    });
  }

  async function advanceSessionBlock(username, sessionId, data, idempotencyKey) {
    const requestHash = adaptiveExecutionRequestHash(data);
    const stored = await db.getAdaptiveLearningSessionExecution(username, sessionId);
    if (!stored) throw new Error('ADAPTIVE_SESSION_NOT_FOUND');
    const requestedBlock = stored.session.blocks.find((item) => item.id === data.blockId);
    if (!requestedBlock) throw new Error('ADAPTIVE_SESSION_BLOCK_NOT_FOUND');
    await requireStoredSessionAccess(username, stored.session, { block: requestedBlock });
    await requireCurrentPremiumDepth(username, requestedBlock);
    const readReplay = () => db.getAdaptiveLearningSessionMutationReplay(username, {
      operation: 'advance', sessionId, blockId: requestedBlock.id, attempt: data.attempt,
      idempotencyKey, requestHash, now: now(),
    });
    const replay = await readReplay();
    if (replay) return replay;
    const instant = now();
    let context;
    try {
      context = await db.getAdaptiveLearningSessionAdvanceContext(username, {
        sessionId, ...data, now: instant,
      });
    } catch (error) {
      // The client or the worker may have committed between the replay and context reads.
      if (data.attempt?.type === 'grammar_mission'
        && /^(?:ADAPTIVE_SESSION_REVISION_CONFLICT|ADAPTIVE_SESSION_BLOCK_NOT_CURRENT|ADAPTIVE_SESSION_BLOCK_ALREADY_COMPLETED)$/u.test(error?.message)) {
        const committed = await readReplay();
        if (committed) return committed;
      }
      throw error;
    }
    if (!context) throw new Error('ADAPTIVE_SESSION_NOT_FOUND');
    await requireCurrentPremiumDepth(username, context.block);
    const storedProfile = await db.getAdaptiveLearningProfile(username);
    const storedPlan = await db.getCurrentAdaptiveLearningPlan(username);
    const profileBefore = adaptiveLearningProfilePublicDto(storedProfile);
    const planBefore = storedPlan ? adaptiveLearningPlanPublicDto(storedPlan) : null;
    const refreshed = context.block.kind === 'learning'
      ? await overview(username, { includePlan: enabled || data.attempt?.type === 'grammar_mission' })
      : { profile: profileBefore, plan: planBefore };
    const profileAfter = refreshed.profile;
    const planAfter = refreshed.plan;
    const completedEvent = {
      block_id: context.block.id,
      block_kind: context.block.kind,
      module: context.block.module,
      skill_id: context.block.skillId,
      activity_id: context.block.activityId,
      source_type: context.source.source_type,
      source_ref: context.source.source_ref,
      evidence_quality: context.source.evidence_quality,
      evidence_context: context.source.evidence_context,
      planned_minutes: context.block.plannedMinutes,
      actual_minutes: context.source.actual_minutes,
    };
    const nextCurrentBlockId = context.nextBlock?.id || null;
    const session = {
      ...context.session,
      status: 'in_progress',
      currentBlockId: nextCurrentBlockId,
      completedLearningMinutes: context.session.completedLearningMinutes
        + (context.block.kind === 'learning' ? context.block.plannedMinutes : 0),
      updatedAt: instant.toISOString(),
    };
    const execution = {
      ...context.execution,
      revision: context.execution.revision + 1,
      status: 'in_progress',
      currentBlockId: nextCurrentBlockId,
      completedBlockIds: [...context.execution.completedBlockIds, context.block.id],
      readyToFinish: nextCurrentBlockId === null,
    };
    const completedBlock = adaptiveCompletedBlockDto(completedEvent);
    const planChange = context.block.kind === 'learning'
      ? adaptivePlanDelta(planBefore, planAfter)
      : { reasonCode: 'scheduled_break_completed', planRevisionBefore: Number(planBefore?.revision || 0), planRevisionAfter: Number(planAfter?.revision || 0), modulePercentageChanges: [] };
    const nextAction = context.nextBlock
      ? { type: context.nextBlock.kind === 'break' ? 'take_break' : 'start_block', blockId: context.nextBlock.id }
      : { type: 'finish_session', sessionId: context.session.id };
    const responseSnapshot = {
      session, execution, completedBlock,
      profileBefore, profileAfter,
      profileChange: adaptiveProfileDelta(profileBefore, profileAfter),
      planBefore, planAfter, planChange, nextAction,
    };
    const saved = await db.advanceAdaptiveLearningSession(username, {
      operation: 'advance', sessionId, ...data,
      idempotencyKey, requestHash, eventId: crypto.randomUUID(), now: instant,
      responseSnapshot,
    });
    return saved.responseSnapshot;
  }

  router.reconcileGrammarMissionPlan = async (username, intent) => {
    if (!intent || intent.summary?.version !== 'grammar-mission-summary-v1'
      || intent.summary?.grading !== 'server_recomputed') throw new Error('GRAMMAR_PLAN_INTENT_INVALID');
    return advanceSessionBlock(username, intent.sessionId, {
      blockId: intent.blockId, expectedRevision: intent.expectedRevision,
      attempt: { type: 'grammar_mission', id: intent.receiptId },
    }, `grammar-mission:${intent.receiptId}`);
  };

  router.get('/api/v1/adaptive-learning/diagnostics/history', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    const rawLimit = req.query.limit;
    if (Object.keys(req.query).some((key) => key !== 'limit')
      || (rawLimit !== undefined && (typeof rawLimit !== 'string'
        || !/^(?:[1-9]|1[0-9]|20)$/u.test(rawLimit)))) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR' } });
    }
    const limit = rawLimit === undefined ? 10 : Number(rawLimit);
    try {
      const diagnostics = await db.getAdaptiveDiagnosticHistory(req.user, limit);
      if (diagnostics.some((entry) => !getDiagnosticPolicy(entry.diagnostic.catalogVersion, diagnosticRegistry))) {
        return unsupportedDiagnosticCatalog(res);
      }
      return res.json({ diagnostics, limit });
    } catch (error) {
      if (error?.message === 'ADAPTIVE_DIAGNOSTIC_RESULT_UNAVAILABLE') {
        return res.status(409).json({ error: { code: 'DIAGNOSTIC_RESULT_UNAVAILABLE' } });
      }
      return next(error);
    }
  });

  router.get('/api/v1/adaptive-learning/diagnostics/:diagnosticId/result', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!DIAGNOSTIC_ID.test(req.params.diagnosticId) || Object.keys(req.query).length) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR' } });
    }
    try {
      const saved = await db.getAdaptiveDiagnosticResult(req.user, req.params.diagnosticId);
      if (!saved) return res.status(404).json({ error: { code: 'DIAGNOSTIC_NOT_FOUND' } });
      if (!getDiagnosticPolicy(saved.diagnostic.catalogVersion, diagnosticRegistry)) {
        return unsupportedDiagnosticCatalog(res);
      }
      return res.json(saved);
    } catch (error) {
      if (error?.message === 'ADAPTIVE_DIAGNOSTIC_RESULT_UNAVAILABLE') {
        return res.status(409).json({ error: { code: 'DIAGNOSTIC_RESULT_UNAVAILABLE' } });
      }
      return next(error);
    }
  });

  if (!enabled) {
    router.use(profileRetryError);
    return router;
  }

  router.get('/api/v1/adaptive-learning/goal', auth, async (req, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json({ goal: adaptiveLearningGoalPublicDto(await db.getAdaptiveLearningGoal(req.user)) });
    } catch (error) { next(error); }
  });

  router.put('/api/v1/adaptive-learning/goal', auth, async (req, res, next) => {
    if (!validateExpectedOwner(req, res)) return;
    const parsed = adaptiveGoalSchema.safeParse(req.body);
    const idempotencyKey = String(req.headers['idempotency-key'] || '');
    if (!parsed.success || !IDEMPOTENCY_KEY.test(idempotencyKey)
      || !isFutureExamDate(parsed.data?.examDate, now())) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Проверьте цель, дату экзамена и доступное время.' },
      });
    }
    try {
      const access = await adaptiveAccess(req.user);
      if (access.tier === 'free' && access.usage.demoSessionUsed) {
        return res.status(403).json({ error: { code: 'ADAPTIVE_BASE_REQUIRED' } });
      }
      const saved = await db.saveAdaptiveLearningGoal(req.user, {
        id: crypto.randomUUID(),
        idempotencyKey,
        requestHash: requestHash(parsed.data),
        targetExam: parsed.data.targetExam,
        targetScore: parsed.data.targetScore,
        examDate: parsed.data.examDate,
        weeklyMinutes: parsed.data.weeklyMinutes,
        now: now(),
      });
      const result = await overview(req.user);
      const savedIsCurrent = result.goal?.id === saved.goal?.id
        && Number(result.goal?.revision) === Number(saved.goal?.revision);
      const responseCreated = Boolean(saved.created && savedIsCurrent);
      return res.status(responseCreated ? 201 : 200).json({
        owner: req.user,
        created: responseCreated,
        replayed: !saved.created,
        superseded: !savedIsCurrent,
        goal: result.goal,
        profile: result.profile,
        plan: result.plan,
      });
    } catch (error) {
      if (error?.message === 'ADAPTIVE_GOAL_IDEMPOTENCY_CONFLICT') {
        return res.status(409).json({
          error: { code: 'IDEMPOTENCY_CONFLICT', message: 'Этот ключ уже использован для другой цели.' },
        });
      }
      return next(error);
    }
  });

  router.get('/api/v1/adaptive-learning/plan', auth, async (req, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const result = await overview(req.user);
      if (!result.goal || !result.plan) {
        return res.status(409).json({ error: { code: 'ADAPTIVE_GOAL_REQUIRED' } });
      }
      return res.json(result);
    } catch (error) { return next(error); }
  });

  router.get('/api/v1/adaptive-learning/orientation', auth, async (req, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const access = await adaptiveAccess(req.user);
      if (!access.capabilities.languageOrientation) {
        return res.status(403).json({ error: { code: 'ADAPTIVE_PREMIUM_REQUIRED' } });
      }
      const result = await overview(req.user);
      return res.json({ access, orientation: buildAdaptiveLanguageOrientation(result.profile) });
    } catch (error) { return next(error); }
  });

  router.get('/api/v1/adaptive-learning/reports/detailed', auth, async (req, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const access = await adaptiveAccess(req.user);
      if (!access.capabilities.detailedReports) {
        return res.status(403).json({ error: { code: 'ADAPTIVE_PREMIUM_REQUIRED' } });
      }
      const [result, entries] = await Promise.all([
        overview(req.user),
        db.getAdaptiveLearningCompletedSessionReports(req.user, { limit: 12 }),
      ]);
      return res.json({
        access,
        report: buildAdaptiveDetailedReport({
          entries,
          profile: result.profile,
          plan: result.plan,
          orientation: buildAdaptiveLanguageOrientation(result.profile),
          generatedAt: now(),
        }),
      });
    } catch (error) { return next(error); }
  });

  function sessionRequestHash(value) {
    return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
  }

  async function sessionPreview(username, durationMinutes, instant = now()) {
    const result = await overview(username);
    if (!result.goal || !result.plan) {
      throw Object.assign(new Error('ADAPTIVE_GOAL_REQUIRED'), { status: 409, code: 'ADAPTIVE_GOAL_REQUIRED' });
    }
    requireSessionAccess(result.access, { durationMinutes });
    if (result.profile.needsDiagnostic) {
      throw Object.assign(new Error('ADAPTIVE_INITIAL_DIAGNOSTIC_REQUIRED'), {
        status: 409, code: 'ADAPTIVE_INITIAL_DIAGNOSTIC_REQUIRED',
      });
    }
    const weekStart = adaptiveSessionWeekStart(instant);
    const weekUsage = await db.getAdaptiveLearningWeekUsage(username, weekStart);
    return buildAdaptiveSessionPreview({
      plan: result.plan,
      goal: result.goal,
      profile: result.profile,
      weekUsage,
      durationMinutes,
      now: instant,
      registry: activityRegistry,
      access: result.access,
      retention: result.retention,
    });
  }

  function sessionError(res, error) {
    const known = {
      ADAPTIVE_GOAL_REQUIRED: [409, 'ADAPTIVE_GOAL_REQUIRED'],
      ADAPTIVE_INITIAL_DIAGNOSTIC_REQUIRED: [409, 'ADAPTIVE_INITIAL_DIAGNOSTIC_REQUIRED'],
      ADAPTIVE_SESSION_COVERAGE_GAP: [409, 'ADAPTIVE_SESSION_COVERAGE_GAP'],
      ADAPTIVE_SESSION_NO_CONTENT: [409, 'ADAPTIVE_SESSION_NO_CONTENT'],
      ADAPTIVE_SESSION_NO_REPLACEMENT: [409, 'ADAPTIVE_SESSION_NO_REPLACEMENT'],
      ADAPTIVE_SESSION_PREVIEW_STALE: [409, 'ADAPTIVE_SESSION_PREVIEW_STALE'],
      ADAPTIVE_SESSION_PLAN_STALE: [409, 'ADAPTIVE_SESSION_PLAN_STALE'],
      ADAPTIVE_SESSION_ALREADY_CURRENT: [409, 'ADAPTIVE_SESSION_ALREADY_CURRENT'],
      ADAPTIVE_SESSION_REPLACEMENT_ALREADY_USED: [409, 'ADAPTIVE_SESSION_REPLACEMENT_ALREADY_USED'],
      ADAPTIVE_SESSION_REPLACEMENT_LOCKED: [409, 'ADAPTIVE_SESSION_REPLACEMENT_LOCKED'],
      ADAPTIVE_SESSION_REVISION_CONFLICT: [409, 'ADAPTIVE_SESSION_REVISION_CONFLICT'],
      ADAPTIVE_SESSION_IDEMPOTENCY_CONFLICT: [409, 'IDEMPOTENCY_CONFLICT'],
      ADAPTIVE_SESSION_STATE_CONFLICT: [409, 'ADAPTIVE_SESSION_STATE_CONFLICT'],
      ADAPTIVE_SESSION_BLOCK_NOT_CURRENT: [409, 'ADAPTIVE_SESSION_BLOCK_NOT_CURRENT'],
      ADAPTIVE_SESSION_BLOCK_NOT_LAUNCHABLE: [409, 'ADAPTIVE_SESSION_BLOCK_NOT_LAUNCHABLE'],
      ADAPTIVE_SESSION_BLOCK_ALREADY_STARTED: [409, 'ADAPTIVE_SESSION_BLOCK_ALREADY_STARTED'],
      ADAPTIVE_SESSION_BLOCK_ALREADY_COMPLETED: [409, 'ADAPTIVE_SESSION_BLOCK_ALREADY_COMPLETED'],
      ADAPTIVE_SESSION_ATTEMPT_REQUIRED: [409, 'ADAPTIVE_SESSION_ATTEMPT_REQUIRED'],
      ADAPTIVE_SESSION_ATTEMPT_NOT_BOUND: [409, 'ADAPTIVE_SESSION_ATTEMPT_NOT_BOUND'],
      ADAPTIVE_SESSION_ATTEMPT_MISMATCH: [409, 'ADAPTIVE_SESSION_ATTEMPT_MISMATCH'],
      ADAPTIVE_SESSION_BREAK_ATTEMPT_FORBIDDEN: [409, 'ADAPTIVE_SESSION_BREAK_ATTEMPT_FORBIDDEN'],
      ADAPTIVE_SESSION_NOT_READY_TO_FINISH: [409, 'ADAPTIVE_SESSION_NOT_READY_TO_FINISH'],
      ADAPTIVE_EXECUTION_CLAIM_INVALID: [409, 'ADAPTIVE_EXECUTION_CLAIM_INVALID'],
      ADAPTIVE_EXECUTION_CLAIM_EXPIRED: [410, 'ADAPTIVE_EXECUTION_CLAIM_EXPIRED'],
      ADAPTIVE_EXECUTION_CLAIM_CONSUMED: [409, 'ADAPTIVE_EXECUTION_CLAIM_CONSUMED'],
      ADAPTIVE_EXECUTION_ATTEMPT_MISMATCH: [409, 'ADAPTIVE_EXECUTION_ATTEMPT_MISMATCH'],
      ADAPTIVE_SESSION_BLOCK_NOT_FOUND: [404, 'ADAPTIVE_SESSION_NOT_FOUND'],
      ADAPTIVE_SESSION_NOT_FOUND: [404, 'ADAPTIVE_SESSION_NOT_FOUND'],
      ADAPTIVE_PREMIUM_REQUIRED: [403, 'ADAPTIVE_PREMIUM_REQUIRED'],
      ADAPTIVE_BASE_REQUIRED: [403, 'ADAPTIVE_BASE_REQUIRED'],
      ADAPTIVE_FREE_DEMO_USED: [403, 'ADAPTIVE_FREE_DEMO_USED'],
      ADAPTIVE_FREE_DIAGNOSTIC_USED: [403, 'ADAPTIVE_FREE_DIAGNOSTIC_USED'],
    }[error?.message || error?.code];
    if (!known) return false;
    res.status(known[0]).json({ error: { code: known[1] } });
    return true;
  }

  router.post('/api/v1/adaptive-learning/sessions/preview', auth, async (req, res, next) => {
    const parsed = adaptiveSessionPreviewSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR' } });
    try {
      const instant = now();
      const preview = await sessionPreview(req.user, parsed.data.durationMinutes, instant);
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ serverTime: instant.toISOString(), preview });
    } catch (error) {
      if (sessionError(res, error)) return undefined;
      return next(error);
    }
  });

  router.post('/api/v1/adaptive-learning/sessions', auth, async (req, res, next) => {
    const parsed = adaptiveSessionCreateSchema.safeParse(req.body);
    const idempotencyKey = String(req.headers['idempotency-key'] || '');
    if (!parsed.success || !IDEMPOTENCY_KEY.test(idempotencyKey)) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR' } });
    }
    const hash = sessionRequestHash([parsed.data.durationMinutes, parsed.data.previewFingerprint]);
    try {
      const access = await adaptiveAccess(req.user);
      const replay = await db.getAdaptiveLearningSessionCreateReplay(req.user, {
        idempotencyKey, requestHash: hash,
      });
      if (replay) {
        await requireStoredSessionAccess(req.user, replay);
        const replayOverview = await overview(req.user);
        if (replayOverview.profile.needsDiagnostic) {
          throw new Error('ADAPTIVE_INITIAL_DIAGNOSTIC_REQUIRED');
        }
        return res.json({ created: false, replayed: true, session: replay });
      }
      requireSessionAccess(access, { durationMinutes: parsed.data.durationMinutes });
      const instant = now();
      const preview = await sessionPreview(req.user, parsed.data.durationMinutes, instant);
      if (preview.previewFingerprint !== parsed.data.previewFingerprint) {
        throw new Error('ADAPTIVE_SESSION_PREVIEW_STALE');
      }
      const session = createAdaptiveLearningSessionFromPreview(preview, {
        id: crypto.randomUUID(), now: instant,
      });
      const saved = await db.createAdaptiveLearningSession(req.user, {
        idempotencyKey,
        requestHash: hash,
        planId: preview.planId,
        planRevision: preview.planRevision,
        previewFingerprint: preview.previewFingerprint,
        session,
        commercialMode: access.tier === 'free' ? 'free_demo' : undefined,
        commercialScope: access.tier === 'free' ? 'free_demo' : access.tier,
        now: instant,
      });
      return res.status(saved.created ? 201 : 200).json({
        created: saved.created,
        replayed: saved.replayed,
        session: adaptiveLearningSessionPublicDto(saved.session),
      });
    } catch (error) {
      if (sessionError(res, error)) return undefined;
      return next(error);
    }
  });

  router.get('/api/v1/adaptive-learning/sessions/current', auth, async (req, res, next) => {
    if (!validateExpectedOwner(req, res)) return;
    try {
      res.setHeader('Cache-Control', 'no-store');
      const session = await db.getCurrentAdaptiveLearningSession(req.user);
      if (!session) return res.status(404).json({ error: { code: 'ADAPTIVE_SESSION_NOT_FOUND' } });
      const execution = await db.getAdaptiveLearningSessionExecution(req.user, session.id);
      const currentBlock = execution.session.blocks.find((item) => (
        item.id === execution.execution.currentBlockId
      ));
      await requireStoredSessionAccess(req.user, execution.session, { block: currentBlock });
      return res.json(execution);
    } catch (error) {
      if (sessionError(res, error)) return undefined;
      return next(error);
    }
  });

  router.post('/api/v1/adaptive-learning/sessions/:sessionId/replace', auth, async (req, res, next) => {
    const parsed = adaptiveSessionReplacementSchema.safeParse(req.body);
    const idempotencyKey = String(req.headers['idempotency-key'] || '');
    if (!parsed.success || !IDEMPOTENCY_KEY.test(idempotencyKey)
      || !SESSION_ID.test(req.params.sessionId)) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR' } });
    }
    const hash = sessionRequestHash([parsed.data.blockId, parsed.data.reason]);
    try {
      const current = await db.getCurrentAdaptiveLearningSession(req.user);
      if (!current || current.id !== req.params.sessionId) throw new Error('ADAPTIVE_SESSION_NOT_FOUND');
      await requireStoredSessionAccess(req.user, current);
      const replay = await db.getAdaptiveLearningSessionReplacementReplay(
        req.user,
        req.params.sessionId,
        { idempotencyKey, requestHash: hash },
      );
      if (replay) return res.json({ replaced: false, replayed: true, session: replay });
      const storedPlan = await db.getAdaptiveLearningPlanRevision(req.user, current.planRevision);
      if (!storedPlan || storedPlan.id !== current.planId) throw new Error('ADAPTIVE_SESSION_PLAN_STALE');
      const instant = now();
      const currentOverview = await overview(req.user);
      const session = buildAdaptiveSessionReplacement({
        session: current,
        plan: adaptiveLearningPlanPublicDto(storedPlan),
        blockId: parsed.data.blockId,
        reason: parsed.data.reason,
        now: instant,
        registry: activityRegistry,
        access: currentOverview.access,
        profile: currentOverview.profile,
        retention: currentOverview.retention,
      });
      const saved = await db.replaceAdaptiveLearningSessionBlock(req.user, {
        sessionId: current.id,
        expectedRevision: current.revision,
        blockId: parsed.data.blockId,
        reason: parsed.data.reason,
        idempotencyKey,
        requestHash: hash,
        session,
        now: instant,
      });
      return res.json({
        replaced: saved.replaced,
        replayed: saved.replayed,
        session: adaptiveLearningSessionPublicDto(saved.session),
      });
    } catch (error) {
      if (sessionError(res, error)) return undefined;
      return next(error);
    }
  });

  router.post('/api/v1/adaptive-learning/sessions/:sessionId/start', auth, async (req, res, next) => {
    const parsed = adaptiveSessionStartSchema.safeParse(req.body);
    const idempotencyKey = String(req.headers['idempotency-key'] || '');
    if (!parsed.success || !IDEMPOTENCY_KEY.test(idempotencyKey)
      || !SESSION_ID.test(req.params.sessionId)) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR' } });
    }
    const requestHash = adaptiveExecutionRequestHash(parsed.data);
    try {
      const current = await db.getAdaptiveLearningSessionExecution(req.user, req.params.sessionId);
      if (!current) throw new Error('ADAPTIVE_SESSION_NOT_FOUND');
      const block = current.session.blocks.find((item) => item.id === parsed.data.blockId);
      if (!block || current.session.currentBlockId !== block.id) {
        throw new Error('ADAPTIVE_SESSION_BLOCK_NOT_CURRENT');
      }
      await requireStoredSessionAccess(req.user, current.session, { block });
      await requireCurrentPremiumDepth(req.user, block);
      if (block.kind !== 'learning') throw new Error('ADAPTIVE_SESSION_BLOCK_NOT_LAUNCHABLE');
      const instant = now();
      const claimId = crypto.randomUUID();
      const token = adaptiveExecutionToken(claimId, executionTokenSecret);
      const expiresAt = new Date(instant.getTime() + ADAPTIVE_EXECUTION_CLAIM_TTL_MS);
      const execution = {
        ...current.execution,
        revision: current.execution.revision + 1,
        status: 'in_progress',
        currentBlockId: block.id,
        startedAt: current.execution.startedAt || instant.toISOString(),
      };
      const responseSnapshot = {
        session: { ...current.session, status: 'in_progress', updatedAt: instant.toISOString() },
        execution,
        block,
        launch: block.launch,
        executionClaimId: claimId,
        claimExpiresAt: expiresAt.toISOString(),
        evidenceContext: adaptiveEvidenceContext(block),
      };
      const recoveryResponseSnapshot = {
        session: current.session,
        execution: current.execution,
        block,
        launch: block.launch,
        evidenceContext: adaptiveEvidenceContext(block),
      };
      const saved = await db.startAdaptiveLearningSessionBlock(req.user, {
        operation: 'start', sessionId: req.params.sessionId,
        blockId: parsed.data.blockId, expectedRevision: parsed.data.expectedRevision,
        idempotencyKey, requestHash, claimId, token,
        tokenHash: adaptiveExecutionTokenHash(token), expiresAt, now: instant,
        evidenceContext: responseSnapshot.evidenceContext,
        responseSnapshot, recoveryResponseSnapshot,
      });
      return res.status(saved.created ? 201 : 200)
        .json(adaptiveStartPublicSnapshot(saved.responseSnapshot, executionTokenSecret));
    } catch (error) {
      if (sessionError(res, error)) return undefined;
      return next(error);
    }
  });

  router.post('/api/v1/adaptive-learning/sessions/:sessionId/advance', auth, async (req, res, next) => {
    const parsed = adaptiveSessionAdvanceSchema.safeParse(req.body);
    const idempotencyKey = String(req.headers['idempotency-key'] || '');
    if (!parsed.success || !IDEMPOTENCY_KEY.test(idempotencyKey)
      || !SESSION_ID.test(req.params.sessionId)) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR' } });
    }
    try {
      return res.json(await advanceSessionBlock(req.user, req.params.sessionId,
        parsed.data, idempotencyKey));
    } catch (error) {
      if (sessionError(res, error)) return undefined;
      return next(error);
    }
  });

  router.post('/api/v1/adaptive-learning/sessions/:sessionId/bind-attempt', auth, async (req, res, next) => {
    const parsed = adaptiveSessionAttemptBindSchema.safeParse(req.body);
    if (!parsed.success || !SESSION_ID.test(req.params.sessionId)) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR' } });
    }
    try {
      const current = await db.getAdaptiveLearningSessionExecution(req.user, req.params.sessionId);
      const block = current?.session?.blocks?.find((item) => (
        item.id === current.execution?.currentBlockId
      ));
      if (!current || !block) throw new Error('ADAPTIVE_SESSION_NOT_FOUND');
      await requireStoredSessionAccess(req.user, current.session, { block });
      await requireCurrentPremiumDepth(req.user, block);
      const result = await db.bindAdaptiveLearningServerAttempt(req.user, {
        sessionId: req.params.sessionId, ...parsed.data, now: now(),
      });
      return res.status(result.created ? 201 : 200).json(result);
    } catch (error) {
      if (sessionError(res, error)) return undefined;
      return next(error);
    }
  });

  router.post('/api/v1/adaptive-learning/sessions/:sessionId/finish', auth, async (req, res, next) => {
    const parsed = adaptiveSessionFinishSchema.safeParse(req.body);
    const idempotencyKey = String(req.headers['idempotency-key'] || '');
    if (!parsed.success || !IDEMPOTENCY_KEY.test(idempotencyKey)
      || !SESSION_ID.test(req.params.sessionId)) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR' } });
    }
    const requestHash = adaptiveExecutionRequestHash(parsed.data);
    try {
      const stored = await db.getAdaptiveLearningSessionExecution(req.user, req.params.sessionId);
      if (!stored) throw new Error('ADAPTIVE_SESSION_NOT_FOUND');
      await requireStoredSessionAccess(req.user, stored.session, { allowFinish: true });
      const replay = await db.getAdaptiveLearningSessionMutationReplay(req.user, {
        operation: 'finish', sessionId: req.params.sessionId, idempotencyKey, requestHash,
      });
      if (replay) return res.json(replay);
      const instant = now();
      const context = await db.getAdaptiveLearningSessionFinishContext(req.user, {
        sessionId: req.params.sessionId, ...parsed.data,
      });
      if (!context) throw new Error('ADAPTIVE_SESSION_NOT_FOUND');
      const currentPlan = await db.getCurrentAdaptiveLearningPlan(req.user);
      const nextRecommendedAction = {
        type: 'create_personal_session',
        suggestedMinutes: Math.min(60, Math.max(15, Number(context.session.durationMinutes || 30))),
      };
      const session = {
        ...context.session, status: 'completed', currentBlockId: null, updatedAt: instant.toISOString(),
      };
      const execution = {
        ...context.execution, revision: context.execution.revision + 1,
        status: 'completed', currentBlockId: null, readyToFinish: false,
        completedAt: instant.toISOString(),
      };
      const planRevisionAfter = Number(currentPlan?.revision || context.session.planRevision || 0);
      const summary = adaptiveExecutionSummary(context.session, context.events, nextRecommendedAction, {
        planRevisionAfter,
      });
      const responseSnapshot = { session, execution, summary, nextAction: nextRecommendedAction };
      const saved = await db.finishAdaptiveLearningSession(req.user, {
        operation: 'finish', sessionId: req.params.sessionId,
        expectedRevision: parsed.data.expectedRevision,
        idempotencyKey, requestHash, eventId: crypto.randomUUID(), now: instant,
        nextRecommendedAction, planRevisionAfter, responseSnapshot,
      });
      return res.json(saved.responseSnapshot);
    } catch (error) {
      if (sessionError(res, error)) return undefined;
      return next(error);
    }
  });

  router.post('/api/v1/adaptive-learning/diagnostics/start', auth, async (req, res, next) => {
    const parsed = adaptiveDiagnosticStartSchema.safeParse(req.body);
    const idempotencyKey = String(req.headers['idempotency-key'] || '');
    if (!parsed.success || !IDEMPOTENCY_KEY.test(idempotencyKey)) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Не удалось начать диагностику.' } });
    }
    try {
      const depth = parsed.data.depth;
      const catalogVersion = diagnosticRegistry.versionForDepth?.(depth)
        || (depth === 'short' ? diagnosticRegistry.currentVersion : null);
      const requestedPolicy = getDiagnosticPolicy(catalogVersion, diagnosticRegistry);
      if (!requestedPolicy) return unsupportedDiagnosticCatalog(res);
      const startRequestPayload = Object.hasOwn(req.body || {}, 'depth') ? { depth } : {};
      const startRequestHash = crypto.createHash('sha256')
        .update(JSON.stringify(startRequestPayload)).digest('hex');
      const claimed = await db.getAdaptiveDiagnosticStartClaim(req.user, {
        idempotencyKey,
        requestHash: startRequestHash,
        now: now(),
      });
      if (claimed) {
        const claimedPolicy = getDiagnosticPolicy(claimed.catalog_version, diagnosticRegistry);
        if (!claimedPolicy) return unsupportedDiagnosticCatalog(res);
        await requireDiagnosticContinuationAccess(req.user, claimedPolicy);
        return res.json({
          required: true,
          ...adaptiveDiagnosticPublicDto(
            claimed,
            getDiagnosticItem(claimed.catalog_version, claimed.current_item_id, diagnosticRegistry),
            claimedPolicy,
          ),
        });
      }
      if (!diagnosticStartRateGate.take(req.user, now())) {
        return res.status(429).json({ error: { code: 'DIAGNOSTIC_START_RATE_LIMIT' } });
      }
      const access = await requireDiagnosticAccess(req.user, requestedPolicy);
      const currentOverview = await overview(req.user);
      const shortDiagnosticDue = currentOverview.profile.needsDiagnostic
        || currentOverview.retention?.rediagnostic?.due;
      if (depth === 'short' && !shortDiagnosticDue) {
        return res.json({ required: false, diagnostic: null, item: null, profile: currentOverview.profile });
      }
      const currentVersion = catalogVersion;
      const currentPolicy = getDiagnosticPolicy(currentVersion, diagnosticRegistry);
      const firstItem = selectDiagnosticItem(
        currentVersion,
        currentOverview.profile,
        [],
        [],
        diagnosticRegistry,
      );
      const instant = now();
      const saved = await db.startAdaptiveDiagnostic(req.user, {
        id: crypto.randomUUID(),
        idempotencyKey,
        requestHash: startRequestHash,
        catalogVersion: currentVersion,
        currentItemId: firstItem.id,
        now: instant,
        expiresAt: new Date(instant.getTime() + currentPolicy.maximumSeconds * 1_000),
        commercialMode: access.tier === 'free' ? 'free_short' : undefined,
      });
      const savedPolicy = getDiagnosticPolicy(saved.diagnostic.catalog_version, diagnosticRegistry);
      if (!savedPolicy) return unsupportedDiagnosticCatalog(res);
      const item = getDiagnosticItem(
        saved.diagnostic.catalog_version,
        saved.diagnostic.current_item_id,
        diagnosticRegistry,
      );
      return res.status(saved.created ? 201 : 200).json({
        required: true,
        ...adaptiveDiagnosticPublicDto(saved.diagnostic, item, savedPolicy),
      });
    } catch (error) {
      if (error?.message === 'ADAPTIVE_DIAGNOSTIC_IDEMPOTENCY_CONFLICT') {
        return res.status(409).json({ error: { code: 'IDEMPOTENCY_CONFLICT' } });
      }
      if (error?.message === 'ADAPTIVE_DIAGNOSTIC_START_LIMIT') {
        return res.status(429).json({ error: { code: 'DIAGNOSTIC_START_LIMIT' } });
      }
      if (error?.message === 'ADAPTIVE_DIAGNOSTIC_ALREADY_CURRENT') {
        return res.status(409).json({ error: { code: 'ADAPTIVE_DIAGNOSTIC_ALREADY_CURRENT' } });
      }
      if (['ADAPTIVE_PREMIUM_REQUIRED', 'ADAPTIVE_FREE_DIAGNOSTIC_USED'].includes(error?.message)) {
        return res.status(403).json({ error: { code: error.message } });
      }
      return next(error);
    }
  });

  router.get('/api/v1/adaptive-learning/diagnostics/current', auth, async (req, res, next) => {
    if (!validateExpectedOwner(req, res)) return;
    try {
      res.setHeader('Cache-Control', 'no-store');
      const diagnostic = await db.getCurrentAdaptiveDiagnostic(req.user);
      const expired = ['in_progress', 'ready'].includes(diagnostic?.status)
        && new Date(diagnostic.expires_at).getTime() <= now().getTime();
      const visible = expired ? {
        ...diagnostic,
        status: 'expired',
        current_item_id: null,
        stop_reason: 'maximum_time',
      } : diagnostic;
      const visiblePolicy = visible
        ? getDiagnosticPolicy(visible.catalog_version, diagnosticRegistry)
        : null;
      if (visible && !visiblePolicy) return unsupportedDiagnosticCatalog(res);
      if (visible) await requireDiagnosticContinuationAccess(req.user, visiblePolicy);
      return res.json(adaptiveDiagnosticPublicDto(
        visible,
        getDiagnosticItem(visible?.catalog_version, visible?.current_item_id, diagnosticRegistry),
        visiblePolicy,
      ));
    } catch (error) {
      if (error?.message === 'ADAPTIVE_PREMIUM_REQUIRED') {
        return res.status(403).json({ error: { code: 'ADAPTIVE_PREMIUM_REQUIRED' } });
      }
      return next(error);
    }
  });

  router.post('/api/v1/adaptive-learning/diagnostics/:diagnosticId/answers', auth, async (req, res, next) => {
    const parsed = adaptiveDiagnosticAnswerSchema.safeParse(req.body);
    const idempotencyKey = String(req.headers['idempotency-key'] || '');
    if (!parsed.success || !IDEMPOTENCY_KEY.test(idempotencyKey)
      || !DIAGNOSTIC_ID.test(req.params.diagnosticId)) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Выберите один ответ.' } });
    }
    try {
      const target = await db.getAdaptiveDiagnostic(req.user, req.params.diagnosticId);
      if (!target) return res.status(404).json({ error: { code: 'DIAGNOSTIC_NOT_FOUND' } });
      const targetPolicy = getDiagnosticPolicy(target.catalog_version, diagnosticRegistry);
      if (!targetPolicy) return unsupportedDiagnosticCatalog(res);
      await requireDiagnosticContinuationAccess(req.user, targetPolicy);
      const item = getDiagnosticItem(target.catalog_version, parsed.data.itemId, diagnosticRegistry);
      if (!item || !item.choices.some((choice) => choice.id === parsed.data.choiceId)) {
        return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Выберите один ответ.' } });
      }
      const answeredIds = [...(target.responses || []).map((response) => response.item_id), item.id];
      const sessionResponses = [
        ...(target.responses || []),
        { item_id: item.id, choice_id: parsed.data.choiceId },
      ];
      const currentOverview = await overview(req.user);
      const nextItem = selectDiagnosticItem(
        target.catalog_version,
        currentOverview.profile,
        answeredIds,
        sessionResponses,
        diagnosticRegistry,
      );
      const instant = now();
      const answeredItems = answeredIds.length;
      const stopReason = diagnosticStopReason({
        answeredItems,
        startedAt: target.started_at || instant,
        now: instant,
        hasNextItem: Boolean(nextItem),
        policy: targetPolicy,
      });
      const saved = await db.answerAdaptiveDiagnostic(req.user, {
        id: crypto.randomUUID(),
        diagnosticId: req.params.diagnosticId,
        itemId: item.id,
        skillId: item.skillId,
        module: item.module,
        evidenceQuality: item.evidenceQuality,
        choiceId: parsed.data.choiceId,
        correct: parsed.data.choiceId === item.correctChoiceId,
        responseMs: Math.max(0, Math.min(300_000, instant.getTime() - new Date(target.updated_at || instant).getTime())),
        idempotencyKey,
        requestHash: crypto.createHash('sha256').update(JSON.stringify([
          item.id, parsed.data.choiceId,
        ])).digest('hex'),
        nextItemId: stopReason ? null : nextItem?.id || null,
        status: stopReason ? 'ready' : 'in_progress',
        stopReason,
        now: instant,
      });
      return res.status(saved.created ? 201 : 200).json({
        accepted: true,
        ...adaptiveDiagnosticPublicDto(
          saved.diagnostic,
          getDiagnosticItem(
            saved.diagnostic.catalog_version,
            saved.diagnostic.current_item_id,
            diagnosticRegistry,
          ),
          targetPolicy,
        ),
      });
    } catch (error) {
      const known = {
        ADAPTIVE_DIAGNOSTIC_NOT_FOUND: [404, 'DIAGNOSTIC_NOT_FOUND'],
        ADAPTIVE_DIAGNOSTIC_ITEM_ALREADY_ANSWERED: [409, 'DIAGNOSTIC_ITEM_ALREADY_ANSWERED'],
        ADAPTIVE_DIAGNOSTIC_ITEM_NOT_CURRENT: [409, 'DIAGNOSTIC_ITEM_NOT_CURRENT'],
        ADAPTIVE_DIAGNOSTIC_TIME_EXPIRED: [409, 'DIAGNOSTIC_TIME_EXPIRED'],
        ADAPTIVE_DIAGNOSTIC_IDEMPOTENCY_CONFLICT: [409, 'IDEMPOTENCY_CONFLICT'],
        ADAPTIVE_PREMIUM_REQUIRED: [403, 'ADAPTIVE_PREMIUM_REQUIRED'],
      }[error?.message];
      if (known) return res.status(known[0]).json({ error: { code: known[1] } });
      return next(error);
    }
  });

  router.post('/api/v1/adaptive-learning/diagnostics/:diagnosticId/complete', auth, async (req, res, next) => {
    const parsed = adaptiveDiagnosticCompleteSchema.safeParse(req.body);
    const idempotencyKey = String(req.headers['idempotency-key'] || '');
    if (!parsed.success || !IDEMPOTENCY_KEY.test(idempotencyKey)
      || !DIAGNOSTIC_ID.test(req.params.diagnosticId)) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR' } });
    }
    try {
      const completionRequestHash = crypto.createHash('sha256').update('{}').digest('hex');
      const completionReplay = await db.getAdaptiveDiagnosticCompletionReplay(req.user, {
        diagnosticId: req.params.diagnosticId,
        idempotencyKey,
        requestHash: completionRequestHash,
      });
      if (completionReplay) {
        if (!getDiagnosticPolicy(completionReplay.diagnostic.catalogVersion, diagnosticRegistry)) {
          return unsupportedDiagnosticCatalog(res);
        }
        await requireDiagnosticContinuationAccess(
          req.user,
          getDiagnosticPolicy(completionReplay.diagnostic.catalogVersion, diagnosticRegistry),
        );
        return res.json(completionReplay);
      }
      const target = await db.getAdaptiveDiagnostic(req.user, req.params.diagnosticId);
      if (!target) return res.status(404).json({ error: { code: 'DIAGNOSTIC_NOT_FOUND' } });
      const targetPolicy = getDiagnosticPolicy(target.catalog_version, diagnosticRegistry);
      if (!targetPolicy) return unsupportedDiagnosticCatalog(res);
      await requireDiagnosticContinuationAccess(req.user, targetPolicy);
      const instant = now();
      const sources = await db.getAdaptiveLearningEvidenceSources(req.user);
      const completionProfile = buildAdaptiveLearningProfile({
        ...sources,
        diagnosticResponses: [
          ...(sources.diagnosticResponses || []),
          ...(target.responses || []).map((response) => ({
            ...response,
            catalog_version: target.catalog_version,
          })),
        ],
        diagnosticCompletions: [
          ...(sources.diagnosticCompletions || []),
          { catalog_version: target.catalog_version, completed_at: instant },
        ],
      }, { diagnosticRegistry });
      const profileSnapshot = adaptiveLearningProfileSnapshotDto(completionProfile);
      const diagnosticView = adaptiveDiagnosticPublicDto({
        ...target,
        status: 'completed',
        current_item_id: null,
        completed_at: instant,
        updated_at: instant,
      }, null, targetPolicy);
      const responseSnapshot = {
        completed: true,
        ...diagnosticView,
        result: {
          preliminary: profileSnapshot.preliminary,
          confidence: profileSnapshot.confidence,
          answeredItems: Number(target.answered_items),
          correctItems: Number(target.correct_items),
          explanationCodes: profileSnapshot.explanationCodes,
        },
        profile: profileSnapshot,
      };
      const saved = await db.completeAdaptiveDiagnostic(req.user, {
        diagnosticId: req.params.diagnosticId,
        idempotencyKey,
        requestHash: completionRequestHash,
        responseSnapshot,
        now: instant,
      });
      if (saved.created) {
        try {
          await db.saveAdaptiveLearningProfile(req.user, completionProfile, {
            now: instant, verifyCurrentEvidence: true, diagnosticRegistry,
          });
        } catch (error) {
          if (error?.message !== 'ADAPTIVE_PROFILE_EVIDENCE_STALE') throw error;
          await overview(req.user, { remainingPlanRetries: 2, includePlan: false });
        }
      }
      return res.status(saved.created ? 201 : 200).json(saved.responseSnapshot);
    } catch (error) {
      const known = {
        ADAPTIVE_DIAGNOSTIC_NOT_FOUND: [404, 'DIAGNOSTIC_NOT_FOUND'],
        ADAPTIVE_DIAGNOSTIC_NOT_READY: [409, 'DIAGNOSTIC_NOT_READY'],
        ADAPTIVE_DIAGNOSTIC_TIME_EXPIRED: [409, 'DIAGNOSTIC_TIME_EXPIRED'],
        ADAPTIVE_DIAGNOSTIC_IDEMPOTENCY_CONFLICT: [409, 'IDEMPOTENCY_CONFLICT'],
        ADAPTIVE_PREMIUM_REQUIRED: [403, 'ADAPTIVE_PREMIUM_REQUIRED'],
      }[error?.message];
      if (known) return res.status(known[0]).json({ error: { code: known[1] } });
      return next(error);
    }
  });

  router.use(profileRetryError);
  return router;
}
