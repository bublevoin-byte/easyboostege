// Separately authenticated delivery boundary. No default/installed override.
// New boot-scoped allocations NEVER satisfy the frozen original inode pins.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createPinnedMaintenanceAdapter } from './maintenance-adapter.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const bootPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
const keys = ['dev', 'ino', 'birthtimeNs', 'uid', 'gid', 'mode'];
const fail = message => { throw new Error(`post-reboot continuation: ${message}`); };
const exists = file => { try { fs.lstatSync(file); return true; } catch (error) {
  if (error.code !== 'ENOENT') throw error; return false;
} };
function canonical(file) {
  if (typeof file !== 'string' || !path.isAbsolute(file) || path.resolve(file) !== file
      || path.dirname(file) === file || file.includes('\0')) fail('noncanonical path');
  return file;
}
function directory(file) {
  const stat = fs.lstatSync(file, { bigint: true });
  if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== 0n || stat.gid !== 0n
      || ((stat.mode & 0o022n) !== 0n && !(file === '/tmp' && (stat.mode & 0o7777n) === 0o1777n))) {
    fail('unsafe directory');
  }
  return Object.fromEntries(keys.map(key => [key, String(stat[key])]));
}
function ancestors(file) {
  const result = [];
  for (let current = path.dirname(canonical(file));; current = path.dirname(current)) {
    result.push([current, directory(current)]);
    if (current === '/') break;
  }
  return result;
}
function stableRead(file, maximumBytes) {
  const chain = ancestors(file);
  const before = fs.lstatSync(file, { bigint: true });
  if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1n
      || before.uid !== 0n || before.gid !== 0n || before.size < 0n
      || before.size > BigInt(maximumBytes)) fail('unsafe pinned file');
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const opened = fs.fstatSync(fd, { bigint: true });
    for (const key of [...keys, 'size', 'nlink', 'mtimeNs', 'ctimeNs']) {
      if (before[key] !== opened[key]) fail('file changed before read');
    }
    const bytes = Buffer.alloc(Number(before.size));
    for (let offset = 0; offset < bytes.length;) {
      const count = fs.readSync(fd, bytes, offset, bytes.length - offset, offset);
      if (count === 0) fail('file ended before its proven size');
      offset += count;
    }
    const after = fs.lstatSync(file, { bigint: true });
    const final = fs.fstatSync(fd, { bigint: true });
    for (const key of [...keys, 'size', 'nlink', 'mtimeNs', 'ctimeNs']) {
      if (before[key] !== after[key] || before[key] !== final[key]) fail('file changed during read');
    }
    if (!same(chain, ancestors(file))) fail('pinned ancestors changed');
    return { bytes, stat: before };
  } finally { fs.closeSync(fd); }
}
function pinnedFile(pin) {
  if (!pin || !/^[a-f0-9]{64}$/u.test(pin.sha256 ?? '') || !Number.isSafeInteger(pin.bytes)
      || pin.bytes < 0 || pin.bytes > 512 * 1024 * 1024) fail('invalid pinned file');
  const { bytes, stat } = stableRead(pin.path, pin.bytes);
  if (stat.size !== BigInt(pin.bytes)) fail('unsafe pinned file');
  for (const key of ['dev', 'ino', 'uid', 'gid', 'mode', 'nlink']) {
    if (String(stat[key]) !== pin[key]) fail(`persistent file ${key} changed: ${pin.path}`);
  }
  if (hash(bytes) !== pin.sha256) fail('pinned bytes changed');
  return bytes;
}
function privateRecord(file) {
  const { bytes, stat } = stableRead(file, 64 * 1024);
  if ((stat.mode & 0o7777n) !== 0o600n) fail('invalid durable record');
  const parsed = JSON.parse(bytes);
  if (bytes.toString() !== `${JSON.stringify(parsed)}\n`) fail('noncanonical durable record');
  return parsed;
}
function syncDirectory(file) {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_DIRECTORY | fs.constants.O_NOFOLLOW);
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}
function publish(file, bytes) {
  ancestors(file);
  const fd = fs.openSync(file, fs.constants.O_WRONLY | fs.constants.O_CREAT
    | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW, 0o600);
  try { fs.writeFileSync(fd, bytes); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  syncDirectory(path.dirname(file));
}
const record = (file, value) => publish(file, `${JSON.stringify(value)}\n`);
function pinNewFile(file) {
  const { bytes, stat } = stableRead(file, 512 * 1024 * 1024);
  if ((stat.mode & 0o7777n) !== 0o600n) fail('invalid restored file mode');
  return { path: file, ...Object.fromEntries(['dev', 'ino', 'uid', 'gid', 'mode', 'nlink']
    .map(key => [key, String(stat[key])])), bytes: Number(stat.size), sha256: hash(bytes) };
}

export async function createPostRebootContinuation({ profile, approval, transition, helperDirectory,
  originalProfileBytes, originalApprovalBytes }) {
  // Inputs are closure-authenticated capsule bytes, never argv or environment.
  profile = structuredClone(profile); approval = structuredClone(approval); transition = structuredClone(transition);
  const original = profile.continuationProfile;
  if (transition?.protocol !== 'easyboost-post-reboot-cutover-v1'
      || !bootPattern.test(transition.previousBootId ?? '') || !bootPattern.test(transition.currentBootId ?? '')
      || transition.previousBootId === transition.currentBootId
      || !Buffer.isBuffer(originalProfileBytes) || !Buffer.isBuffer(originalApprovalBytes)
      || transition.originalProfileSha256 !== hash(originalProfileBytes)
      || transition.originalApprovalSha256 !== hash(originalApprovalBytes)
      || !same(JSON.parse(originalProfileBytes), profile)
      || !same(JSON.parse(originalApprovalBytes), approval)
      || !Array.isArray(original?.args) || original.args.length !== 9
      || original.args.some(value => typeof value !== 'string')
      || original.args[7] !== 'immutable-archive-v4' || original.args[8] !== approval.oldBundleDigest
      || original.script !== path.join(profile.installRoot, 'generations', approval.oldBundleDigest, 'staging-cutover.sh')) {
    fail('boot-transition or frozen command contract invalid');
  }
  const roots = [profile.deadlineControlRoot, profile.sessionControlRoot];
  const upload = path.dirname(canonical(original.args[0]));
  const volatile = [...roots, upload].map(canonical);
  if (volatile.some(file => !file.startsWith('/tmp/') || file === '/tmp')
      || volatile.some((file, i) => volatile.some((other, j) => i !== j
        && (file === other || file.startsWith(`${other}/`))))) fail('volatile paths overlap or are outside /tmp');
  const maintenance = await import(pathToFileURL(path.join(helperDirectory, 'staging-quiescent-maintenance.js')));
  const typed = await import(pathToFileURL(path.join(helperDirectory, 'staging-cutover-host-lock.js')));
  const runtime = await import(pathToFileURL(path.join(helperDirectory, 'staging-runtime-authority.js')));
  const initial = JSON.parse(pinnedFile(approval.initialOwner));
  const binding = { appDirectory: original.appDirectory, lockDirectory: original.lockDirectory,
    bridgeSha256: original.args[1], legacyMarkerSha256: original.args[2], legacyComposeSha256: original.args[3],
    legacyAppMode: original.args[4], legacyMarkerMode: original.args[5], legacyComposeMode: original.args[6],
    legacyAuthoritySha256: initial.binding?.legacyAuthoritySha256, bundleSha256: original.args[8] };
  const nonce = runtime.readCutoverJournal({ file: approval.journal.path, ...binding });
  const stateDirectory = path.join(path.dirname(original.lockDirectory), `.post-reboot-cutover-${nonce}`);
  if (transition.stateDirectory !== stateDirectory
      || transition.persistentArchive?.path !== path.join(original.appDirectory, 'backups', `.staging-cutover-${nonce}.release.tar.gz`)
      || transition.persistentArchive.sha256 !== original.args[1]
      || transition.persistentArchive.mode !== '33152'
      || approval.journal.path !== path.join(original.appDirectory, '.staging-recovery-required')
      || approval.initialOwner.path !== path.join(original.lockDirectory, 'owner.json')
      || initial.owner?.bootId !== transition.previousBootId) fail('original persistent transition differs');
  const intent = { protocol: 'easyboost-post-reboot-preparation-v1', transitionSha256: hash(Buffer.from(JSON.stringify(transition))),
    previousBootId: transition.previousBootId, currentBootId: transition.currentBootId,
    stateDirectory, volatile, archive: original.args[0], nonce };
  const intentPath = path.join(stateDirectory, 'intent.json');
  const preparedPath = path.join(stateDirectory, 'prepared.json');
  const enteredPath = path.join(stateDirectory, 'entered.json');
  const enteredRecord = { protocol: 'easyboost-post-reboot-entry-v1', intentSha256: hash(Buffer.from(JSON.stringify(intent))) };
  let entered = false;
  const assertBoundary = () => {
    const boot = fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim();
    if (boot !== transition.currentBootId || boot === transition.previousBootId) fail('expected different kernel boot is not current');
    if (maintenance.consumeStagingQuiescentMaintenanceLock({ environment: { ...process.env },
      expectedInstallRoot: profile.installRoot }) === undefined) fail('original live maintenance lease is missing');
  };
  const assertPersistent = ({ completed = false } = {}) => {
    assertBoundary();
    for (const pin of approval.directories) {
      // Exactly these historical volatile allocations are replaced by explicit
      // post-boot evidence. All permanent approval pins retain their identities.
      if (pin.path === '/tmp' || pin.path === upload || (completed && pin.path === original.lockDirectory)) continue;
      const observed = directory(pin.path);
      for (const key of ['dev', 'ino', 'uid', 'gid', 'mode']) {
        if (observed[key] !== pin[key]) fail(`persistent directory changed: ${pin.path}`);
      }
    }
    for (const pin of [approval.current, approval.maintenance, approval.node, approval.nodeManifest,
      ...approval.protectedFiles.filter(pin => pin.path !== original.args[0])]) pinnedFile(pin);
    if (!completed) {
      pinnedFile(approval.journal); pinnedFile(approval.initialOwner); pinnedFile(transition.persistentArchive);
      typed.assertRecoverableStagingCutoverHostLock(binding);
      const claims = fs.readdirSync(original.lockDirectory).sort();
      for (const name of claims) {
        const claim = privateRecord(path.join(original.lockDirectory, name));
        if (claim.owner?.bootId !== transition.previousBootId) fail('mixed historical owner boots');
      }
      typed.assertRecoverableStagingCutoverHostLock(binding);
    }
    assertBoundary();
  };
  const assertPrepared = () => {
    assertBoundary();
    if (!same(privateRecord(intentPath), intent)) fail('durable preparation belongs to another transition');
    if (exists(enteredPath) && !entered) fail('entry was already attempted; retain evidence, do not retry blindly');
    const inventory = ['intent.json', 'prepared.json', 'restored-archive.json', 'allocation-1.json', 'allocation-2.json', 'allocation-3.json',
      ...(entered ? ['entered.json'] : [])].sort();
    if (!same(fs.readdirSync(stateDirectory).sort(), inventory)) fail('foreign or incomplete preparation inventory');
    if (entered && !same(privateRecord(enteredPath), enteredRecord)) fail('durable entry record changed');
    const saved = privateRecord(preparedPath);
    if (saved.protocol !== 'easyboost-post-reboot-prepared-v1' || saved.intentSha256 !== hash(Buffer.from(JSON.stringify(intent)))
        || !same(saved.stateIdentity, directory(stateDirectory)) || saved.stateIdentity.mode !== '16832'
        || !Array.isArray(saved.newDirectories)
        || saved.newDirectories.length !== volatile.length) fail('durable preparation is incomplete or changed');
    for (const [index, pin] of saved.newDirectories.entries()) {
      if (pin.path !== volatile[index] || !same(pin.identity, directory(pin.path)) || pin.identity.mode !== '16832'
          || !same(privateRecord(path.join(stateDirectory, `allocation-${index + 1}.json`)), pin)) fail('new boot-scoped allocation changed');
    }
    if (saved.newArchive?.path !== original.args[0] || saved.newArchive.sha256 !== original.args[1]) fail('restored archive path or bytes differ');
    pinnedFile(saved.newArchive);
    if (!same(privateRecord(path.join(stateDirectory, 'restored-archive.json')), saved.newArchive)
        || !same(fs.readdirSync(upload).sort(), [path.basename(original.args[0])])) fail('foreign restored archive namespace');
    if (!entered && roots.some(root => fs.readdirSync(root).length !== 0)) fail('foreign prepared control namespace');
    assertBoundary();
    return saved;
  };
  const prepare = () => {
    assertPersistent();
    if (exists(stateDirectory)) {
      // A crash before prepared.json is safely refused; no cleanup or inferred ownership.
      assertPrepared();
      return;
    }
    for (const file of volatile) { ancestors(file); if (exists(file)) fail('foreign pre-existing volatile namespace'); }
    ancestors(stateDirectory);
    assertPersistent();
    fs.mkdirSync(stateDirectory, { mode: 0o700 }); syncDirectory(path.dirname(stateDirectory));
    record(intentPath, intent);
    const newDirectories = [];
    for (const file of volatile) {
      assertBoundary();
      fs.mkdirSync(file, { mode: 0o700 }); syncDirectory(path.dirname(file));
      newDirectories.push({ path: file, identity: directory(file) });
      record(path.join(stateDirectory, `allocation-${newDirectories.length}.json`), newDirectories.at(-1));
    }
    const bytes = pinnedFile(transition.persistentArchive);
    assertBoundary(); publish(original.args[0], bytes);
    const newArchive = pinNewFile(original.args[0]);
    if (newArchive.sha256 !== original.args[1]) fail('restored archive digest differs');
    record(path.join(stateDirectory, 'restored-archive.json'), newArchive);
    assertPersistent();
    record(preparedPath, { protocol: 'easyboost-post-reboot-prepared-v1',
      intentSha256: hash(Buffer.from(JSON.stringify(intent))), stateIdentity: directory(stateDirectory), newDirectories, newArchive });
    assertPrepared();
  };
  const base = await createPinnedMaintenanceAdapter({ installRoot: profile.installRoot, helperDirectory,
    deadlineControlRoot: roots[0], sessionControlRoot: roots[1] });
  const continuation = { script: original.script, args: original.args, deadlineControlRoot: roots[0],
    sessionControlRoot: roots[1], appDirectory: original.appDirectory, lockDirectory: original.lockDirectory,
    installRoot: profile.installRoot };
  const allocations = ['staging-deadline:', 'staging-transaction:'].map((prefix, index) =>
    path.join(roots[index], hash(Buffer.from(prefix + original.script + ':' + JSON.stringify(original.args)))));
  return Object.freeze({ assertPersistent, assertPrepared, prepare,
    prepareMaintenance(environment, requestedRoots) {
      assertPrepared();
      if (roots.some(root => fs.readdirSync(root).length !== 0)) fail('foreign controls before maintenance binding');
      const real = base(environment, requestedRoots);
      return Object.freeze({ ...real, assertCutoverContinuation(context) {
        assertPersistent(); assertPrepared(); real.assertHostGuardMaintenance();
        if (!context || Object.keys(context).length !== Object.keys(continuation).length
            || Object.keys(continuation).some(key => !same(context[key], continuation[key]))) fail('changed original command or path');
        if (allocations.some(exists)) fail('new controls still require real recovery');
        if (roots.some(root => fs.readdirSync(root).length !== 0)) fail('foreign controls before original entry');
        assertPrepared(); real.assertHostGuardMaintenance();
        return true;
      } });
    },
    beginEntry() {
      assertPersistent(); assertPrepared();
      record(enteredPath, enteredRecord);
      entered = true;
    },
    complete(result) {
      assertPersistent({ completed: true }); assertPrepared();
      record(path.join(stateDirectory, 'completed.json'), { protocol: 'easyboost-post-reboot-completed-v1', ...result });
    },
  });
}
