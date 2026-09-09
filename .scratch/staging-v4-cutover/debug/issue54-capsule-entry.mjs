// Capsule-internal entry. Only the separately pinned zero-argument Python
// bootstrap is an owner entrypoint. No helper import precedes closure checking.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const same = (first, second) => JSON.stringify(first) === JSON.stringify(second);
const decimal = /^(?:0|[1-9][0-9]*)$/u;
const sha = /^[a-f0-9]{64}$/u;
let phase = 'closure';
let latestRecoveryAuthority;
function fail(message) { throw new Error(message); }
function canonical(value, role) {
  if (typeof value !== 'string' || !path.isAbsolute(value) || path.resolve(value) !== value
      || path.dirname(value) === value || value.includes('\0')) fail(`${role} path is invalid`);
  return value;
}
function safeChain(target) {
  const observed = [];
  let current = path.dirname(canonical(target, 'protected'));
  while (true) {
    const stat = fs.lstatSync(current, { bigint: true });
    const mode = Number(stat.mode & 0o7777n);
    if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== 0n || stat.gid !== 0n
        || ((mode & 0o022) !== 0 && !(current === '/tmp' && mode === 0o1777))) {
      fail('protected path has an unsafe ancestor');
    }
    observed.push([current, String(stat.dev), String(stat.ino), String(stat.mode)]);
    if (path.dirname(current) === current) break;
    current = path.dirname(current);
  }
  return observed;
}
function stableFile(file, { bytes: expectedBytes, mode, sha256, ...pin } = {}) {
  const chain = safeChain(file);
  const before = fs.lstatSync(file, { bigint: true });
  if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1n
      || before.uid !== 0n || before.gid !== 0n || before.size > 512n * 1024n * 1024n) {
    fail('protected file is not private regular single-link state');
  }
  if (mode !== undefined && (typeof mode === 'number'
    ? Number(before.mode & 0o7777n) !== mode : String(before.mode) !== mode)) fail('protected file mode changed');
  for (const key of ['dev', 'ino', 'uid', 'gid', 'nlink']) {
    if (pin[key] !== undefined && String(before[key]) !== pin[key]) fail(`protected file ${key} changed`);
  }
  if (expectedBytes !== undefined && Number(before.size) !== expectedBytes) fail('protected file size changed');
  const descriptor = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const bytes = fs.readFileSync(descriptor);
    const opened = fs.fstatSync(descriptor, { bigint: true });
    const after = fs.lstatSync(file, { bigint: true });
    for (const key of ['dev', 'ino', 'mode', 'uid', 'gid', 'nlink', 'size', 'mtimeNs', 'ctimeNs']) {
      if (before[key] !== opened[key] || before[key] !== after[key]) fail('protected file changed during read');
    }
    if (!same(chain, safeChain(file))) fail('protected file ancestor changed during read');
    if (sha256 !== undefined && hash(bytes) !== sha256) fail('protected file digest changed');
    return bytes;
  } finally { fs.closeSync(descriptor); }
}
function checkDirectory(pin) {
  if (!pin || ['dev', 'ino', 'uid', 'gid', 'mode'].some((key) => !decimal.test(pin[key] ?? ''))) {
    fail('approved directory allocation pin is invalid');
  }
  safeChain(`${canonical(pin.path, 'approved directory')}/allocation-check`);
  const stat = fs.lstatSync(pin.path, { bigint: true });
  for (const key of ['dev', 'ino', 'uid', 'gid', 'mode']) {
    if (String(stat[key]) !== pin[key]) fail(`approved directory allocation changed: ${pin.path}`);
  }
}
function checkFilePin(pin, expectedPath) {
  if (!pin || pin.path !== expectedPath || !sha.test(pin.sha256 ?? '')
      || !Number.isSafeInteger(pin.bytes) || pin.bytes < 0
      || ['dev', 'ino', 'uid', 'gid', 'mode', 'nlink'].some((key) => !decimal.test(pin[key] ?? ''))) {
    fail('approved file pin is invalid or at a different path');
  }
  return stableFile(pin.path, pin);
}
function absent(file) {
  try { fs.lstatSync(file); return false; } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return true;
  }
}
function boundManifest() {
  const stat = fs.fstatSync(7, { bigint: true });
  if (!stat.isFile() || stat.nlink !== 1n || stat.uid !== 0n || stat.gid !== 0n
      || (stat.mode & 0o7777n) !== 0o444n || stat.size < 1n || stat.size > 128n * 1024n) {
    fail('capsule manifest descriptor is invalid');
  }
  const bytes = Buffer.alloc(Number(stat.size));
  if (fs.readSync(7, bytes, 0, bytes.length, 0) !== bytes.length) fail('capsule manifest descriptor is incomplete');
  const pathname = stableFile(path.join(root, 'manifest.json'), { mode: 0o444, bytes: bytes.length });
  if (!pathname.equals(bytes)) fail('capsule manifest pathname differs from authenticated descriptor');
  const current = fs.lstatSync(path.join(root, 'manifest.json'), { bigint: true });
  if (current.dev !== stat.dev || current.ino !== stat.ino) fail('capsule manifest allocation changed');
  return JSON.parse(bytes);
}
function verifyClosure() {
  const manifest = boundManifest();
  if (manifest.protocol !== 'easyboost-issue54-capsule-v1' || !sha.test(manifest.newBundleDigest)
      || !sha.test(manifest.profileSha256) || !sha.test(manifest.approvalSha256)
      || !Array.isArray(manifest.files) || !Array.isArray(manifest.directories)) fail('capsule manifest contract is invalid');
  const expected = new Set(['bootstrap.py', 'manifest.json']);
  for (const record of [...manifest.files, ...manifest.directories]) {
    if (record.name !== '.' && (typeof record.name !== 'string' || path.isAbsolute(record.name)
        || path.normalize(record.name) !== record.name || record.name.startsWith('../')
        || record.name.includes('\0'))) fail('capsule inventory name is invalid');
    if (expected.has(record.name)) fail('capsule inventory contains duplicate paths');
    expected.add(record.name);
  }
  const actual = new Set(['.']);
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      actual.add(path.relative(root, file));
      if (entry.isDirectory()) visit(file);
      else if (!entry.isFile() || entry.isSymbolicLink()) fail('capsule inventory contains a special entry');
    }
  };
  visit(root);
  if (!same([...expected].sort(), [...actual].sort())) fail('capsule inventory changed');
  for (const record of manifest.directories) {
    const directory = record.name === '.' ? root : path.join(root, record.name);
    safeChain(`${directory}/directory-check`);
    const stat = fs.lstatSync(directory);
    if ((stat.mode & 0o7777) !== record.mode) fail('capsule directory mode changed');
  }
  for (const record of manifest.files) stableFile(path.join(root, record.name), record);
  const profile = JSON.parse(stableFile(path.join(root, 'profile.json'), {
    mode: 0o444, sha256: manifest.profileSha256 }));
  const approval = JSON.parse(stableFile(path.join(root, 'approval.json'), {
    mode: 0o444, sha256: manifest.approvalSha256 }));
  return { manifest, profile, approval };
}

