import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync, spawn } from 'node:child_process';
const here = path.dirname(fileURLToPath(import.meta.url));
const sha = (value) => crypto.createHash('sha256').update(value).digest('hex');
const fail = (code) => { throw Object.assign(new Error(code), { code }); };
const codeOf = (error) => /^[A-Z][A-Z0-9_]{1,79}$/u.test(error?.code || '') ? error.code : 'QUALITY_REMOTE_FAILED';

export function dockerArguments(work, manifest, name) {
  const mounts = [
    `type=bind,src=${work}/bootstrap.mjs,dst=/quality-bootstrap.mjs,readonly`,
    `type=bind,src=${work}/manifest.json,dst=/quality-manifest.json,readonly`,
    `type=bind,src=${work}/output,dst=/quality-output`,
    ...Object.keys(manifest.overlay).map((relative) => `type=bind,src=${work}/app-overlay/${relative},dst=/app/${relative},readonly`),
    ...Object.keys(manifest.support).map((relative) => `type=bind,src=${work}/quality-support/${relative},dst=/app/${relative},readonly`),
  ];
  return ['run', '--rm', '--pull', 'never', '--name', name,
    '--label', `easyboost.audit.purpose=speaking-text-quality`, '--label', `easyboost.audit.bundle=${manifest.bundleId}`,
    '--read-only', '--user', '1000:1000', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
    '--network', 'bridge', '--pids-limit', '64', '--memory', '256m', '--cpus', '0.5',
    '--tmpfs', '/tmp:rw,noexec,nosuid,size=16m,mode=1777',
    ...mounts.flatMap((mount) => ['--mount', mount]),
    '--workdir', '/app', '-i', '--entrypoint', 'node', manifest.baseImage, '/quality-bootstrap.mjs'];
}

