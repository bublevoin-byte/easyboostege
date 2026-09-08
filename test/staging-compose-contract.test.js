import assert from 'node:assert/strict';
import { fork, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import * as contract from '../scripts/verify-staging-compose.js';
import { createReleaseArchive } from '../scripts/staging-release-archive.js';

const tool = path.resolve('scripts/verify-staging-compose.js');
const source = await fs.readFile(path.resolve('compose.staging.yml'));
const image = `sha256:${'3'.repeat(64)}`;
const portable = (value) => value.replace(/^([A-Za-z]):/u,
  (_, drive) => `/${drive.toLowerCase()}`).replaceAll('\\', '/');
const expectedContext = (directory) => `${portable(directory)}/.guarded-staging-build-context-required`;

function environment() {
  return {
    ADAPTIVE_LEARNING_ENABLED: 'false', ADMIN_TELEGRAM_ID: '',
    AI_DAILY_REQUEST_BUDGET: '1000', AI_REQUESTS_PER_HOUR: '100', APP_PORT: '3001',
    APP_URL: 'https://staging.useboost.ru', AZURE_SPEECH_KEY: '', AZURE_SPEECH_REGION: '',
    DATABASE_PROVIDER: 'postgres',
    DATABASE_URL: 'postgresql://easyboost_staging:staging-password@postgres:5432/easyboost_staging',
    GROQ_API_KEY: '', GROQ_ENABLED: 'false', GROQ_MODEL: '', JWT_SECRET: 'j'.repeat(32),
    MONITORING_TOKEN: '', NODE_ENV: 'production', PORT: '3000', POSTGRES_PASSWORD: 'staging-password',
    SPEAKING_PRONUNCIATION_ENABLED: 'false', SPEAKING_PRONUNCIATION_MAX_AUDIO_BYTES: '5242880',
    SPEAKING_PRONUNCIATION_MAX_AUDIO_SECONDS: '90', SPEAKING_PRONUNCIATION_TIMEOUT_MS: '45000',
    STT_REQUESTS_PER_HOUR: '100', TELEGRAM_BOT_TOKEN: '', TTS_REQUESTS_PER_HOUR: '100',
    WRITING_REQUESTS_PER_HOUR: '100', XAI_API_KEY: '', XAI_ENABLED: 'false', XAI_MODEL: '',
    XAI_VOICE_MODEL: 'grok-voice-think-fast-1.0', XAI_VOICE_NAME: 'ara',
  };
}

function resolvedModel(directory = '/opt/easyboost-staging') {
  return {
    name: 'easyboost-staging',
    services: {
      app: {
        build: { context: expectedContext(directory), dockerfile: 'Dockerfile' },
        command: null, entrypoint: null,
        depends_on: { postgres: { condition: 'service_healthy', required: true } },
        environment: environment(), image: 'easyboost-staging-app:local',
        networks: { backend: null },
        ports: [{ host_ip: '127.0.0.1', mode: 'ingress', protocol: 'tcp', published: '3001', target: 3000 }],
        pull_policy: 'never', restart: 'unless-stopped',
      },
      postgres: {
        command: null, entrypoint: null,
        environment: {
          POSTGRES_DB: 'easyboost_staging', POSTGRES_USER: 'easyboost_staging',
          POSTGRES_PASSWORD: 'staging-password',
        },
        healthcheck: {
          interval: '10s', timeout: '5s', retries: 10,
          test: ['CMD-SHELL', 'pg_isready -U easyboost_staging -d easyboost_staging'],
        },
        image, networks: { backend: null }, pull_policy: 'never', restart: 'unless-stopped',
        volumes: [{ source: 'postgres-data', target: '/var/lib/postgresql/data', type: 'volume', volume: {} }],
      },
    },
    networks: { backend: { name: 'easyboost-staging_backend', ipam: {} } },
    volumes: { 'postgres-data': { name: 'easyboost-staging_postgres-data' } },
  };
}

function verify(model, bytes = source, directory = '/opt/easyboost-staging') {
  return contract.verifyStagingComposeWithSource(model, expectedContext(directory), image, bytes);
}

function safeChildEnvironment() {
  const env = { EASYBOOST_STAGING_POSTGRES_IMAGE_ID: image };
  for (const name of ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'USERPROFILE',
    'ProgramData', 'ProgramFiles', 'TEMP', 'TMP']) {
    if (process.env[name]) env[name] = process.env[name];
  }
  return env;
}

