import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

import { createReleaseServerEnvironment } from '../e2e/aisy-learner-release-safety.js';
import { stopProcess } from '../e2e/browser-server-harness.js';

const projectDirectory = fileURLToPath(new URL('..', import.meta.url));
const fixtureDirectory = fileURLToPath(new URL('./04-local-data/', import.meta.url));
const androidReturnUrl = 'https://app-staging.aisy.space/return/android-v1';

export const subjects = Object.freeze({
  A: Object.freeze({ subject: 'ticket-04-a', username: 'learner_04fixture_A', displayName: 'Ученик A', coins: 104 }),
  B: Object.freeze({ subject: 'ticket-04-b', username: 'learner_04fixture_B', displayName: 'Ученик B', coins: 204 }),
});

async function initializeOnlyOnce(file, initial) {
  try {
    await fs.writeFile(file, initial, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
}

export async function prepareAndroidFixture(directory = fixtureDirectory) {
  await fs.mkdir(directory, { recursive: true });
  const keyFile = path.join(directory, 'fixture-signing-key.txt');
  await initializeOnlyOnce(keyFile, randomBytes(48).toString('hex'));
  const jwtSecret = await fs.readFile(keyFile, 'utf8');
  if (!/^[a-f0-9]{96}$/u.test(jwtSecret)) throw new Error('FIXTURE_KEY_INVALID');

  const dataFile = path.join(directory, 'fixture.test-data.json');
  const now = Date.now();
  const instant = new Date(now).toISOString();
  const users = {};
  const progress = {};
  const learnerIdentities = [];
  for (const [selector, account] of Object.entries(subjects)) {
    users[account.username] = {
      identity_managed: true,
      display_name: account.displayName,
      role: 'student',
      trial_used: true,
      created: now,
      sub_until: selector === 'A' ? now + 30 * 86_400_000 : now - 86_400_000,
    };
    progress[account.username] = { coins: account.coins };
    learnerIdentities.push({
      provider: 'vk', subject: account.subject, username: account.username,
      created_at: instant, updated_at: instant,
    });
  }
  await initializeOnlyOnce(dataFile, JSON.stringify({ users, progress, learner_identities: learnerIdentities }, null, 2));
  return { dataFile, jwtSecret };
}

export async function startAndroidFixture({
  selector = 'A', port = 3100, directory, native = true, progressControl = false, shortSession = false, workshopEnabled = false,
} = {}) {
  if (!Object.hasOwn(subjects, selector)) throw new Error('FIXTURE_SELECTOR_INVALID');
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('FIXTURE_PORT_INVALID');
  if (shortSession && (!native || !progressControl)) throw new Error('FIXTURE_SHORT_SESSION_REQUIRES_CONTROL');
  const { dataFile, jwtSecret } = await prepareAndroidFixture(directory);
  const account = subjects[selector];
  const origin = 'http://127.0.0.1:' + port;
  const args = progressControl ? ['--import', new URL('./04-progress-delay.mjs', import.meta.url).href] : [];
  if (shortSession) args.push('--import', new URL('./04-short-session.mjs', import.meta.url).href);
  const child = spawn(process.execPath, [...args, 'server.js'], {
    cwd: projectDirectory,
    env: createReleaseServerEnvironment({
      NODE_ENV: 'test',
      PORT: String(port),
      APP_URL: origin,
      DATABASE_PROVIDER: 'file',
      DATA_FILE: dataFile,
      JWT_SECRET: jwtSecret,
      VK_ID_MODE: 'local',
      VK_ID_LOCAL_SUBJECT: account.subject,
      VK_ID_LOCAL_DISPLAY_NAME: account.displayName,
      VK_ANDROID_RETURN_URL: native ? androidReturnUrl : '',
      ADAPTIVE_LEARNING_ENABLED: 'false',
      WORKSHOP_ENABLED: workshopEnabled ? 'true' : 'false',
    }),
    // The controlled server never logs account identities, browser URLs, or credentials here.
    stdio: progressControl ? ['ignore', 'ignore', 'ignore', 'ipc'] : 'ignore',
    windowsHide: true,
  });
  try {
    const deadline = Date.now() + 12_000;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) throw new Error('FIXTURE_SERVER_EXITED');
      try {
        const health = await fetch(origin + '/health/ready', { signal: AbortSignal.timeout(700) });
        const providers = health.ok ? await (await fetch(origin + '/api/v1/auth/providers',
          { signal: AbortSignal.timeout(700) })).json() : null;
        if (providers?.vk?.enabled === true && (!native || providers?.android?.enabled === true)) {
          return { child, origin, dataFile };
        }
      } catch {
        // Only the exact loopback fixture is polled, without logging its payload.
      }
      await new Promise(resolve => setTimeout(resolve, 80));
    }
    throw new Error('FIXTURE_READY_EXPIRED');
  } catch (error) {
    await stopProcess(child);
    throw error;
  }
}

