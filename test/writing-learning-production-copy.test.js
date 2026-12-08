import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyDockerBuildContext } from '../scripts/verify-docker-context.js';

test('the production image includes the private domain imported by Writing learning', () => {
  const { reachable } = verifyDockerBuildContext();
  for (const file of ['writing-learning/domain.js', 'writing-learning/catalog.js']) {
    assert.ok(reachable.includes(file), `Runtime import is absent from production COPY: ${file}`);
  }
});