async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'easyboost-compose-contract-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const compose = path.join(directory, 'compose.staging.yml');
  await fs.writeFile(compose, source, { mode: 0o600 });
  return { directory, compose };
}

function cli(model, directory, ...args) {
  return spawnSync(process.execPath, [tool, expectedContext(directory), ...args], {
    env: safeChildEnvironment(), input: JSON.stringify(model), encoding: 'utf8',
    timeout: 10000, maxBuffer: 4 * 1024 * 1024,
  });
}

function emit(mode, input) {
  return spawnSync(process.execPath, [tool, mode, input], {
    env: safeChildEnvironment(), encoding: 'utf8', timeout: 10000,
    maxBuffer: 4 * 1024 * 1024,
  });
}

test('source-backed Compose accepts observed real serialization without mutating its model', () => {
  const model = resolvedModel();
  const before = structuredClone(model);
  assert.equal(typeof contract.verifyStagingComposeWithSource, 'function');
  assert.deepEqual(verify(model), { services: 2 });
  assert.deepEqual(model, before);
  assert.equal(Object.hasOwn(model.services.app, 'env_file'), false,
    'source evidence must not be fabricated into the resolved model');
  assert.throws(() => contract.verifyStagingComposeModel(model,
    expectedContext('/opt/easyboost-staging'), image), /app service has an unapproved member/u,
  'the existing untrusted three-argument verifier remains strict');
});

test('source-backed Compose requires exact bounded raw bytes, never a claimed digest', () => {
  for (const bytes of [undefined, null, source.toString(), { sha256: 'a'.repeat(64) },
    Buffer.alloc(0), Buffer.alloc(4 * 1024 * 1024 + 1),
    Buffer.from(`${source.toString()}\n`),
    Buffer.from(source.toString().replace('path: .env.staging', 'path: .env.production')),
    Buffer.from(source.toString().replace('image: easyboost-staging-app:local', 'image: unexpected')),
    Buffer.from(`${source.toString()}\ninclude: compose.other.yml\n`),
  ]) {
    assert.throws(() => contract.verifyStagingComposeWithSource(resolvedModel(),
      expectedContext('/opt/easyboost-staging'), image, bytes), /Compose source/u);
  }
});

test('source-backed Compose still rejects runtime authority changes and non-neutral defaults', () => {
  const mutations = [
    (model) => { model.services.app.privileged = true; },
    (model) => { model.services.app.profiles = ['hidden']; },
    (model) => { model.services.app.environment.EXTRA_AUTHORITY = 'inert'; },
    (model) => { delete model.services.app.environment.GROQ_ENABLED; },
    (model) => { model.services.app.env_file = [{ path: '/opt/.env.other', required: true }]; },
    (model) => { model.services.app.depends_on.postgres.restart = true; },
    (model) => { model.services.app.depends_on.postgres.restart = null; },
    (model) => { model.services.app.depends_on.postgres.condition = 'service_started'; },
    (model) => { model.services.app.ports[0].host_ip = '0.0.0.0'; },
    (model) => { model.services.postgres.image = `sha256:${'4'.repeat(64)}`; },
    (model) => { model.services.postgres.volumes[0].volume = { nocopy: true }; },
    (model) => { model.services.postgres.volumes[0].volume = { subpath: 'foreign' }; },
    (model) => { model.services.postgres.volumes[0].volume = null; },
    (model) => { model.services.postgres.volumes[0].volume = []; },
    (model) => { model.networks.backend.ipam = { config: [] }; },
    (model) => { model.networks.backend.ipam = null; },
    (model) => { model.networks.backend.ipam = []; },
    (model) => { model.networks.backend.external = true; },
  ];
  for (const service of ['app', 'postgres']) {
    for (const member of ['command', 'entrypoint']) {
      for (const value of ['', [], ['sleep', 'infinity'], {}, false, undefined]) {
        mutations.push((model) => { model.services[service][member] = value; });
      }
    }
  }
  for (const mutate of mutations) {
    const model = resolvedModel();
    mutate(model);
    assert.throws(() => verify(model), /unsafe staging Compose contract/u);
  }
});

