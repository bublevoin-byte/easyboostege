import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';

import { createSpeakingRoutes } from '../routes/speaking.js';
import { SPEAKING_TASK2_CATALOG } from '../public/content/speaking/task2-v1.js';
import { testPcmWavAudio } from './support/wav-audio.js';

test('enabled preliminary mode negotiates its client before paid audio recognition or session lookup', async () => {
  const sessionId = '97000000-0000-4000-8000-000000000001';
  const task = SPEAKING_TASK2_CATALOG.tasks[0];
  let sessionLookups = 0;
  let providerCalls = 0;
  const pass = (_req, _res, next) => next();
  const app = express();
  app.use(createSpeakingRoutes({
    assessmentMode: 'xai_transcript', textEstimatesEnabled: true,
    authentication: { auth(req, _res, next) { req.user = 'synthetic-recognition-owner'; next(); } },
    access: { requireActiveSubscription: pass, sttLimiter: pass, requirePrivacyConsent: () => pass },
    db: { async getSpeakingTask2Session() {
      sessionLookups += 1;
      return { id: sessionId, task_id: task.id, task_revision: task.revision,
        catalog_id: SPEAKING_TASK2_CATALOG.id, catalog_revision: SPEAKING_TASK2_CATALOG.revision };
    } },
    pronunciationAssessment: { async assess() {
      providerCalls += 1;
      return { assessment: { status: 'success', evidenceType: 'transcript_only',
        transcript: 'How much does the course cost?' }, billing: { assessmentId: 'synthetic' } };
    } },
  }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  try {
    const recognize = (client) => fetch(`http://127.0.0.1:${server.address().port}/api/v1/speaking/task-2/sessions/${sessionId}/pronunciation-assessment`, {
      method: 'POST', headers: { 'Content-Type': 'audio/wav', connection: 'close',
        'idempotency-key': '97000000-0000-4000-8000-000000000002',
        'x-speech-locale': 'en-GB', 'x-audio-duration-seconds': '3', 'x-speaking-item': '1',
        ...(client == null ? {} : { 'X-EasyBoost-Speaking-Feedback': client }),
      }, body: testPcmWavAudio(),
    });
    for (const client of [null, 'transcript-v1', 'text-estimate-v0']) {
      const rejected = await recognize(client);
      assert.equal(rejected.status, 428, `client=${client}`);
      assert.equal((await rejected.json()).error.code, 'SPEAKING_CLIENT_UPDATE_REQUIRED');
      assert.equal(providerCalls, 0);
      assert.equal(sessionLookups, 0);
    }
    const accepted = await recognize('text-estimate-v1');
    assert.equal(accepted.status, 200, JSON.stringify(await accepted.json()));
    assert.equal(providerCalls, 1, 'the compatible client reaches the stubbed recognition service exactly once');
    assert.equal(sessionLookups, 1);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
