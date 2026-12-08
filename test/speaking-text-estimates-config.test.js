import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

test('preliminary speaking estimates require explicit configuration and default off', () => {
  for (const [value, expected] of [[undefined, false], ['false', false], ['true', true]]) {
    const env = {
      ...process.env, NODE_ENV: 'test', EASYBOOST_DISABLE_DOTENV: '1',
      SPEAKING_ASSESSMENT_MODE: 'xai_transcript',
    };
    if (value === undefined) delete env.SPEAKING_TEXT_ESTIMATES_ENABLED;
    else env.SPEAKING_TEXT_ESTIMATES_ENABLED = value;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e',
      "const { config } = await import('./config.js'); console.log(JSON.stringify({ enabled: config.speakingAssessment.textEstimatesEnabled }));",
    ], { cwd: new URL('..', import.meta.url), encoding: 'utf8', env });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout.trim()).enabled, expected, `flag=${value ?? 'absent'}`);
  }
});