test('source-backed Compose also accepts the earlier explicit neutral model representation', () => {
  const model = resolvedModel();
  for (const service of Object.values(model.services)) {
    delete service.command;
    delete service.entrypoint;
  }
  model.services.app.env_file = [{ path: '/opt/easyboost-staging/.env.staging', required: true }];
  model.services.app.depends_on.postgres.restart = false;
  delete model.services.postgres.volumes[0].volume;
  delete model.networks.backend.ipam;
  assert.deepEqual(verify(model), { services: 2 });
  assert.deepEqual(contract.verifyStagingComposeModel(model,
    expectedContext('/opt/easyboost-staging'), image), { services: 2 });
});

test('Compose CLI validates actual source-file and canonical source-archive bytes', async (t) => {
  const { directory, compose } = await fixture(t);
  const model = resolvedModel(directory);
  const archive = path.join(directory, 'release.tar.gz');
  await createReleaseArchive({ sourceDirectory: directory,
    files: ['compose.staging.yml'], outputPath: archive });
  for (const args of [['--source-file', compose], ['--source-archive', archive]]) {
    const result = cli(model, directory, ...args);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, '');
    const emitted = emit(args[0].replace('--source-', '--emit-source-'), args[1]);
    assert.equal(emitted.status, 0, emitted.stderr);
    assert.deepEqual(Buffer.from(emitted.stdout), source);
  }
  assert.notEqual(cli(model, directory).status, 0);
  assert.notEqual(cli(model, directory, '--source-sha', 'a'.repeat(64)).status, 0);
  assert.notEqual(cli(model, directory, '--source-file', compose, '--extra').status, 0);
  await fs.writeFile(compose, `${source.toString()}\n`);
  const rejected = cli(model, directory, '--source-file', compose);
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /Compose source/u);
  assert.equal(rejected.stdout, '');
  const changedArchive = path.join(directory, 'changed.tar.gz');
  await createReleaseArchive({ sourceDirectory: directory,
    files: ['compose.staging.yml'], outputPath: changedArchive });
  assert.notEqual(cli(model, directory, '--source-archive', changedArchive).status, 0);
  for (const [mode, input] of [['--emit-source-file', compose], ['--emit-source-archive', changedArchive]]) {
    const denied = emit(mode, input);
    assert.notEqual(denied.status, 0);
    assert.equal(denied.stdout, '', 'unapproved literal bytes never reach Docker stdin');
  }
});

test('Compose source-file CLI refuses missing, oversized and linked source files', async (t) => {
  const { directory, compose } = await fixture(t);
  const model = resolvedModel(directory);
  assert.notEqual(cli(model, directory, '--source-file', path.join(directory, 'absent')).status, 0);
  const oversized = path.join(directory, 'large.yml');
  await fs.writeFile(oversized, Buffer.alloc(4 * 1024 * 1024 + 1));
  assert.notEqual(cli(model, directory, '--source-file', oversized).status, 0);
  const linked = path.join(directory, 'linked.yml');
  await fs.link(compose, linked);
  assert.notEqual(cli(model, directory, '--source-file', linked).status, 0);
  for (const input of [path.join(directory, 'absent'), oversized, linked]) {
    const denied = emit('--emit-source-file', input);
    assert.notEqual(denied.status, 0);
    assert.equal(denied.stdout, '');
  }
});

test('Compose source-file refuses symlinks without emitting any bytes', async (t) => {
  const { directory, compose } = await fixture(t);
  const symlink = path.join(directory, 'symlink.yml');
  try { await fs.symlink(compose, symlink, 'file'); } catch (error) {
    if (process.platform === 'win32' && error.code === 'EPERM') {
      return t.skip('Windows account lacks symlink privilege; required Linux CI covers no-follow');
    }
    throw error;
  }
  const rejected = emit('--emit-source-file', symlink);
  assert.notEqual(rejected.status, 0);
  assert.equal(rejected.stdout, '');
});

