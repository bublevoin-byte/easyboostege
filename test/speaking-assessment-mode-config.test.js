import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

function readMode(mode) {
  return spawnSync(process.execPath, ['--input-type=module', '-e',
    "const { config } = await import('./config.js'); console.log(JSON.stringify(config.speakingAssessment));"], {
    cwd: new URL('..', import.meta.url), encoding: 'utf8',
    env: { ...process.env, NODE_ENV: 'test', EASYBOOST_DISABLE_DOTENV: '1', SPEAKING_ASSESSMENT_MODE: mode, SPEAKING_TEXT_ESTIMATES_ENABLED: '' },
  });
}

test('speaking mode preserves explicit Azure compatibility and accepts xAI without Azure credentials', () => {
  for (const [input, expected] of [['', 'azure_pronunciation'], ['azure_pronunciation', 'azure_pronunciation'], ['xai_transcript', 'xai_transcript']]) {
    const result = readMode(input);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout.trim()), { mode: expected, textEstimatesEnabled: false });
  }
});

test('a mistyped speaking mode fails startup instead of silently choosing a provider', () => {
  const result = readMode('xai');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /SPEAKING_ASSESSMENT_MODE must be azure_pronunciation or xai_transcript/u);
});
