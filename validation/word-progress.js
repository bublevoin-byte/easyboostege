import { z } from 'zod';
import {
  migrateVocabularyProgress,
  VOCABULARY_EVIDENCE_LEVELS,
  VOCABULARY_MODES,
  VOCABULARY_OUTCOMES,
} from '../public/vocabulary-domain.js';

const legacyWordProgress = z.object({
  word: z.string().trim().min(1).max(120),
  stage: z.number().int().min(0).max(5),
  errorCount: z.number().int().min(0).max(1_000_000),
  reviewCount: z.number().int().min(0).max(1_000_000),
  dueAt: z.number().int().min(0).max(8_640_000_000_000).nullable(),
}).strict();

const masteryDimension = z.object({
  score: z.number().int().min(0).max(100),
  attempts: z.number().int().min(0).max(1_000_000),
  independentSuccesses: z.number().int().min(0).max(1_000_000),
  evidence: z.enum(VOCABULARY_EVIDENCE_LEVELS),
  lastPracticedAt: z.number().int().min(0).max(8_640_000_000_000).nullable(),
  checks: z.array(z.object({
    at: z.number().int().min(0).max(8_640_000_000_000),
    sessionId: z.string().min(1).max(120),
    contextId: z.string().min(1).max(120).optional(),
  }).strict()).max(12).optional(),
  recent: z.array(z.object({
    at: z.number().int().min(0).max(8_640_000_000_000),
    mode: z.enum(VOCABULARY_MODES),
    outcome: z.enum(VOCABULARY_OUTCOMES),
    independent: z.boolean(),
    alternative: z.literal(true).optional(),
  }).strict()).max(2).optional(),
  lastFailureAt: z.number().int().min(0).max(8_640_000_000_000).optional(),
}).strict().superRefine((value, context) => {
  if (value.independentSuccesses > value.attempts) {
    context.addIssue({ code: 'custom', message: 'independent successes exceed attempts', path: ['independentSuccesses'] });
  }
  if (value.independentSuccesses > 0 && value.evidence !== 'objective') {
    context.addIssue({ code: 'custom', message: 'independent successes require objective evidence', path: ['evidence'] });
  }
});

const masteryWordProgress = legacyWordProgress.extend({
  masteryVersion: z.literal(1),
  dimensions: z.object({
    meaning: masteryDimension,
    spelling: masteryDimension,
    context: masteryDimension,
    listening: masteryDimension,
  }).strict(),
  lastMode: z.enum(VOCABULARY_MODES).nullable(),
  lastOutcome: z.enum(VOCABULARY_OUTCOMES).nullable(),
}).strict();

const wordProgress = z.union([
  masteryWordProgress.transform(migrateVocabularyProgress),
  legacyWordProgress.transform((value) => ({ ...migrateVocabularyProgress(value), legacyInput: true })),
]);

const rewardCheck = z.object({
  word: z.string().trim().min(1).max(120).transform((value)=>value.toLocaleLowerCase('en').replace(/\s+/gu,' ')),
  dimension: z.enum(['spelling','context']),
  sessionId: z.string().min(1).max(120),
  at: z.number().int().min(0).max(8_640_000_000_000),
  contextId: z.string().min(1).max(120).optional(),
}).strict().superRefine((row,context)=>{
  if(row.dimension==='context'&&!row.contextId)context.addIssue({code:'custom',message:'context check requires contextId',path:['contextId']});
});

export const wordProgressBatchSchema = z.object({
  words: z.array(wordProgress).max(500),
  rewardChecks: z.array(rewardCheck).max(500).optional(),
}).strict().superRefine((value, context) => {
  if(!value.words.length&&!value.rewardChecks?.length)
    context.addIssue({code:'custom',message:'empty word progress batch',path:['words']});
  const seen = new Set();
  value.words.forEach((item, index) => {
    const key = item.word.toLocaleLowerCase('en');
    if (seen.has(key)) context.addIssue({ code: 'custom', message: 'duplicate word', path: ['words', index, 'word'] });
    seen.add(key);
  });
});