test('Compose CLI rejects exact-byte source replacement while the model input is held open', async (t) => {
  const { directory, compose } = await fixture(t);
  const archive = path.join(directory, 'release.tar.gz');
  await createReleaseArchive({ sourceDirectory: directory,
    files: ['compose.staging.yml'], outputPath: archive });
  const preload = path.join(directory, 'observe-model-input.mjs');
  // Test-only observation at the actual CLI boundary after captureSource returns.
  // No production test hook, delay, or successful model is injected.
  await fs.writeFile(preload, [
    'const original = process.stdin[Symbol.asyncIterator].bind(process.stdin);',
    'process.stdin[Symbol.asyncIterator] = function (...args) {',
    '  process.send({ type: "waiting-for-model" });',
    '  return original(...args);',
    '};',
    '',
  ].join('\n'));
  for (const [mode, input] of [['--source-file', compose], ['--source-archive', archive]]) {
    const child = fork(tool, [expectedContext(directory), mode, input], {
      execPath: process.execPath, execArgv: ['--import', pathToFileURL(preload).href], env: safeChildEnvironment(),
      stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    const closed = once(child, 'close');
    try {
      const [message] = await Promise.race([
        once(child, 'message', { signal: AbortSignal.timeout(5000) }),
        closed.then(() => { throw new Error(`Compose CLI closed before model input: ${stderr}`); }),
      ]);
      assert.deepEqual(message, { type: 'waiting-for-model' });
      const displaced = `${input}.old`;
      await fs.rename(input, displaced);
      await fs.copyFile(displaced, input);
      child.stdin.end(JSON.stringify(resolvedModel(directory)));
      const [code] = await closed;
      assert.notEqual(code, 0);
      assert.match(stderr, /Compose source changed while resolving its model/u);
      assert.equal(stdout, '');
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
      await closed;
    }
  }
});

test('literal Compose source uses LF checkout and both operator pipelines feed only verified bytes', async () => {
  assert.match(await fs.readFile(path.resolve('.gitattributes'), 'utf8'),
    /^compose\.staging\.yml text eol=lf$/mu);
  const common = await fs.readFile(path.resolve('scripts/staging-release-common.sh'), 'utf8');
  const cutover = await fs.readFile(path.resolve('scripts/staging-cutover.sh'), 'utf8');
  assert.match(common, /--emit-source-file "\$candidate"[\s\S]*?docker compose[^\n]*-f -[\s\S]*?--source-file "\$candidate"/u);
  assert.match(cutover, /--emit-source-archive "\$candidate_archive"[\s\S]*?docker compose[\s\S]*?-f -[\s\S]*?--source-archive "\$candidate_archive"/u);
  assert.match(await fs.readFile(path.resolve('.github/workflows/ci.yml'), 'utf8'),
    /EASYBOOST_REQUIRE_REAL_COMPOSE=1 node --test test\/staging-compose-contract\.test\.js/u);
});

test('actual Docker Compose config JSON passes the source-backed contract with synthetic env only', async (t) => {
  const { directory, compose } = await fixture(t);
  const env = safeChildEnvironment();
  const options = { cwd: directory, env, encoding: 'utf8', timeout: 10000,
    maxBuffer: 4 * 1024 * 1024 };
  const version = spawnSync('docker', ['compose', 'version', '--short'], options);
  if (version.status !== 0) {
    assert.notEqual(process.env.EASYBOOST_REQUIRE_REAL_COMPOSE, '1',
      'the explicit CI integration gate requires installed real Docker Compose');
    return t.skip('Docker Compose is not installed; explicit CI integration gate is mandatory');
  }
  const syntheticEnvironment = environment();
  for (const key of ['DATABASE_PROVIDER', 'DATABASE_URL', 'PORT']) delete syntheticEnvironment[key];
  await fs.writeFile(path.join(directory, '.env.staging'),
    Object.entries(syntheticEnvironment).map(([name, value]) => `${name}=${value}`).join('\n'),
    { mode: 0o600 });
  const archive = path.join(directory, 'release.tar.gz');
  await createReleaseArchive({ sourceDirectory: directory,
    files: ['compose.staging.yml'], outputPath: archive });
  for (const [mode, input] of [['--source-file', compose], ['--source-archive', archive]]) {
    const emitted = emit(mode.replace('--source-', '--emit-source-'), input);
    assert.equal(emitted.status, 0, emitted.stderr);
    const rendered = spawnSync('docker', ['compose', '--project-directory', directory,
      '-f', '-', '--env-file', path.join(directory, '.env.staging'),
      'config', '--format', 'json'], { ...options, input: emitted.stdout });
    assert.equal(rendered.status, 0, 'real Docker Compose must render the synthetic fixture');
    const model = JSON.parse(rendered.stdout);
    assert.deepEqual(verify(model, source, directory), { services: 2 });
    const actualPipeline = cli(model, directory, mode, input);
    assert.equal(actualPipeline.status, 0, actualPipeline.stderr);
    assert.equal(actualPipeline.stdout, '');
  }
});
