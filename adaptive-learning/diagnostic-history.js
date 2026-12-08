import { z } from 'zod';
import { adaptiveDiagnosticCompletionSnapshotDto } from './diagnostic-dto.js';

const text = z.string().max(200);
const count = z.number().int().nonnegative();
const percentage = z.number().min(0).max(100);
const instant = z.string().datetime();
const codes = z.array(text).max(100);
const skill = z.object({
  id: text, label: text, module: text, mastery: percentage, uncertainty: percentage,
  status: text, evidenceCount: count, effectiveEvidenceCount: z.number().nonnegative(),
  independentEvidenceCount: count, evidenceQuality: text, lastObservedAt: instant.nullable(),
  dueState: text, criticalRetentionExpiresAt: instant.nullable(), explanationCode: text,
});
const profile = z.object({
  taxonomyVersion: text, weightingVersion: text, profileCalculationRevision: count,
  evidenceWatermarkVersion: text, evidenceObservedAt: instant.nullable(), evidenceSourceCount: count,
  evidenceFingerprint: z.string().max(100).nullable(), preliminary: z.boolean(), status: text,
  confidence: percentage, evidenceCount: count, independentEvidenceCount: count,
  assistedEvidenceCount: count, clientReportedEvidenceCount: count, independentModuleCount: count,
  establishedSkillCount: count, needsDiagnostic: z.boolean(), explanationCodes: codes,
  skills: z.array(skill).max(100),
  modules: z.array(z.object({
    id: text, mastery: percentage, uncertainty: percentage, status: text,
    evidenceCount: count, independentEvidenceCount: count,
  })).max(20),
});
const completion = z.object({
  completed: z.literal(true), item: z.null(),
  diagnostic: z.object({
    id: z.string().uuid(), catalogVersion: text, depth: z.literal('deep').optional(),
    status: z.literal('completed'), estimatedMinutes: count, deadlineMinutes: count,
    answeredItems: count, maxItems: count, progressPercent: percentage, canComplete: z.literal(true),
    stopReason: text.nullable(), startedAt: instant, expiresAt: instant, completedAt: instant,
  }),
  result: z.object({
    preliminary: z.boolean(), confidence: percentage, answeredItems: count,
    correctItems: count, explanationCodes: codes,
  }),
  profile,
});

export function diagnosticHistoryLimit(value = 10) {
  if (!Number.isInteger(value) || value < 1 || value > 20) {
    throw new Error('ADAPTIVE_DIAGNOSTIC_HISTORY_LIMIT_INVALID');
  }
  return value;
}

// A completed attempt is an immutable receipt. Never rebuild it from today's profile.
// Validate the allowlisted public projection, including nested values, before exposing it.
export function diagnosticHistorySnapshot(session) {
  let projected;
  try {
    projected = adaptiveDiagnosticCompletionSnapshotDto(session?.completion_response_snapshot);
  } catch {
    throw new Error('ADAPTIVE_DIAGNOSTIC_RESULT_UNAVAILABLE');
  }
  const parsed = completion.safeParse(projected);
  if (!parsed.success || session.status !== 'completed'
    || parsed.data.diagnostic.id !== session.id
    || parsed.data.diagnostic.catalogVersion !== session.catalog_version
    || parsed.data.diagnostic.answeredItems !== parsed.data.result.answeredItems
    || parsed.data.result.correctItems > parsed.data.result.answeredItems) {
    throw new Error('ADAPTIVE_DIAGNOSTIC_RESULT_UNAVAILABLE');
  }
  return parsed.data;
}

export function diagnosticHistorySummary(session) {
  const { diagnostic, result } = diagnosticHistorySnapshot(session);
  return { diagnostic, result };
}