async function main() {
  const mode = process.argv[2] || 'dry';
  if (!['dry', 'probe', 'all'].includes(mode)) fail('QUALITY_MODE_INVALID');
  if (!/^\/opt\/aisy-speaking-preliminary-quality-20260922\.[a-zA-Z0-9]+$/u.test(here)
    || fs.realpathSync(here) !== here) fail('QUALITY_WORKSPACE_INVALID');
  const manifestBytes = fs.readFileSync(path.join(here, 'manifest.json'));
  const manifest = JSON.parse(manifestBytes);
  if (manifest.baseImage !== 'sha256:29e95050a9376eba961eac9f126269e9e638089b721413ccf33d7293283671d1'
    || manifest.expectedModel !== 'grok-4.5' || manifest.expectedEndpoint !== 'https://api.x.ai/v1/chat/completions'
    || manifest.budgetMicrousd !== 796850 || manifest.expectedTimeoutMs !== 45000 || manifest.expectedMaxTokens !== 3200) fail('QUALITY_MANIFEST_INVALID');
  for (const group of ['overlay', 'support']) {
    for (const [name, record] of Object.entries(manifest[group])) {
      if (!/^[a-zA-Z0-9_./-]+$/u.test(name) || name.split('/').some((part) => ['..', ''].includes(part))) fail('QUALITY_FILE_NAME_INVALID');
      const file = path.join(here, group === 'overlay' ? 'app-overlay' : 'quality-support', name);
      if (!fs.lstatSync(file).isFile() || fs.realpathSync(file) !== file || sha(fs.readFileSync(file)) !== record.sha256) fail('QUALITY_BUNDLE_FILE_DRIFT');
    }
  }
  for (const file of ['bootstrap.mjs', 'run.remote.mjs']) if (sha(fs.readFileSync(path.join(here, file))) !== manifest.tools[file]) fail('QUALITY_TOOL_DRIFT');
  const lockPath = path.join(here, 'remote-run.lock');
  const lock = fs.openSync(lockPath, 'wx', 0o600);
  try {
    // Capture inspect output only in memory. Never print the Config.Env object.
    const app = JSON.parse(execFileSync('docker', ['inspect', 'easyboost-production-app-1'], { encoding: 'utf8', maxBuffer: 1048576 }))[0];
    if (app.Id !== manifest.expectedAppId || app.Image !== manifest.baseImage || !app.State.Running) fail('QUALITY_LIVE_ALLOCATION_DRIFT');
    const live = Object.fromEntries(app.Config.Env.map((value) => { const at = value.indexOf('='); return [value.slice(0, at), value.slice(at + 1)]; }));
    const settings = {
      XAI_ENABLED: live.XAI_ENABLED === 'false' || live.XAI_ENABLED === '0' ? 'false' : 'true',
      XAI_API_KEY: live.XAI_API_KEY || '', XAI_MODEL: live.XAI_MODEL || 'grok-4.5',
      XAI_API_URL: live.XAI_API_URL || 'https://api.x.ai/v1/chat/completions',
      AI_MAX_TIMEOUT_MS: live.AI_MAX_TIMEOUT_MS || '90000',
      AI_MAX_CONCURRENT_REQUESTS: live.AI_MAX_CONCURRENT_REQUESTS || '4',
      AI_REQUESTS_PER_HOUR: live.AI_REQUESTS_PER_HOUR || '60',
    };
    if (settings.XAI_ENABLED !== 'true' || settings.XAI_MODEL !== manifest.expectedModel
      || settings.XAI_API_URL !== manifest.expectedEndpoint || settings.XAI_API_KEY.length < 8) fail('QUALITY_PROVIDER_DRIFT');
    const output = path.join(here, 'output');
    fs.mkdirSync(output, { recursive: true, mode: 0o700 }); fs.chownSync(output, 1000, 1000);
    fs.chmodSync(output, 0o700);
    const name = `aisy-speaking-quality-${crypto.randomBytes(6).toString('hex')}`;
    const args = dockerArguments(here, manifest, name);
    const launchedAt = new Date().toISOString();
    fs.writeFileSync(path.join(here, `dispatch-${mode}.json`), JSON.stringify({ launchedAt, mode, name,
      manifestSha256: sha(manifestBytes), baseImage: manifest.baseImage, model: settings.XAI_MODEL,
      endpoint: settings.XAI_API_URL, readOnly: true, user: '1000:1000', capabilities: [],
      productionDatabaseMounted: false, remainingGlobalBudgetMicrousd: manifest.budgetMicrousd,
      note: 'Credentials travel only through this process memory and container stdin.' }, null, 2), { mode: 0o600 });
    const child = spawn('docker', args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const stdout = [], stderr = [];
    let bytes = 0;
    const collect = (list, chunk) => { bytes += chunk.length; if (bytes <= 2097152) list.push(chunk); };
    child.stdout.on('data', (chunk) => collect(stdout, chunk)); child.stderr.on('data', (chunk) => collect(stderr, chunk));
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify({ mode, settings }));
    const exitCode = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
    const redact = (chunks) => Buffer.concat(chunks).toString('utf8').split(settings.XAI_API_KEY).join('[REDACTED]');
    fs.writeFileSync(path.join(here, `console-${mode}.log`), redact(stdout), { mode: 0o600 });
    fs.writeFileSync(path.join(here, `stderr-${mode}.log`), redact(stderr), { mode: 0o600 });
    const result = { mode, exitCode, completedAt: new Date().toISOString(), consoleBytes: bytes,
      summaryPresent: fs.existsSync(path.join(output, 'summary.json')), liveAllocationUntouched: true };
    fs.writeFileSync(path.join(here, `result-${mode}.json`), JSON.stringify(result, null, 2), { mode: 0o600 });
    console.log(JSON.stringify(result));
    if (exitCode !== 0) process.exitCode = 1;
  } finally { fs.closeSync(lock); fs.unlinkSync(lockPath); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main().catch((error) => {
  console.error(JSON.stringify({ errorCode: codeOf(error) })); process.exitCode = 1;
});
