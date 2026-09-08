// Public fixture-only contract checks. Never load the owner's environment or call a provider.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { verifyStagingComposeModel } from '../scripts/verify-staging-compose.js';

const image = `sha256:${'3'.repeat(64)}`;
const expectedContext = '/opt/easyboost-staging/.guarded-staging-build-context-required';

function model() {
  const appEnvironment = {
    ADAPTIVE_LEARNING_ENABLED: 'false', ADMIN_TELEGRAM_ID: '',
    AI_DAILY_REQUEST_BUDGET: '1000', AI_REQUESTS_PER_HOUR: '100',
    APP_PORT: '3001', APP_URL: 'https://staging.useboost.ru',
    AZURE_SPEECH_KEY: '', AZURE_SPEECH_REGION: '',
    DATABASE_PROVIDER: 'postgres',
    DATABASE_URL: 'postgresql://easyboost_staging:staging-password@postgres:5432/easyboost_staging',
    GROQ_API_KEY: '', GROQ_ENABLED: 'false', GROQ_MODEL: '', JWT_SECRET: 'j'.repeat(32),
    MONITORING_TOKEN: '', NODE_ENV: 'production', PORT: '3000', POSTGRES_PASSWORD: 'staging-password',
    SPEAKING_PRONUNCIATION_ENABLED: 'false', SPEAKING_PRONUNCIATION_MAX_AUDIO_BYTES: '10485760',
    SPEAKING_PRONUNCIATION_MAX_AUDIO_SECONDS: '180', SPEAKING_PRONUNCIATION_TIMEOUT_MS: '30000',
    STT_REQUESTS_PER_HOUR: '100', TELEGRAM_BOT_TOKEN: '', TTS_REQUESTS_PER_HOUR: '100',
    WRITING_REQUESTS_PER_HOUR: '100', XAI_API_KEY: '', XAI_ENABLED: 'false', XAI_MODEL: '',
    XAI_VOICE_MODEL: 'grok-voice-think-fast-1.0', XAI_VOICE_NAME: 'ara',
  };
  return {
    name: 'easyboost-staging',
    services: {
      app: {
        build: { context: expectedContext, dockerfile: '/opt/easyboost-staging/Dockerfile' },
        depends_on: { postgres: { condition: 'service_healthy', required: true, restart: false } },
        env_file: [{ path: '/opt/easyboost-staging/.env.staging', required: true }],
        environment: appEnvironment, image: 'easyboost-staging-app:local',
        networks: { backend: null },
        ports: [{ host_ip: '127.0.0.1', mode: 'ingress', protocol: 'tcp', published: '3001', target: 3000 }],
        pull_policy: 'never', restart: 'unless-stopped',
      },
      postgres: {
        environment: { POSTGRES_DB: 'easyboost_staging', POSTGRES_USER: 'easyboost_staging',
          POSTGRES_PASSWORD: 'staging-password' },
        healthcheck: { interval: '10s', timeout: '5s', retries: 10,
          test: ['CMD-SHELL', 'pg_isready -U easyboost_staging -d easyboost_staging'] },
        image, networks: { backend: null }, pull_policy: 'never', restart: 'unless-stopped',
        volumes: [{ source: 'postgres-data', target: '/var/lib/postgresql/data', type: 'volume' }],
      },
    },
    networks: { backend: { name: 'easyboost-staging_backend' } },
    volumes: { 'postgres-data': { name: 'easyboost-staging_postgres-data' } },
  };
}

test('valid required production voice names must pass exact staging environment', () => {
  assert.deepEqual(verifyStagingComposeModel(model(), expectedContext, image), { services: 2 });
});

test('missing required production voice names must not pass staging environment', () => {
  const candidate = model();
  delete candidate.services.app.environment.XAI_VOICE_MODEL;
  delete candidate.services.app.environment.XAI_VOICE_NAME;
  assert.throws(() => verifyStagingComposeModel(candidate, expectedContext, image),
    /app environment/u);
});

test('staging voice contract accepts immutable revisions and config-trimmed names without mutation', () => {
  for (const voiceModel of ['grok-voice-think-fast-1.0', 'grok-voice-agent-2026-08-01',
    ' \tgrok-voice-think-fast-1.0\t ']) {
    const candidate = model();
    candidate.services.app.environment.XAI_VOICE_MODEL = voiceModel;
    candidate.services.app.environment.XAI_VOICE_NAME = ' \tara\t ';
    const before = structuredClone(candidate);
    assert.equal(Object.keys(candidate.services.app.environment).length, 31);
    assert.deepEqual(verifyStagingComposeModel(candidate, expectedContext, image), { services: 2 });
    assert.deepEqual(candidate, before);
  }
});

test('staging voice contract requires each of the two names independently', () => {
  for (const name of ['XAI_VOICE_MODEL', 'XAI_VOICE_NAME']) {
    const candidate = model();
    delete candidate.services.app.environment[name];
    assert.throws(() => verifyStagingComposeModel(candidate, expectedContext, image),
      /app environment/u);
  }
});