async function main() {
  const [selector, ...args] = process.argv.slice(2);
  const progressControl = args.includes('--stdio-control');
  const shortSession = args.includes('--short-session');
  const workshopEnabled = args.includes('--workshop');
  if (!Object.hasOwn(subjects, selector) || new Set(args).size !== args.length
    || args.some(arg => !['--stdio-control', '--short-session', '--workshop'].includes(arg)) || shortSession && !progressControl) {
    throw new Error('USAGE: node evidence/04-local-backend.mjs A|B [--stdio-control [--short-session]] [--workshop]');
  }
  const { child, origin } = await startAndroidFixture({ selector, progressControl, shortSession, workshopEnabled });
  const manifest = await fs.readFile(path.join(projectDirectory, 'dist/public/asset-manifest.json')).catch(() => Buffer.alloc(0));
  const buildId = createHash('sha256').update(manifest).digest('hex');
  console.log(JSON.stringify({ stage: 'fixture-ready', provider: 'vk-local', origin, buildId }));
  let shutdownStarted = false;
  let commands;
  const shutdown = async () => {
    if (shutdownStarted) return;
    shutdownStarted = true;
    commands?.close();
    if (progressControl) process.stdin.pause();
    await stopProcess(child);
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  if (progressControl) {
    commands = createInterface({ input: process.stdin, terminal: false });
    commands.on('line', line => {
      const operation = line.trim();
      if (operation === 'stop') void shutdown();
      else if (['hold-progress', 'release-progress'].includes(operation) && child.connected) {
        child.send({ operation }, () => {});
      } else console.log(JSON.stringify({ stage: 'fixture-control-invalid', buildId }));
    });
    commands.once('close', shutdown);
    child.on('message', message => {
      if (message?.stage === 'progress-armed' || message?.stage === 'progress-control-unavailable') {
        console.log(JSON.stringify({ stage: message.stage, buildId }));
      } else if (message?.stage === 'progress-held') {
        console.log(JSON.stringify({ stage: message.stage, status: 200, buildId }));
      } else if (message?.stage === 'progress-released') {
        const reason = message.reason === 'requested' ? 'requested' : 'timeout';
        console.log(JSON.stringify({ stage: message.stage, attempted: message.attempted === true,
          flushed: message.flushed === true, reason, buildId }));
      } else if (shortSession && message?.stage === 'short-session-issued'
        && Number.isSafeInteger(message.expiresAt) && message.duration === 35_000) {
        console.log(JSON.stringify({ stage: message.stage, expiresAt: message.expiresAt, duration: message.duration, buildId }));
      }
    });
  }
  child.once('exit', (code, signal) => {
    commands?.close();
    if (progressControl) process.stdin.pause();
    process.exitCode = Number(code !== 0 && !signal);
    console.log(JSON.stringify({ stage: 'fixture-stopped', buildId, exitCode: code, stopped: Boolean(signal) }));
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main().catch(error => {
    console.error(JSON.stringify({ stage: 'fixture-error', status: error.message.startsWith('FIXTURE_') ? error.message : 'FIXTURE_FAILED' }));
    process.exitCode = 1;
  });
}