try {
  if (process.platform !== 'linux' || process.version !== 'v22.23.2'
      || process.getuid() !== 0 || process.getgid() !== 0 || process.argv.length !== 2) fail('capsule entry requires the fixed Linux bootstrap');
  const { manifest, profile, approval } = verifyClosure();
  console.log('ISSUE54_CAPSULE_ENTRY closure-verified');
  const original = profile.continuationProfile;
  if (approval.protocol !== 'easyboost-issue54-capsule-approval-v1' || approval.capsuleRoot !== root
      || approval.installRoot !== profile.installRoot || !Array.isArray(original?.args)
      || original.args.length !== 9 || original.args.some((value) => typeof value !== 'string')
      || original.args[7] !== 'immutable-archive-v4' || original.args[8] !== approval.oldBundleDigest
      || original.script !== path.join(profile.installRoot, 'generations', approval.oldBundleDigest, 'staging-cutover.sh')) {
    fail('capsule approval differs from the frozen original command');
  }
  const helpers = path.join(root, 'helpers', manifest.newBundleDigest);
  // All of the following JavaScript bytes have now been authenticated twice.
  const bundle = await import(pathToFileURL(path.join(helpers, 'staging-helper-bundle.js')).href);
  const authority = await import(pathToFileURL(path.join(helpers, 'staging-runtime-authority.js')).href);
  const typed = await import(pathToFileURL(path.join(helpers, 'staging-cutover-host-lock.js')).href);
  const maintenance = await import(pathToFileURL(path.join(helpers, 'staging-quiescent-maintenance.js')).href);
  const transactions = await import(pathToFileURL(path.join(helpers, 'staging-transaction-supervisor.js')).href);
  const { createPinnedMaintenanceAdapter } = await import(pathToFileURL(path.join(root, 'maintenance-adapter.mjs')).href);
  const oldGeneration = path.dirname(original.script);
  const journalPath = path.join(original.appDirectory, '.staging-recovery-required');
  const initialOwnerPath = path.join(original.lockDirectory, 'owner.json');
  const commandKey = `${original.script}:${JSON.stringify(original.args)}`;
  const originalAllocations = [
    path.join(profile.deadlineControlRoot, hash(Buffer.from(`staging-deadline:${commandKey}`))),
    path.join(profile.sessionControlRoot, hash(Buffer.from(`staging-transaction:${commandKey}`))),
  ];
  const suppliedRecoveryAuthority = approval.recoveryAuthority === undefined ? undefined
    : transactions.parseStagingTransactionRecoveryAuthority(JSON.stringify(approval.recoveryAuthority));
  if (suppliedRecoveryAuthority !== undefined) {
    for (const [key, expected] of [['deadlineControlDirectory', originalAllocations[0]],
      ['posixSessionControlDirectory', originalAllocations[1]]]) {
      if (suppliedRecoveryAuthority[key] !== null && suppliedRecoveryAuthority[key] !== expected) {
        fail('approved recovery authority belongs to another original transaction');
      }
    }
  }
  const assertLease = () => {
    if (maintenance.consumeStagingQuiescentMaintenanceLock({ environment: { ...process.env },
      expectedInstallRoot: profile.installRoot }) === undefined) fail('original maintenance lease is not currently held');
  };
  const requiredDirectories = [profile.installRoot, path.join(profile.installRoot, 'generations'), oldGeneration,
    path.join(profile.installRoot, 'node-authorities'), path.dirname(approval.node.path),
    original.appDirectory, path.join(original.appDirectory, 'backups'),
    path.join(original.appDirectory, 'rollbacks'), path.join(original.appDirectory, 'rollbacks', 'releases'),
    path.dirname(original.args[0])];
  const verifyPins = async ({ completed = false } = {}) => {
    verifyClosure();
    assertLease();
    if (!Array.isArray(approval.directories)) fail('approved directory allocations are missing');
    for (const directory of requiredDirectories) {
      const pins = approval.directories.filter((pin) => pin.path === directory);
      if (pins.length !== 1) fail('required approved directory allocation is missing or duplicated');
      checkDirectory(pins[0]);
    }
    const current = checkFilePin(approval.current, path.join(profile.installRoot, 'current'));
    if (current.toString('utf8') !== `${approval.oldBundleDigest}\n`) fail('installed current pointer changed');
    checkFilePin(approval.maintenance, path.join(profile.installRoot, 'maintenance.lock'));
    checkFilePin(approval.node, path.join(profile.installRoot, 'node-authorities', approval.node.sha256, 'node'));
    checkFilePin(approval.nodeManifest, path.join(path.dirname(approval.node.path), 'node-authority.json'));
    if (!Array.isArray(approval.protectedFiles)) fail('protected runtime file pins are missing');
    for (const file of [path.join(original.appDirectory, '.env.staging'),
      path.join(original.appDirectory, '.staging-release.lock'), original.args[0]]) {
      const pins = approval.protectedFiles.filter((pin) => pin.path === file);
      if (pins.length !== 1) fail('required protected runtime pin is missing or duplicated');
      checkFilePin(pins[0], file);
    }
    for (const [label, controlRoot] of [['deadline', profile.deadlineControlRoot], ['session', profile.sessionControlRoot]]) {
      const stat = fs.lstatSync(controlRoot, { bigint: true });
      const expected = original.rootIdentities?.[label];
      const observed = Object.fromEntries(['dev', 'ino', 'birthtimeNs', 'uid', 'gid', 'mode']
        .map((key) => [key, String(stat[key])]));
      if (!same(expected, observed)) fail('original control-root allocation changed');
    }
    await bundle.verifyInstalledHelperGeneration({ generationDirectory: helpers, expectedDigest: manifest.newBundleDigest });
    await bundle.verifyInstalledHelperGeneration({ generationDirectory: oldGeneration, expectedDigest: approval.oldBundleDigest });
    if (!completed) {
      checkFilePin(approval.journal, journalPath);
      const initialOwner = JSON.parse(checkFilePin(approval.initialOwner, initialOwnerPath));
      const historical = profile.unchangedMetadataSha256;
      if (historical && (historical.journal !== approval.journal.sha256
          || historical.typedOwner !== approval.initialOwner.sha256
          || historical.maintenance !== approval.maintenance.sha256)) fail('public approval differs from original protocol receipts');
      const binding = { appDirectory: original.appDirectory, lockDirectory: original.lockDirectory,
        bridgeSha256: original.args[1], legacyMarkerSha256: original.args[2], legacyComposeSha256: original.args[3],
        legacyAppMode: original.args[4], legacyMarkerMode: original.args[5], legacyComposeMode: original.args[6],
        legacyAuthoritySha256: initialOwner.binding?.legacyAuthoritySha256, bundleSha256: original.args[8] };
      const nonce = authority.readCutoverJournal({ file: journalPath, ...binding });
      typed.assertRecoverableStagingCutoverHostLock({ ...binding, nonce });
    }
    assertLease();
  };
  const verifyExecution = () => {
    try {
      const checkExecutionDirectory = (directory) => {
        safeChain(directory);
        const lexical = fs.lstatSync(directory, { bigint: true });
        if (lexical.uid !== 0n || lexical.gid !== 0n
            || (!lexical.isDirectory() && !lexical.isSymbolicLink())) fail('execution PATH lexical entry is not trusted');
        const resolved = fs.realpathSync(canonical(directory, 'execution PATH directory'));
        if (resolved !== directory) {
          const systemAlias = directory === '/bin' ? ['usr/bin', '/usr/bin']
            : directory === '/sbin' ? ['usr/sbin', '/usr/sbin'] : undefined;
          if (!systemAlias || !lexical.isSymbolicLink()
              || fs.readlinkSync(directory) !== systemAlias[0] || resolved !== systemAlias[1]) {
            fail('execution PATH must use canonical directories or the fixed system aliases');
          }
        }
        const pins = approval.directories.filter((pin) => pin.path === resolved);
        if (pins.length !== 1) fail('execution PATH directory is not approved');
        checkDirectory(pins[0]);
      };
      // The supervisor uses /bin/bash even if the approved PATH omits /bin.
      checkExecutionDirectory('/bin');
      const bash = approval.tools?.bash;
      if (!bash || fs.realpathSync('/bin/bash') !== bash.path) fail('fixed /bin/bash binding changed');
      checkFilePin(bash, bash.path);
      const commandDirectories = approval.commandPath.split(':');
      for (const directory of commandDirectories) checkExecutionDirectory(directory);
      for (const tool of ['docker', 'curl']) {
        const pin = approval.tools?.[tool];
        if (!pin) fail(`approved ${tool} is missing`);
        let resolved;
        for (const directory of commandDirectories) {
          const candidate = path.join(directory, tool);
          if (absent(candidate)) continue;
          try { fs.accessSync(candidate, fs.constants.X_OK); } catch { continue; }
          resolved = fs.realpathSync(candidate);
          break;
        }
        if (resolved !== pin.path) fail(`${tool} first PATH executable differs from approval`);
        checkFilePin(pin, resolved);
      }
    } catch (cause) { throw new Error('approved execution boundary changed', { cause }); }
  };
  const invoke = (tool, args) => {
    const pin = approval.tools?.[tool];
    if (!pin) fail(`approved ${tool} executable is missing`);
    checkFilePin(pin, canonical(pin.path, `${tool} executable`));
    const result = spawnSync(pin.path, args, { env: { PATH: approval.commandPath, LC_ALL: 'C' },
      encoding: 'utf8', timeout: 15_000, maxBuffer: 4 * 1024 * 1024 });
    if (result.error || result.status !== 0) fail(`readonly ${tool} check failed (${result.status ?? result.error?.code ?? 'unknown'})`);
    return result.stdout.trim();
  };
  const verifyRuntime = () => {
    const runtime = approval.runtime;
    const template = '{"Id":{{json .Id}},"Image":{{json .Image}},"Config":{"Labels":{{json .Config.Labels}}},"State":{"Running":{{json .State.Running}},"Health":{"Status":{{json .State.Health.Status}}}},"Mounts":{{json .Mounts}}}';
    if (!runtime?.app || !runtime.postgres || !Array.isArray(runtime.readinessUrls)
        || runtime.readinessUrls.length !== 2 || runtime.readinessUrls[0] !== 'http://127.0.0.1:3001/health/ready'
        || runtime.readinessUrls[1] !== 'https://staging.useboost.ru/health/ready') fail('approved public runtime tuple is incomplete');
    const app = JSON.parse(invoke('docker', ['inspect', '--format', template, runtime.app.containerId]));
    if (app.Id !== runtime.app.containerId || app.Image !== runtime.app.imageId
        || app.State?.Running !== true || app.State?.Health?.Status !== 'healthy'
        || app.Config?.Labels?.['com.docker.compose.project'] !== 'easyboost-staging'
        || app.Config?.Labels?.['com.docker.compose.service'] !== 'app'
        || app.Config?.Labels?.['com.docker.compose.oneoff'] !== 'False') fail('approved application runtime changed');
    const pg = JSON.parse(invoke('docker', ['inspect', '--format', template, runtime.postgres.containerId]));
    const volume = JSON.parse(invoke('docker', ['volume', 'inspect', '--format', '{{json .}}', 'easyboost-staging_postgres-data']));
    const captured = authority.capturePostgresRuntimeAuthority({ inspection: pg, volumeInspection: volume,
      expectedContainerId: runtime.postgres.containerId, expectedImageId: runtime.postgres.imageId });
    if (!same(captured, runtime.postgres)) fail('approved PostgreSQL volume runtime changed');
    if (invoke('docker', ['image', 'inspect', '--format', '{{.Id}}', 'easyboost-staging-app:local']) !== runtime.app.imageId
        || invoke('docker', ['image', 'inspect', '--format', '{{.Id}}', 'postgres:17-alpine']) !== runtime.postgres.imageId) {
      fail('approved image authority changed');
    }
    for (const url of runtime.readinessUrls) {
      if (invoke('curl', ['--disable', '--silent', '--show-error', '--connect-timeout', '5', '--max-time', '12',
        '--output', '/dev/null', '--write-out', '%{http_code}', url]) !== '200') fail('approved readiness is unavailable');
    }
  };
  phase = 'preflight';
  await verifyPins();
  verifyExecution();
  verifyRuntime();
  await verifyPins();
  verifyExecution();
  // No maintenance root binding or cleanup has occurred before this point.
  const prepareMaintenance = await createPinnedMaintenanceAdapter({ installRoot: profile.installRoot,
    helperDirectory: helpers, deadlineControlRoot: profile.deadlineControlRoot,
    sessionControlRoot: profile.sessionControlRoot, continuationProfile: original });
  const options = { script: original.script, args: original.args,
    deadlineControlRoot: profile.deadlineControlRoot, sessionControlRoot: profile.sessionControlRoot,
    transactionSeconds: 1800, recoverySeconds: 600, prepareMaintenance,
    reportRecoveryRequired(value) {
      latestRecoveryAuthority = value;
      console.error(`ISSUE54_RECOVERY_AUTHORITY ${JSON.stringify(value)}`);
    } };
  phase = 'recover';
  assertLease();
  const bothOriginalAllocationsAbsent = originalAllocations.every(absent);
  assertLease();
  console.log(`ISSUE54_CAPSULE_RECOVERY_INPUT ${bothOriginalAllocationsAbsent || suppliedRecoveryAuthority === undefined
    ? 'real-default' : 'approved-handoff'}`);
  const recovered = transactions.recoverStagingTransaction({ ...options,
    ...(bothOriginalAllocationsAbsent || suppliedRecoveryAuthority === undefined
      ? {} : { recoveryAuthority: suppliedRecoveryAuthority }) });
  if (!recovered || (recovered.session?.state !== 'absent' && recovered.session?.absence !== 'absent')
      || !originalAllocations.every(absent)) fail('real recovery did not complete original control absence');
  console.log('ISSUE54_CAPSULE_RECOVERED original-controls-retired');
  await verifyPins();
  verifyExecution();
  verifyRuntime();
  assertLease();
  phase = 'resume-original';
  const status = await transactions.runStagingTransaction(options);
  if (status !== 0) fail(`original cutover returned ${status}; do not retry blindly`);
  phase = 'verify-completion';
  await verifyPins({ completed: true });
  if (!absent(original.lockDirectory) || !absent(journalPath)) fail('completed cutover retained protocol guards');
  for (const [prefix, directory] of [['staging-deadline:', profile.deadlineControlRoot],
    ['staging-transaction:', profile.sessionControlRoot]]) {
    if (!absent(path.join(directory, hash(Buffer.from(prefix + commandKey))))) fail('original control allocation remains');
  }
  const retainedArchive = path.join(original.appDirectory, 'rollbacks', 'releases', `release-${original.args[1]}.tar.gz`);
  await authority.verifyRetainedReleasePair({ archivePath: retainedArchive, expectedSha256: original.args[1], role: 'completed original cutover' });
  if (authority.readCanonicalShaFile({ file: path.join(original.appDirectory, '.release-sha256'),
    role: 'completed cutover marker' }) !== original.args[1]) fail('completed cutover marker changed');
  verifyRuntime();
  console.log(`ISSUE54_CAPSULE_COMPLETE ${JSON.stringify({ bridgeSha256: original.args[1],
    oldBundleDigest: approval.oldBundleDigest, newBundleDigest: manifest.newBundleDigest })}`);
} catch (error) {
  if (error.recoveryAuthority !== undefined) latestRecoveryAuthority = error.recoveryAuthority;
  const messages = [];
  for (let cause = error; cause; cause = cause.cause) messages.push(cause.message);
  console.error(`ISSUE54_CAPSULE_REFUSED ${JSON.stringify({ phase, messages,
    ...(latestRecoveryAuthority === undefined ? {} : { recoveryAuthority: latestRecoveryAuthority }),
    retry: 'Do not retry blindly. Retain this log and latest recovery authority for review.' })}`);
  process.exitCode = 125;
}