test('staging voice contract refuses blank, mutable, unversioned or foreign model values', () => {
  for (const value of ['', ' \t ', 'latest', 'grok-voice-latest', 'grok-voice-agent',
    'vendor-voice-1.0', 'GROK-VOICE-AGENT-1.0', 'grok-voice-alias-1.0',
    'grok-voice-current-1.0', 'grok-voice-latest-1.0', 'grok-voice-preview-1.0',
    'grok-voice-stable-1.0', 'grok-voice-agent-latest-2026-08-01']) {
    const candidate = model();
    candidate.services.app.environment.XAI_VOICE_MODEL = value;
    assert.throws(() => verifyStagingComposeModel(candidate, expectedContext, image),
      /XAI_VOICE_MODEL/u);
  }
});

test('staging voice contract refuses blank, uppercase, invalid or oversized voice IDs', () => {
  for (const value of ['', ' \t ', 'ARA', 'bad voice', 'ara/voice', '1ara', `a${'b'.repeat(64)}`]) {
    const candidate = model();
    candidate.services.app.environment.XAI_VOICE_NAME = value;
    assert.throws(() => verifyStagingComposeModel(candidate, expectedContext, image),
      /XAI_VOICE_NAME/u);
  }
  const candidate = model();
  candidate.services.app.environment.XAI_VOICE_NAME = `a${'b'.repeat(63)}`;
  assert.deepEqual(verifyStagingComposeModel(candidate, expectedContext, image), { services: 2 });
});

test('staging voice values preserve existing type, size and control-character guards', () => {
  for (const name of ['XAI_VOICE_MODEL', 'XAI_VOICE_NAME']) {
    for (const value of [null, false, 12, {}, [], `a${'b'.repeat(4096)}`, 'ara\0', 'ara\r', 'ara\n']) {
      const candidate = model();
      candidate.services.app.environment[name] = value;
      assert.throws(() => verifyStagingComposeModel(candidate, expectedContext, image),
        /app environment .* has an unsafe value/u);
    }
  }
});

test('staging voice alignment still rejects every unknown environment name', () => {
  for (const name of ['NODE_OPTIONS', 'VOICE_TUTOR_ENABLED', 'XAI_VOICE_REALTIME_URL',
    'XAI_VOICE_CUSTOM_PARAMETER', 'UNRELATED_ENVIRONMENT']) {
    const candidate = model();
    candidate.services.app.environment[name] = 'fixture-value';
    assert.throws(() => verifyStagingComposeModel(candidate, expectedContext, image),
      /app environment has an unapproved member/u);
  }
});

test('staging voice errors disclose names only, never rejected values', () => {
  for (const name of ['XAI_VOICE_MODEL', 'XAI_VOICE_NAME']) {
    const candidate = model();
    const value = 'DO-NOT-EMIT-ISSUE51-PUBLIC-FIXTURE';
    candidate.services.app.environment[name] = value;
    assert.throws(() => verifyStagingComposeModel(candidate, expectedContext, image), (error) => {
      assert.ok(error.message.includes(name));
      assert.equal(error.message.includes(value), false);
      return true;
    });
  }
});

test('staging voice grammar agrees with actual production config while all features remain disabled', () => {
  const configUrl = new URL('../config.js', import.meta.url).href;
  const code = [
    'try {',
    `  const { config } = await import(${JSON.stringify(configUrl)});`,
    '  console.log(JSON.stringify({voiceEnabled:config.voiceTutor.enabled,',
    '    adaptiveEnabled:config.adaptiveLearning.enabled,',
    '    pronunciationEnabled:config.speakingPronunciation.enabled}));',
    '} catch (error) { console.error(error.message); process.exitCode = 1; }',
  ].join('\n');
  for (const [voiceModel, voiceName, accepted] of [
    ['grok-voice-think-fast-1.0', 'ara', true],
    ['grok-voice-agent-2026-08-01', 'custom_voice-1', true],
    [' \tgrok-voice-think-fast-1.0\t ', ' \tara\t ', true],
    ['', 'ara', false],
    ['grok-voice-stable-1.0', 'ara', false],
    ['grok-voice-think-fast-1.0', '', false],
    ['grok-voice-think-fast-1.0', 'ARA', false],
  ]) {
    const candidate = model();
    candidate.services.app.environment.XAI_VOICE_MODEL = voiceModel;
    candidate.services.app.environment.XAI_VOICE_NAME = voiceName;
    if (accepted) {
      assert.deepEqual(verifyStagingComposeModel(candidate, expectedContext, image), { services: 2 });
    } else {
      assert.throws(() => verifyStagingComposeModel(candidate, expectedContext, image),
        /XAI_VOICE_(?:MODEL|NAME)/u);
    }
    // Deliberately do not inherit the owner shell environment or load a real .env.
    const childEnvironment = {
      ...candidate.services.app.environment,
      EASYBOOST_DISABLE_DOTENV: 'true',
    };
    if (process.env.SystemRoot) childEnvironment.SystemRoot = process.env.SystemRoot;
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      env: childEnvironment, encoding: 'utf8', timeout: 10000, maxBuffer: 64 * 1024,
    });
    assert.equal(child.error, undefined);
    assert.equal(child.signal, null);
    assert.equal(child.status, accepted ? 0 : 1, child.stderr);
    if (accepted) {
      assert.deepEqual(JSON.parse(child.stdout), {
        voiceEnabled: false, adaptiveEnabled: false, pronunciationEnabled: false,
      });
      assert.equal(child.stderr, '');
    } else {
      assert.match(child.stderr, /XAI_VOICE_(?:MODEL|NAME)/u);
      assert.equal(child.stdout, '');
    }
  }
});
