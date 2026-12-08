import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import {
  movePosixDirectoryNoReplace,
} from './posix-session-supervisor.js';

export const STAGING_RELEASE_HOST_LOCK_PROTOCOL =
  'easyboost-staging-release-host-lock-v1';
export const STAGING_RELEASE_HOST_LOCK_CAPABILITY_PROTOCOL =
  'easyboost-staging-release-host-lock-capability-v1';
export const STAGING_RELEASE_JOURNAL_PROTOCOL =
  'easyboost-staging-release-journal-v1';
export const STAGING_RELEASE_JOURNAL_CANDIDATE_PREFIX =
  '.staging-recovery-required.release-';
export const STAGING_RELEASE_JOURNAL_CANDIDATE_SUFFIX = '.preparing';

const TRANSACTION_KEY_PROTOCOL = 'easyboost-staging-release-transaction-key-v1';
const NONCE_PROTOCOL = 'easyboost-staging-release-nonce-v1';
const RETIREMENT_PROTOCOL = 'easyboost-staging-release-host-lock-retirement-v1';
const ENTRY_PROTOCOL = 'immutable-archive-v4';
const OWNER_FILE = 'owner.json';
const RETIREMENT_FILE = 'retirement.json';
const PHASES = Object.freeze(['PRE_JOURNAL', 'JOURNALED', 'FINALIZED']);
const OPERATIONS = new Set(['deploy', 'restart', 'rollback']);
const SHA = /^[a-f0-9]{64}$/u;
const START_TIME = /^[1-9][0-9]*$/u;
const BOOT_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;
const SAFE_FAILURE_STEP = /^[^\u0000-\u001f\u007f-\u009f]{1,512}$/u;
const MAX_CHAIN_LENGTH = 32;
const MAX_DIRECTORY_ENTRIES = MAX_CHAIN_LENGTH + 2;
const MAX_RECORD_BYTES = 16 * 1024;
const MAX_CAPABILITY_BYTES = 24 * 1024;
const MAX_PATH_BYTES = 4 * 1024;
const MAX_NAME_BYTES = 255;

function canonicalJson(value) {
  return `${JSON.stringify(value)}\n`;
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function exactKeys(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value)
    && JSON.stringify(Object.keys(value).sort()) === JSON.stringify([...keys].sort());
}

function permissions(identity) {
  return Number(typeof identity.mode === 'bigint'
    ? identity.mode & 0o777n : identity.mode & 0o777);
}

function sameIdentity(left, right) {
  return String(left?.dev) === String(right?.dev)
    && String(left?.ino) === String(right?.ino);
}

function identityRecord(identity) {
  return Object.freeze({ dev: String(identity.dev), ino: String(identity.ino) });
}

function lockError(message, exitCode = 70, code = 'STAGING_RELEASE_HOST_LOCK_INVALID') {
  const error = new Error(message);
  error.code = code;
  error.exitCode = exitCode;
  return error;
}

function locked(lockDirectory) {
  return lockError(`HOST_OPERATION_LOCKED: ${lockDirectory}`, 75, 'HOST_OPERATION_LOCKED');
}

function exactAbsolutePath(value, label) {
  if (typeof value !== 'string' || !path.isAbsolute(value)
      || path.resolve(value) !== value || path.dirname(value) === value
      || Buffer.byteLength(value, 'utf8') > MAX_PATH_BYTES) {
    throw lockError(`${label} is invalid`, 64);
  }
  return value;
}

function normalizeInvocation(operation, suppliedArguments) {
  if (!OPERATIONS.has(operation) || !Array.isArray(suppliedArguments)
      || suppliedArguments.some((value) => typeof value !== 'string'
        || Buffer.byteLength(value, 'utf8') > MAX_PATH_BYTES)) {
    throw lockError('staging release host-lock invocation is invalid', 64);
  }
  const args = Object.freeze([...suppliedArguments]);
  let bundleSha256;
  let entryProtocol = null;
  if (operation === 'deploy') {
    if (args.length !== 4) throw lockError('staging deploy lock arguments are invalid', 64);
    exactAbsolutePath(args[0], 'staging deploy archive path');
    if (!SHA.test(args[1]) || args[2] !== ENTRY_PROTOCOL || !SHA.test(args[3])) {
      throw lockError('staging deploy lock arguments are invalid', 64);
    }
    entryProtocol = ENTRY_PROTOCOL;
    bundleSha256 = args[3];
  } else if (operation === 'rollback') {
    if (args.length !== 3 || !SHA.test(args[0])
        || args[1] !== ENTRY_PROTOCOL || !SHA.test(args[2])) {
      throw lockError('staging rollback lock arguments are invalid', 64);
    }
    entryProtocol = ENTRY_PROTOCOL;
    bundleSha256 = args[2];
  } else {
    if (args.length !== 1 || !SHA.test(args[0])) {
      throw lockError('staging restart lock arguments are invalid', 64);
    }
    bundleSha256 = args[0];
  }
  return Object.freeze({ arguments: args, bundleSha256, entryProtocol, operation });
}

function bindingFromRequest({ appDirectory, arguments: suppliedArguments, operation },
  appDirectoryIdentity) {
  const resolvedApp = exactAbsolutePath(appDirectory, 'staging application directory');
  const invocation = normalizeInvocation(operation, suppliedArguments);
  const appIdentity = exactIdentityRecord(appDirectoryIdentity,
    'staging application directory');
  const journalPath = path.join(resolvedApp, '.staging-recovery-required');
  const keyInput = Object.freeze({
    appDirectory: resolvedApp,
    appDirectoryIdentity: appIdentity,
    arguments: invocation.arguments,
    bundleSha256: invocation.bundleSha256,
    entryProtocol: invocation.entryProtocol,
    journalPath,
    operation: invocation.operation,
    protocol: TRANSACTION_KEY_PROTOCOL,
  });
  const transactionKeySha256 = sha256(canonicalJson(keyInput));
  const nonce = sha256(canonicalJson({
    protocol: NONCE_PROTOCOL,
    transactionKeySha256,
  }));
  return Object.freeze({
    appDirectory: resolvedApp,
    appDirectoryIdentity: appIdentity,
    arguments: invocation.arguments,
    bundleSha256: invocation.bundleSha256,
    entryProtocol: invocation.entryProtocol,
    journalPath,
    nonce,
    operation: invocation.operation,
    transactionKeySha256,
  });
}

function exactBinding(value) {
  if (!exactKeys(value, [
    'appDirectory', 'appDirectoryIdentity', 'arguments', 'bundleSha256',
    'entryProtocol', 'journalPath', 'nonce', 'operation', 'transactionKeySha256',
  ])) {
    throw lockError('staging release host-lock binding is invalid');
  }
  const expected = bindingFromRequest({
    appDirectory: value.appDirectory,
    arguments: value.arguments,
    operation: value.operation,
  }, value.appDirectoryIdentity);
  if (canonicalJson(expected) !== canonicalJson(value)) {
    throw lockError('staging release host-lock binding is not canonical');
  }
  return expected;
}

function sameBinding(left, right) {
  return canonicalJson(left) === canonicalJson(right);
}

function readLinuxBootId(filesystem = fs) {
  const value = filesystem.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim();
  if (!BOOT_ID.test(value)) throw lockError('Linux boot identity is invalid');
  return value;
}

function readLinuxProcessStat(processId, filesystem = fs) {
  const value = filesystem.readFileSync(`/proc/${processId}/stat`, 'utf8');
  const commandEnd = value.lastIndexOf(')');
  const firstSpace = value.indexOf(' ');
  if (commandEnd < firstSpace || firstSpace < 1) {
    throw lockError('Linux process identity is invalid');
  }
  const parsedPid = Number(value.slice(0, firstSpace));
  const fields = value.slice(commandEnd + 1).trim().split(/\s+/u);
  const parentPid = Number(fields[1]);
  const startTime = fields[19];
  if (parsedPid !== processId || !Number.isSafeInteger(parentPid) || parentPid < 0
      || !START_TIME.test(startTime ?? '')) {
    throw lockError('Linux process identity is invalid');
  }
  return Object.freeze({ parentPid, startTime });
}

function exactOwner(value) {
  if (!exactKeys(value, ['bootId', 'pid', 'startTime', 'userId'])
      || !BOOT_ID.test(value.bootId ?? '')
      || !Number.isSafeInteger(value.pid) || value.pid < 1
      || !START_TIME.test(value.startTime ?? '')
      || !/^(?:0|[1-9][0-9]*)$/u.test(value.userId ?? '')) {
    throw lockError('staging release host-lock owner identity is invalid');
  }
  return Object.freeze({
    bootId: value.bootId,
    pid: value.pid,
    startTime: value.startTime,
    userId: value.userId,
  });
}

function captureOwner({ filesystem, ownerPid, readBootId, readProcessStat, userId }) {
  if (!Number.isSafeInteger(ownerPid) || ownerPid < 1
      || !Number.isSafeInteger(userId) || userId < 0) {
    throw lockError('staging release host-lock caller identity is invalid', 64);
  }
  const visited = new Set();
  let currentPid = process.pid;
  for (let depth = 0; depth < 32; depth += 1) {
    if (!Number.isSafeInteger(currentPid) || currentPid < 1 || visited.has(currentPid)) break;
    visited.add(currentPid);
    const processPath = `/proc/${currentPid}`;
    const before = filesystem.lstatSync(processPath, { bigint: true });
    if (!before.isDirectory() || String(before.uid) !== String(userId)) {
      throw lockError('staging release host-lock caller ancestry is not owned');
    }
    const snapshot = readProcessStat(currentPid, filesystem);
    const after = filesystem.lstatSync(processPath, { bigint: true });
    const confirmed = readProcessStat(currentPid, filesystem);
    if (!sameIdentity(before, after) || String(after.uid) !== String(userId)
        || snapshot.parentPid !== confirmed.parentPid
        || snapshot.startTime !== confirmed.startTime) {
      throw lockError('staging release host-lock caller ancestry changed');
    }
    if (currentPid === ownerPid) {
      const bootId = readBootId(filesystem);
      if (readBootId(filesystem) !== bootId) {
        throw lockError('staging release host-lock boot identity changed');
      }
      return exactOwner({
        bootId,
        pid: ownerPid,
        startTime: snapshot.startTime,
        userId: String(userId),
      });
    }
    currentPid = snapshot.parentPid;
  }
  throw lockError('staging release host-lock owner is not a bounded caller ancestor');
}

function sameOwner(left, right) {
  return left.bootId === right.bootId && left.pid === right.pid
    && left.startTime === right.startTime && left.userId === right.userId;
}

function ownerState(owner, { filesystem, readBootId, readProcessStat }) {
  if (readBootId(filesystem) !== owner.bootId) return 'dead';
  let processDirectory;
  try {
    processDirectory = filesystem.lstatSync(`/proc/${owner.pid}`, { bigint: true });
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ESRCH') return 'dead';
    throw lockError('staging release host-lock owner liveness is unknown');
  }
  if (!processDirectory.isDirectory() || processDirectory.isSymbolicLink()
      || String(processDirectory.uid) !== owner.userId) {
    throw lockError('staging release host-lock owner process path is unsafe');
  }
  try {
    const before = readProcessStat(owner.pid, filesystem);
    const after = readProcessStat(owner.pid, filesystem);
    if (before.parentPid !== after.parentPid || before.startTime !== after.startTime) {
      throw lockError('staging release host-lock owner identity changed');
    }
    return before.startTime === owner.startTime ? 'live' : 'dead';
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ESRCH') return 'dead';
    throw error;
  }
}

function safeDirectory(directory, {
  expectedIdentity,
  expectedMode,
  filesystem,
  userId,
} = {}) {
  const before = filesystem.lstatSync(directory, { bigint: true });
  if (!before.isDirectory() || before.isSymbolicLink()
      || String(before.uid) !== String(userId)
      || (expectedMode !== undefined && permissions(before) !== expectedMode)
      || (expectedIdentity && !sameIdentity(before, expectedIdentity))) {
    throw lockError('staging release host-lock directory identity is unsafe');
  }
  const descriptor = filesystem.openSync(directory,
    filesystem.constants.O_RDONLY | filesystem.constants.O_DIRECTORY
      | filesystem.constants.O_NOFOLLOW);
  try {
    const opened = filesystem.fstatSync(descriptor, { bigint: true });
    const after = filesystem.lstatSync(directory, { bigint: true });
    if (!sameIdentity(before, opened) || !sameIdentity(opened, after)) {
      throw lockError('staging release host-lock directory changed while opening');
    }
  } finally {
    filesystem.closeSync(descriptor);
  }
  return before;
}

function boundedDirectoryNames(directory, expectedIdentity, options, maximumEntries) {
  const {
    descriptorDirectoryPath,
    filesystem,
    userId,
  } = options;
  const before = safeDirectory(directory, {
    expectedIdentity,
    expectedMode: 0o700,
    filesystem,
    userId,
  });
  const descriptor = filesystem.openSync(directory,
    filesystem.constants.O_RDONLY | filesystem.constants.O_DIRECTORY
      | filesystem.constants.O_NOFOLLOW);
  const names = [];
  try {
    const opened = filesystem.fstatSync(descriptor, { bigint: true });
    if (!sameIdentity(before, opened)) {
      throw lockError('staging release host-lock inventory directory changed while opening');
    }
    const iterator = filesystem.opendirSync(descriptorDirectoryPath(descriptor, directory));
    try {
      for (;;) {
        const entry = iterator.readSync();
        if (entry === null) break;
        if (names.length >= maximumEntries) {
          throw lockError('staging release host-lock inventory exceeds its bound');
        }
        const nameBytes = Buffer.byteLength(entry.name, 'utf8');
        if (nameBytes < 1 || nameBytes > MAX_NAME_BYTES
            || /[\u0000-\u001f\u007f-\u009f]/u.test(entry.name)) {
          throw lockError('staging release host-lock inventory name is unsafe');
        }
        names.push(entry.name);
      }
    } finally {
      iterator.closeSync();
    }
    const openedAfter = filesystem.fstatSync(descriptor, { bigint: true });
    const pathAfter = filesystem.lstatSync(directory, { bigint: true });
    if (!sameIdentity(before, openedAfter) || !sameIdentity(before, pathAfter)) {
      throw lockError('staging release host-lock inventory directory changed while reading');
    }
  } finally {
    filesystem.closeSync(descriptor);
  }
  return names.sort();
}

function safeParent(lockDirectory, options) {
  const identity = safeDirectory(path.dirname(lockDirectory), options);
  if ((permissions(identity) & 0o022) !== 0) {
    throw lockError('staging release host-lock parent is writable by another principal');
  }
  return identity;
}

function syncDirectory(directory, filesystem = fs) {
  const descriptor = filesystem.openSync(directory,
    filesystem.constants.O_RDONLY | filesystem.constants.O_DIRECTORY
      | filesystem.constants.O_NOFOLLOW);
  try {
    filesystem.fsyncSync(descriptor);
  } finally {
    filesystem.closeSync(descriptor);
  }
}

function assertParentUnchanged(lockDirectory, expected, options) {
  if (!sameIdentity(safeParent(lockDirectory, options), expected)) {
    throw lockError('staging release host-lock parent changed');
  }
}

function assertAppDirectoryUnchanged(binding, options) {
  safeDirectory(binding.appDirectory, {
    expectedIdentity: binding.appDirectoryIdentity,
    expectedMode: 0o700,
    filesystem: options.filesystem,
    userId: options.userId,
  });
}

function safeRecordFile(file, {
  allowedLinks,
  expectedIdentity,
  filesystem,
  userId,
}) {
  const before = filesystem.lstatSync(file, { bigint: true });
  if (!before.isFile() || before.isSymbolicLink()
      || String(before.uid) !== String(userId) || permissions(before) !== 0o600
      || !allowedLinks.includes(Number(before.nlink))
      || (expectedIdentity && !sameIdentity(before, expectedIdentity))
      || before.size < 1n || before.size > BigInt(MAX_RECORD_BYTES)) {
    throw lockError('staging release host-lock record identity is unsafe');
  }
  const descriptor = filesystem.openSync(file,
    filesystem.constants.O_RDONLY | filesystem.constants.O_NOFOLLOW);
  let bytes;
  try {
    const opened = filesystem.fstatSync(descriptor, { bigint: true });
    if (!sameIdentity(before, opened)) {
      throw lockError('staging release host-lock record changed while opening');
    }
    bytes = filesystem.readFileSync(descriptor);
    const afterRead = filesystem.fstatSync(descriptor, { bigint: true });
    if (!sameIdentity(opened, afterRead) || BigInt(bytes.length) !== opened.size) {
      throw lockError('staging release host-lock record changed while reading');
    }
  } finally {
    filesystem.closeSync(descriptor);
  }
  const after = filesystem.lstatSync(file, { bigint: true });
  if (!sameIdentity(before, after) || !allowedLinks.includes(Number(after.nlink))) {
    throw lockError('staging release host-lock record path changed');
  }
  return Object.freeze({ bytes, identity: after });
}

function writeRecordFile(file, bytes, { filesystem, userId }) {
  const descriptor = filesystem.openSync(file,
    filesystem.constants.O_WRONLY | filesystem.constants.O_CREAT
      | filesystem.constants.O_EXCL | filesystem.constants.O_NOFOLLOW,
    0o600);
  let identity;
  try {
    filesystem.writeFileSync(descriptor, bytes);
    filesystem.fchmodSync(descriptor, 0o600);
    filesystem.fsyncSync(descriptor);
    identity = filesystem.fstatSync(descriptor, { bigint: true });
  } finally {
    filesystem.closeSync(descriptor);
  }
  const current = safeRecordFile(file, {
    allowedLinks: [1], expectedIdentity: identity, filesystem, userId,
  });
  if (!current.bytes.equals(bytes)) {
    throw lockError('staging release host-lock record bytes changed after publication');
  }
  return current.identity;
}

function exactIdentityRecord(value, label) {
  if (!exactKeys(value, ['dev', 'ino'])
      || !/^(?:0|[1-9][0-9]*)$/u.test(value.dev ?? '')
      || !/^(?:0|[1-9][0-9]*)$/u.test(value.ino ?? '')) {
    throw lockError(`${label} identity is invalid`);
  }
  return Object.freeze({ dev: value.dev, ino: value.ino });
}

function exactJournalAuthority(value) {
  if (!exactKeys(value, ['identity', 'sha256', 'size'])
      || !SHA.test(value.sha256 ?? '')
      || !Number.isSafeInteger(value.size) || value.size < 1
      || value.size > MAX_RECORD_BYTES) {
    throw lockError('staging release journal authority is invalid');
  }
  return Object.freeze({
    identity: exactIdentityRecord(value.identity, 'staging release journal'),
    sha256: value.sha256,
    size: value.size,
  });
}

function journalDocument(binding, { failure = null, state = 'IN_PROGRESS' } = {}) {
  const exact = exactBinding(binding);
  if (!['IN_PROGRESS', 'RECOVERY_REQUIRED'].includes(state)
      || (state === 'IN_PROGRESS' && failure !== null)) {
    throw lockError('staging release journal state is invalid', 64);
  }
  let normalizedFailure = null;
  if (state === 'RECOVERY_REQUIRED') {
    if (!exactKeys(failure, ['primaryStatus', 'recoveryStatus', 'step'])
        || !Number.isSafeInteger(failure.primaryStatus) || failure.primaryStatus < 0
        || failure.primaryStatus > 255
        || !Number.isSafeInteger(failure.recoveryStatus) || failure.recoveryStatus < 0
        || failure.recoveryStatus > 255
        || !SAFE_FAILURE_STEP.test(failure.step ?? '')) {
      throw lockError('staging release journal failure is invalid', 64);
    }
    normalizedFailure = Object.freeze({
      primaryStatus: failure.primaryStatus,
      recoveryStatus: failure.recoveryStatus,
      step: failure.step,
    });
  }
  return Object.freeze({
    binding: exact,
    failure: normalizedFailure,
    protocol: STAGING_RELEASE_JOURNAL_PROTOCOL,
    state,
  });
}

function exactJournalDocument(value, expectedBinding) {
  if (!exactKeys(value, ['binding', 'failure', 'protocol', 'state'])
      || value.protocol !== STAGING_RELEASE_JOURNAL_PROTOCOL) {
    throw lockError('staging release journal is invalid');
  }
  const normalized = journalDocument(value.binding, {
    failure: value.failure,
    state: value.state,
  });
  if (!sameBinding(normalized.binding, expectedBinding)
      || canonicalJson(normalized) !== canonicalJson(value)) {
    throw lockError('staging release journal belongs to another transaction');
  }
  return normalized;
}

function descriptorChildPath(descriptor, name, options) {
  return options.descriptorChildPath(descriptor, name);
}

function inspectJournal(binding, options) {
  const { filesystem, userId } = options;
  const rootBefore = safeDirectory(binding.appDirectory, {
    expectedIdentity: binding.appDirectoryIdentity,
    expectedMode: 0o700,
    filesystem,
    userId,
  });
  const descriptor = filesystem.openSync(binding.appDirectory,
    filesystem.constants.O_RDONLY | filesystem.constants.O_DIRECTORY
      | filesystem.constants.O_NOFOLLOW);
  try {
    const openedRoot = filesystem.fstatSync(descriptor, { bigint: true });
    if (!sameIdentity(rootBefore, openedRoot)) {
      throw lockError('staging application directory changed while binding its journal');
    }
    const final = descriptorChildPath(descriptor, '.staging-recovery-required', options);
    const candidate = descriptorChildPath(descriptor, journalCandidateName(binding), options);
    const finalExists = pathExists(final, filesystem);
    const candidateExists = pathExists(candidate, filesystem);
    const reproveRoot = () => {
      const rootAfter = filesystem.lstatSync(binding.appDirectory, { bigint: true });
      const openedAfter = filesystem.fstatSync(descriptor, { bigint: true });
      if (!sameIdentity(rootBefore, rootAfter) || !sameIdentity(rootBefore, openedAfter)) {
        throw lockError('staging application directory changed during journal inspection');
      }
    };
    if (!finalExists && !candidateExists) {
      reproveRoot();
      return Object.freeze({ state: 'absent' });
    }
    if (!finalExists) {
      const expected = Buffer.from(canonicalJson(journalDocument(binding, {
        state: 'IN_PROGRESS',
      })));
      const partial = safeJournalFile(candidate, {
        allowedLinks: [1],
        filesystem,
        maximumBytes: expected.length,
        minimumBytes: 0,
        openFlags: filesystem.constants.O_RDONLY,
        userId,
      });
      if (!exactPrefix(partial.bytes, expected)) {
        throw lockError('staging release journal candidate is not an exact IN_PROGRESS prefix');
      }
      reproveRoot();
      return Object.freeze({
        candidateAuthority: journalAuthority(partial),
        state: 'publishing',
      });
    }
    const allowedLinks = candidateExists ? [2] : [1];
    const published = safeJournalFile(final, {
      allowedLinks,
      filesystem,
      maximumBytes: MAX_RECORD_BYTES,
      minimumBytes: 1,
      openFlags: filesystem.constants.O_RDONLY,
      userId,
    });
    const document = exactJournalBytes(published.bytes, binding);
    if (candidateExists) {
      const partial = safeJournalFile(candidate, {
        allowedLinks: [2],
        filesystem,
        maximumBytes: published.bytes.length,
        minimumBytes: published.bytes.length,
        openFlags: filesystem.constants.O_RDONLY,
        userId,
      });
      if (!sameIdentity(published.identity, partial.identity)
          || !published.bytes.equals(partial.bytes)) {
        throw lockError('staging release journal publishing pair is not exact');
      }
    }
    reproveRoot();
    return Object.freeze({
      authority: journalAuthority(published),
      document,
      state: candidateExists ? 'publishing' : 'present',
    });
  } finally {
    filesystem.closeSync(descriptor);
  }
}

function journalCandidateName(binding) {
  const exact = exactBinding(binding);
  return `${STAGING_RELEASE_JOURNAL_CANDIDATE_PREFIX}${exact.nonce}`
    + STAGING_RELEASE_JOURNAL_CANDIDATE_SUFFIX;
}

function safeJournalFile(file, {
  allowedLinks,
  expectedIdentity,
  maximumBytes,
  minimumBytes,
  openFlags,
  filesystem,
  userId,
}) {
  const before = filesystem.lstatSync(file, { bigint: true });
  if (!before.isFile() || before.isSymbolicLink()
      || String(before.uid) !== String(userId) || permissions(before) !== 0o600
      || !allowedLinks.includes(Number(before.nlink))
      || (expectedIdentity && !sameIdentity(before, expectedIdentity))
      || before.size < BigInt(minimumBytes) || before.size > BigInt(maximumBytes)) {
    throw lockError('staging release journal file identity is unsafe');
  }
  const descriptor = filesystem.openSync(file,
    openFlags | filesystem.constants.O_NOFOLLOW | filesystem.constants.O_NONBLOCK);
  let bytes;
  let opened;
  try {
    opened = filesystem.fstatSync(descriptor, { bigint: true });
    if (!opened.isFile() || !sameIdentity(before, opened)
        || String(opened.uid) !== String(userId) || permissions(opened) !== 0o600
        || !allowedLinks.includes(Number(opened.nlink))) {
      throw lockError('staging release journal file changed while opening');
    }
    bytes = filesystem.readFileSync(descriptor);
    const afterRead = filesystem.fstatSync(descriptor, { bigint: true });
    if (!sameIdentity(opened, afterRead) || afterRead.size !== BigInt(bytes.length)
        || !allowedLinks.includes(Number(afterRead.nlink))) {
      throw lockError('staging release journal file changed while reading');
    }
  } finally {
    filesystem.closeSync(descriptor);
  }
  const after = filesystem.lstatSync(file, { bigint: true });
  if (!sameIdentity(opened, after) || !allowedLinks.includes(Number(after.nlink))) {
    throw lockError('staging release journal file path changed');
  }
  return Object.freeze({ bytes, identity: after });
}

function journalAuthority(stable) {
  return Object.freeze({
    identity: identityRecord(stable.identity),
    sha256: sha256(stable.bytes),
    size: stable.bytes.length,
  });
}

function exactJournalBytes(bytes, binding) {
  let parsed;
  try {
    parsed = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw lockError('staging release journal is not JSON');
  }
  const document = exactJournalDocument(parsed, binding);
  if (!bytes.equals(Buffer.from(canonicalJson(document)))) {
    throw lockError('staging release journal is not canonical');
  }
  return document;
}

function openBoundAppRoot(binding, options) {
  const { filesystem, userId } = options;
  const before = safeDirectory(binding.appDirectory, {
    expectedIdentity: binding.appDirectoryIdentity,
    expectedMode: 0o700,
    filesystem,
    userId,
  });
  const descriptor = filesystem.openSync(binding.appDirectory,
    filesystem.constants.O_RDONLY | filesystem.constants.O_DIRECTORY
      | filesystem.constants.O_NOFOLLOW);
  try {
    const opened = filesystem.fstatSync(descriptor, { bigint: true });
    const pathAfter = filesystem.lstatSync(binding.appDirectory, { bigint: true });
    if (!sameIdentity(before, opened) || !sameIdentity(opened, pathAfter)) {
      throw lockError('staging application directory changed while opening journal root');
    }
    return Object.freeze({ descriptor, identity: opened });
  } catch (error) {
    filesystem.closeSync(descriptor);
    throw error;
  }
}

function assertBoundAppRoot(binding, root, options) {
  const { filesystem } = options;
  const opened = filesystem.fstatSync(root.descriptor, { bigint: true });
  const current = filesystem.lstatSync(binding.appDirectory, { bigint: true });
  if (!sameIdentity(root.identity, opened) || !sameIdentity(root.identity, current)) {
    throw lockError('staging application directory changed during journal operation');
  }
}

function closeBoundAppRoot(binding, root, options) {
  try {
    assertBoundAppRoot(binding, root, options);
  } finally {
    options.filesystem.closeSync(root.descriptor);
  }
}

function anchoredJournalPaths(binding, root, options) {
  return Object.freeze({
    candidate: descriptorChildPath(root.descriptor, journalCandidateName(binding), options),
    final: descriptorChildPath(root.descriptor, '.staging-recovery-required', options),
  });
}

function journalCandidateState(binding, options) {
  const root = openBoundAppRoot(binding, options);
  try {
    const candidate = descriptorChildPath(root.descriptor,
      journalCandidateName(binding), options);
    const state = pathExists(candidate, options.filesystem) ? 'present' : 'absent';
    assertBoundAppRoot(binding, root, options);
    return state;
  } finally {
    closeBoundAppRoot(binding, root, options);
  }
}

function exactPrefix(bytes, expected) {
  return bytes.length <= expected.length
    && bytes.equals(expected.subarray(0, bytes.length));
}

function appendJournalCandidate(candidate, expected, root, options) {
  const { afterPhase, filesystem, userId } = options;
  let descriptor;
  let created = false;
  let before;
  try {
    try {
      descriptor = filesystem.openSync(candidate,
        filesystem.constants.O_RDWR | filesystem.constants.O_CREAT
          | filesystem.constants.O_EXCL | filesystem.constants.O_NOFOLLOW
          | filesystem.constants.O_NONBLOCK,
        0o600);
      created = true;
      filesystem.fchmodSync(descriptor, 0o600);
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      before = filesystem.lstatSync(candidate, { bigint: true });
      if (!before.isFile() || before.isSymbolicLink()
          || String(before.uid) !== String(userId) || permissions(before) !== 0o600
          || Number(before.nlink) !== 1 || before.size > BigInt(expected.length)) {
        throw lockError('staging release journal candidate identity is unsafe');
      }
      descriptor = filesystem.openSync(candidate,
        filesystem.constants.O_RDWR | filesystem.constants.O_NOFOLLOW
          | filesystem.constants.O_NONBLOCK);
    }
    const opened = filesystem.fstatSync(descriptor, { bigint: true });
    const pathAfterOpen = filesystem.lstatSync(candidate, { bigint: true });
    if (!opened.isFile() || String(opened.uid) !== String(userId)
        || permissions(opened) !== 0o600 || Number(opened.nlink) !== 1
        || !sameIdentity(opened, pathAfterOpen)
        || (before && !sameIdentity(before, opened))
        || opened.size > BigInt(expected.length)) {
      throw lockError('staging release journal candidate changed while opening');
    }
    if (created) {
      filesystem.fsyncSync(root.descriptor);
      afterPhase('after-journal-candidate-create', Object.freeze({ candidate }));
    }
    const prefix = Buffer.alloc(Number(opened.size));
    let readOffset = 0;
    while (readOffset < prefix.length) {
      const received = filesystem.readSync(descriptor, prefix, readOffset,
        prefix.length - readOffset, readOffset);
      if (!Number.isSafeInteger(received) || received < 1) {
        throw lockError('staging release journal candidate prefix read made no progress');
      }
      readOffset += received;
    }
    if (!exactPrefix(prefix, expected)) {
      throw lockError('staging release journal candidate is not an exact prefix');
    }
    let offset = prefix.length;
    while (offset < expected.length) {
      const written = filesystem.writeSync(descriptor, expected, offset,
        expected.length - offset, offset);
      if (!Number.isSafeInteger(written) || written < 1
          || written > expected.length - offset) {
        throw lockError('staging release journal candidate append made invalid progress');
      }
      offset += written;
    }
    if (offset > prefix.length) {
      afterPhase('after-journal-candidate-append', Object.freeze({ candidate }));
    }
    filesystem.fsyncSync(descriptor);
    afterPhase('after-journal-candidate-fsync', Object.freeze({ candidate }));
    const completed = filesystem.fstatSync(descriptor, { bigint: true });
    const pathAfter = filesystem.lstatSync(candidate, { bigint: true });
    if (!sameIdentity(opened, completed) || !sameIdentity(opened, pathAfter)
        || completed.size !== BigInt(expected.length) || Number(completed.nlink) !== 1) {
      throw lockError('staging release journal candidate changed during completion');
    }
    const proof = Buffer.alloc(expected.length);
    let proofOffset = 0;
    while (proofOffset < proof.length) {
      const received = filesystem.readSync(descriptor, proof, proofOffset,
        proof.length - proofOffset, proofOffset);
      if (!Number.isSafeInteger(received) || received < 1) {
        throw lockError('staging release journal candidate proof made no progress');
      }
      proofOffset += received;
    }
    if (!proof.equals(expected)) {
      throw lockError('staging release journal candidate changed after append');
    }
    return Object.freeze({ bytes: proof, identity: pathAfter });
  } finally {
    if (descriptor !== undefined) filesystem.closeSync(descriptor);
  }
}

function exactRecord(value) {
  if (!exactKeys(value, [
    'action', 'binding', 'journalAuthority', 'owner', 'phase',
    'predecessorSha256', 'protocol', 'publicationSource',
  ]) || value.protocol !== STAGING_RELEASE_HOST_LOCK_PROTOCOL
      || !['ADOPT', 'ADVANCE', 'INITIAL'].includes(value.action)
      || !PHASES.includes(value.phase)
      || (value.action === 'INITIAL') !== (value.predecessorSha256 === null)
      || (value.action === 'INITIAL') !== (value.publicationSource === null)
      || (value.action !== 'INITIAL' && !SHA.test(value.predecessorSha256 ?? ''))
      || (value.action !== 'INITIAL'
        && (typeof value.publicationSource !== 'string'
          || !path.isAbsolute(value.publicationSource)
          || path.resolve(value.publicationSource) !== value.publicationSource
          || path.basename(value.publicationSource) !== 'claim.json'
          || Buffer.byteLength(value.publicationSource, 'utf8') > MAX_PATH_BYTES))
      || (value.phase === 'PRE_JOURNAL') !== (value.journalAuthority === null)) {
    throw lockError('staging release host-lock record is invalid');
  }
  return Object.freeze({
    action: value.action,
    binding: exactBinding(value.binding),
    journalAuthority: value.journalAuthority === null
      ? null : exactJournalAuthority(value.journalAuthority),
    owner: exactOwner(value.owner),
    phase: value.phase,
    predecessorSha256: value.predecessorSha256,
    protocol: STAGING_RELEASE_HOST_LOCK_PROTOCOL,
    publicationSource: value.publicationSource,
  });
}

function recordBytes(record) {
  const bytes = Buffer.from(canonicalJson(exactRecord(record)));
  if (bytes.length > MAX_RECORD_BYTES) {
    throw lockError('staging release host-lock record exceeds its byte bound', 64);
  }
  return bytes;
}

function readRecord(file, options, allowedLinks = [1, 2]) {
  const stable = safeRecordFile(file, { ...options, allowedLinks });
  let parsed;
  try {
    parsed = JSON.parse(stable.bytes.toString('utf8'));
  } catch {
    throw lockError('staging release host-lock record is not JSON');
  }
  const record = exactRecord(parsed);
  if (!stable.bytes.equals(recordBytes(record))) {
    throw lockError('staging release host-lock record is not canonical');
  }
  return Object.freeze({
    bytes: stable.bytes,
    identity: stable.identity,
    record,
    sha256: sha256(stable.bytes),
  });
}

function initialCandidateDirectory(lockDirectory) {
  return `${lockDirectory}.preparing`;
}

function claimCandidateDirectory(lockDirectory, predecessorSha256) {
  return `${lockDirectory}.claim-${predecessorSha256}.preparing`;
}

function retirementDirectory(lockDirectory) {
  return `${lockDirectory}.retiring`;
}

function retirementAuthorityPath(lockDirectory) {
  return `${lockDirectory}.retirement-authority`;
}

function claimSource(lockDirectory, predecessorSha256) {
  return path.join(claimCandidateDirectory(lockDirectory, predecessorSha256), 'claim.json');
}

function validTransition(previous, next) {
  if (!sameBinding(previous.record.binding, next.record.binding)
      || next.record.predecessorSha256 !== previous.sha256) return false;
  if (next.record.action === 'ADOPT') {
    if (next.record.phase === previous.record.phase) {
      return sameJournalAuthority(next.record.journalAuthority,
        previous.record.journalAuthority);
    }
    return previous.record.phase === 'PRE_JOURNAL'
      && next.record.phase === 'JOURNALED';
  }
  if (next.record.action !== 'ADVANCE'
      || !sameOwner(previous.record.owner, next.record.owner)) return false;
  return (previous.record.phase === 'PRE_JOURNAL' && next.record.phase === 'JOURNALED')
    || (previous.record.phase === 'JOURNALED' && next.record.phase === 'FINALIZED');
}

function settleClaimPublication(lockDirectory, claim, options) {
  const { filesystem, userId } = options;
  const expectedSource = claimSource(lockDirectory, claim.record.predecessorSha256);
  if (claim.record.publicationSource !== expectedSource) {
    throw lockError('staging release host-lock claim source is invalid');
  }
  const sourceDirectory = path.dirname(expectedSource);
  let sourceIdentity;
  try {
    sourceIdentity = filesystem.lstatSync(expectedSource, { bigint: true });
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  if (sourceIdentity !== undefined) {
    safeDirectory(sourceDirectory, { expectedMode: 0o700, filesystem, userId });
    if (!sameIdentity(sourceIdentity, claim.identity) || Number(claim.identity.nlink) !== 2) {
      throw lockError('staging release host-lock claim source changed');
    }
    syncDirectory(lockDirectory, filesystem);
    filesystem.unlinkSync(expectedSource);
    syncDirectory(sourceDirectory, filesystem);
  } else if (Number(claim.identity.nlink) !== 1) {
    throw lockError('staging release host-lock claim link authority is incomplete');
  }
  let candidate;
  try {
    candidate = safeDirectory(sourceDirectory, {
      expectedMode: 0o700, filesystem, userId,
    });
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  if (candidate !== undefined) {
    if (boundedDirectoryNames(sourceDirectory, candidate, options, 1).length !== 0) {
      throw lockError('staging release host-lock claim candidate contains foreign state');
    }
    filesystem.rmdirSync(sourceDirectory);
    syncDirectory(path.dirname(lockDirectory), filesystem);
  }
  const settled = safeRecordFile(claim.file, {
    allowedLinks: [1], expectedIdentity: claim.identity, filesystem, userId,
  });
  if (!settled.bytes.equals(claim.bytes)) {
    throw lockError('staging release host-lock claim changed while settling');
  }
  return Object.freeze({ ...claim, identity: settled.identity });
}

function readChain(lockDirectory, expectedBinding, options, {
  allowRetirement = false,
  publicationLockDirectory = lockDirectory,
} = {}) {
  const { filesystem, userId } = options;
  const directoryIdentity = safeDirectory(lockDirectory, {
    expectedMode: 0o700, filesystem, userId,
  });
  const claims = [];
  let current = readRecord(path.join(lockDirectory, OWNER_FILE), options, [1]);
  if (current.record.action !== 'INITIAL' || current.record.phase !== 'PRE_JOURNAL'
      || (expectedBinding && !sameBinding(current.record.binding, expectedBinding))) {
    throw lockError('staging release host-lock belongs to another transaction');
  }
  current = Object.freeze({ ...current, file: path.join(lockDirectory, OWNER_FILE) });
  claims.push(current);
  for (let index = 1; index < MAX_CHAIN_LENGTH; index += 1) {
    const nextFile = path.join(lockDirectory, `claim-${current.sha256}.json`);
    let exists = true;
    try {
      filesystem.lstatSync(nextFile);
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
      exists = false;
    }
    if (!exists) break;
    let next = readRecord(nextFile, options);
    next = Object.freeze({ ...next, file: nextFile });
    if (!validTransition(current, next)) {
      throw lockError('staging release host-lock claim chain is invalid');
    }
    next = settleClaimPublication(publicationLockDirectory, next, options);
    claims.push(next);
    current = next;
  }
  const actualNames = boundedDirectoryNames(lockDirectory, directoryIdentity, options,
    MAX_DIRECTORY_ENTRIES);
  const expectedNames = claims.map((claim) => path.basename(claim.file));
  if (allowRetirement && actualNames.includes(RETIREMENT_FILE)) {
    expectedNames.push(RETIREMENT_FILE);
  }
  expectedNames.sort();
  if (claims.length === MAX_CHAIN_LENGTH) {
    const overflow = path.join(lockDirectory, `claim-${current.sha256}.json`);
    if (pathExists(overflow, filesystem)) {
      throw lockError('staging release host-lock claim chain exceeds its bound');
    }
  }
  if (JSON.stringify(actualNames) !== JSON.stringify(expectedNames)) {
    throw lockError('staging release host-lock contains foreign or excessive state');
  }
  const after = safeDirectory(lockDirectory, {
    expectedIdentity: directoryIdentity, expectedMode: 0o700, filesystem, userId,
  });
  return Object.freeze({ claims: Object.freeze(claims), current, directoryIdentity: after });
}

function exactCapability(value) {
  if (!exactKeys(value, [
    'binding', 'claimIdentity', 'claimPath', 'claimSha256', 'directoryIdentity',
    'journalAuthority', 'lockDirectory', 'owner', 'phase', 'protocol',
  ]) || value.protocol !== STAGING_RELEASE_HOST_LOCK_CAPABILITY_PROTOCOL
      || !SHA.test(value.claimSha256 ?? '') || !PHASES.includes(value.phase)
      || typeof value.claimPath !== 'string' || !path.isAbsolute(value.claimPath)
      || path.resolve(value.claimPath) !== value.claimPath) {
    throw lockError('staging release host-lock capability is invalid', 64);
  }
  const binding = exactBinding(value.binding);
  const lockDirectory = exactAbsolutePath(value.lockDirectory,
    'staging release host-lock capability path');
  if (path.dirname(value.claimPath) !== lockDirectory
      || (path.basename(value.claimPath) !== OWNER_FILE
        && !/^claim-[a-f0-9]{64}\.json$/u.test(path.basename(value.claimPath)))
      || (value.phase === 'PRE_JOURNAL') !== (value.journalAuthority === null)) {
    throw lockError('staging release host-lock capability path is invalid', 64);
  }
  return Object.freeze({
    binding,
    claimIdentity: exactIdentityRecord(value.claimIdentity, 'staging release claim'),
    claimPath: value.claimPath,
    claimSha256: value.claimSha256,
    directoryIdentity: exactIdentityRecord(value.directoryIdentity, 'staging release lock'),
    journalAuthority: value.journalAuthority === null
      ? null : exactJournalAuthority(value.journalAuthority),
    lockDirectory,
    owner: exactOwner(value.owner),
    phase: value.phase,
    protocol: STAGING_RELEASE_HOST_LOCK_CAPABILITY_PROTOCOL,
  });
}

function capabilityFromChain(lockDirectory, chain) {
  return exactCapability({
    binding: chain.current.record.binding,
    claimIdentity: identityRecord(chain.current.identity),
    claimPath: chain.current.file,
    claimSha256: chain.current.sha256,
    directoryIdentity: identityRecord(chain.directoryIdentity),
    journalAuthority: chain.current.record.journalAuthority,
    lockDirectory,
    owner: chain.current.record.owner,
    phase: chain.current.record.phase,
    protocol: STAGING_RELEASE_HOST_LOCK_CAPABILITY_PROTOCOL,
  });
}

function parseCapability(serialized) {
  if (typeof serialized !== 'string' || serialized.length < 1
      || Buffer.byteLength(serialized, 'utf8') > MAX_CAPABILITY_BYTES) {
    throw lockError('staging release host-lock capability payload is invalid', 64);
  }
  let value;
  try {
    value = JSON.parse(serialized);
  } catch {
    throw lockError('staging release host-lock capability payload is not JSON', 64);
  }
  return exactCapability(value);
}

function cleanupPrivateCandidate(directory, expectedIdentity, expectedFile, options) {
  const { filesystem, userId } = options;
  let current;
  try {
    current = safeDirectory(directory, {
      expectedIdentity, expectedMode: 0o700, filesystem, userId,
    });
  } catch (error) {
    if (error?.code === 'ENOENT') return;
    throw error;
  }
  const names = boundedDirectoryNames(directory, current, options, 1);
  const expectedNames = expectedFile ? [expectedFile.name] : [];
  if (JSON.stringify(names) !== JSON.stringify(expectedNames)) {
    throw lockError('staging release host-lock private candidate changed');
  }
  if (expectedFile) {
    const file = path.join(directory, expectedFile.name);
    const stable = safeRecordFile(file, {
      allowedLinks: [1], expectedIdentity: expectedFile.identity, filesystem, userId,
    });
    if (!stable.bytes.equals(expectedFile.bytes)) {
      throw lockError('staging release host-lock private candidate bytes changed');
    }
    filesystem.unlinkSync(file);
    syncDirectory(directory, filesystem);
  }
  const final = safeDirectory(directory, {
    expectedIdentity: current, expectedMode: 0o700, filesystem, userId,
  });
  if (!sameIdentity(final, expectedIdentity)) {
    throw lockError('staging release host-lock private candidate identity changed');
  }
  filesystem.rmdirSync(directory);
  syncDirectory(path.dirname(directory), filesystem);
}

function reconcileInitialCandidate(lockDirectory, requestedBinding, owner, options) {
  const { filesystem, userId } = options;
  const candidateDirectory = initialCandidateDirectory(lockDirectory);
  let candidateIdentity;
  try {
    candidateIdentity = safeDirectory(candidateDirectory, {
      expectedMode: 0o700, filesystem, userId,
    });
  } catch (error) {
    if (error?.code === 'ENOENT') return;
    throw error;
  }
  const names = boundedDirectoryNames(candidateDirectory, candidateIdentity, options, 1);
  if (names.length === 0) {
    cleanupPrivateCandidate(candidateDirectory, candidateIdentity, null, options);
    return;
  }
  if (names.length !== 1 || names[0] !== OWNER_FILE) {
    throw lockError('staging release initial candidate contains foreign state');
  }
  const candidate = readRecord(path.join(candidateDirectory, OWNER_FILE), options, [1]);
  if (candidate.record.action !== 'INITIAL') {
    throw lockError('staging release initial candidate record is invalid');
  }
  const state = ownerState(candidate.record.owner, options);
  if (state === 'live') {
    if (sameBinding(candidate.record.binding, requestedBinding)
        && sameOwner(candidate.record.owner, owner)) {
      return;
    }
    if (sameBinding(candidate.record.binding, requestedBinding)) throw locked(lockDirectory);
    throw lockError('staging release initial candidate belongs to another transaction');
  }
  cleanupPrivateCandidate(candidateDirectory, candidateIdentity, {
    bytes: candidate.bytes,
    identity: candidate.identity,
    name: OWNER_FILE,
  }, options);
}

function publishInitial(lockDirectory, binding, owner, options) {
  const { afterPhase, filesystem, noReplacePlatform, runNoReplaceMove, userId } = options;
  const parent = path.dirname(lockDirectory);
  const candidateDirectory = initialCandidateDirectory(lockDirectory);
  const record = exactRecord({
    action: 'INITIAL',
    binding,
    journalAuthority: null,
    owner,
    phase: 'PRE_JOURNAL',
    predecessorSha256: null,
    protocol: STAGING_RELEASE_HOST_LOCK_PROTOCOL,
    publicationSource: null,
  });
  const initialBytes = recordBytes(record);
  let created = false;
  try {
    filesystem.mkdirSync(candidateDirectory, { mode: 0o700 });
    created = true;
  } catch (error) {
    if (error?.code !== 'EEXIST') throw error;
  }
  const candidateIdentity = safeDirectory(candidateDirectory, {
    expectedMode: 0o700, filesystem, userId,
  });
  if (created) {
    syncDirectory(parent, filesystem);
    afterPhase('after-prepared-directory', Object.freeze({ candidateDirectory }));
  }
  const names = boundedDirectoryNames(candidateDirectory, candidateIdentity, options, 1);
  if (names.length > 1 || (names.length === 1 && names[0] !== OWNER_FILE)) {
    throw lockError('staging release initial candidate contains foreign state');
  }
  const ownerFile = path.join(candidateDirectory, OWNER_FILE);
  let existing;
  try {
    existing = readRecord(ownerFile, options, [1]);
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  if (existing === undefined) {
    try {
      writeRecordFile(ownerFile, initialBytes, options);
      afterPhase('after-prepared-record', Object.freeze({ candidateDirectory }));
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
    }
    existing = readRecord(ownerFile, options, [1]);
  }
  if (existing.record.action !== 'INITIAL'
      || !sameBinding(existing.record.binding, binding)
      || !sameOwner(existing.record.owner, owner)) {
    throw lockError('staging release initial candidate belongs to another owner or transaction');
  }
  if (boundedDirectoryNames(candidateDirectory, candidateIdentity, options, 1).length !== 1) {
    throw lockError('staging release initial candidate contains foreign state');
  }
  syncDirectory(candidateDirectory, filesystem);
  safeDirectory(candidateDirectory, {
    expectedIdentity: candidateIdentity, expectedMode: 0o700, filesystem, userId,
  });
  try {
    movePosixDirectoryNoReplace(candidateDirectory, lockDirectory, {
      filesystem,
      platform: noReplacePlatform,
      runMove: runNoReplaceMove,
    });
  } catch (error) {
    let destination;
    try {
      destination = safeDirectory(lockDirectory, {
        expectedMode: 0o700, filesystem, userId,
      });
    } catch {}
    if (destination && sameIdentity(destination, candidateIdentity)) {
      syncDirectory(parent, filesystem);
    } else {
      cleanupPrivateCandidate(candidateDirectory, candidateIdentity, {
        bytes: existing.bytes,
        identity: existing.identity,
        name: OWNER_FILE,
      }, options);
      if (error?.message?.includes('destination already exists')) return null;
      throw error;
    }
  }
  syncDirectory(parent, filesystem);
  afterPhase('after-published-directory', Object.freeze({ lockDirectory }));
  return readChain(lockDirectory, binding, options);
}

function reconcileClaimCandidate(lockDirectory, predecessor, desiredRecord, owner, options) {
  const { filesystem, userId } = options;
  const directory = claimCandidateDirectory(lockDirectory, predecessor.sha256);
  let directoryIdentity;
  try {
    directoryIdentity = safeDirectory(directory, {
      expectedMode: 0o700, filesystem, userId,
    });
  } catch (error) {
    if (error?.code === 'ENOENT') return;
    throw error;
  }
  const names = boundedDirectoryNames(directory, directoryIdentity, options, 1);
  if (names.length === 0) {
    cleanupPrivateCandidate(directory, directoryIdentity, null, options);
    return;
  }
  if (names.length !== 1 || names[0] !== 'claim.json') {
    throw lockError('staging release claim candidate contains foreign state');
  }
  const claim = readRecord(path.join(directory, 'claim.json'), options, [1]);
  const desired = recordBytes(desiredRecord);
  if (claim.bytes.equals(desired)) return;
  if (ownerState(claim.record.owner, options) === 'live'
      && !sameOwner(claim.record.owner, owner)) {
    throw locked(lockDirectory);
  }
  cleanupPrivateCandidate(directory, directoryIdentity, {
    bytes: claim.bytes,
    identity: claim.identity,
    name: 'claim.json',
  }, options);
}

function appendClaim(lockDirectory, chain, {
  action,
  journalAuthority,
  owner,
  phase,
}, options) {
  if (chain.claims.length >= MAX_CHAIN_LENGTH) {
    throw lockError('staging release host-lock claim capacity is exhausted');
  }
  const { afterPhase, filesystem, userId } = options;
  const predecessor = chain.current;
  const sourceDirectory = claimCandidateDirectory(lockDirectory, predecessor.sha256);
  const source = path.join(sourceDirectory, 'claim.json');
  const record = exactRecord({
    action,
    binding: predecessor.record.binding,
    journalAuthority,
    owner,
    phase,
    predecessorSha256: predecessor.sha256,
    protocol: STAGING_RELEASE_HOST_LOCK_PROTOCOL,
    publicationSource: source,
  });
  reconcileClaimCandidate(lockDirectory, predecessor, record, owner, options);
  let created = false;
  try {
    filesystem.mkdirSync(sourceDirectory, { mode: 0o700 });
    created = true;
  } catch (error) {
    if (error?.code !== 'EEXIST') throw error;
  }
  const sourceIdentity = safeDirectory(sourceDirectory, {
    expectedMode: 0o700, filesystem, userId,
  });
  const observed = boundedDirectoryNames(sourceDirectory, sourceIdentity, options, 1);
  if (observed.length > 1 || (observed.length === 1 && observed[0] !== 'claim.json')) {
    throw lockError('staging release claim candidate contains foreign state');
  }
  let claim;
  try {
    claim = readRecord(source, options, [1]);
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  if (claim === undefined) {
    const bytes = recordBytes(record);
    try {
      const identity = writeRecordFile(source, bytes, options);
      claim = Object.freeze({ bytes, identity, record, sha256: sha256(bytes) });
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      claim = readRecord(source, options, [1]);
    }
  }
  if (!claim.bytes.equals(recordBytes(record))) {
    throw lockError('staging release claim candidate belongs to another transition');
  }
  syncDirectory(sourceDirectory, filesystem);
  if (created) afterPhase('after-claim-prepared', Object.freeze({ source }));
  const destination = path.join(lockDirectory, `claim-${predecessor.sha256}.json`);
  try {
    filesystem.linkSync(source, destination);
  } catch (error) {
    if (error?.code === 'EEXIST') return null;
    throw error;
  }
  const linked = safeRecordFile(destination, {
    allowedLinks: [2], expectedIdentity: claim.identity, filesystem, userId,
  });
  if (!linked.bytes.equals(claim.bytes)) {
    throw lockError('staging release host-lock claim changed during publication');
  }
  afterPhase('after-claim-linked', Object.freeze({ destination, source }));
  settleClaimPublication(lockDirectory, Object.freeze({
    ...claim,
    file: destination,
    identity: linked.identity,
  }), options);
  afterPhase('after-claim-source-cleanup', Object.freeze({ destination }));
  syncDirectory(lockDirectory, filesystem);
  syncDirectory(path.dirname(lockDirectory), filesystem);
  afterPhase('after-claim-durable', Object.freeze({ destination }));
  return readChain(lockDirectory, predecessor.record.binding, options);
}

function operationOptions({
  afterPhase = () => {},
  descriptorChildPath: childPath = (descriptor, name) => `/proc/self/fd/${descriptor}/${name}`,
  descriptorDirectoryPath = (descriptor) => `/proc/self/fd/${descriptor}`,
  filesystem = fs,
  noReplacePlatform = process.platform,
  readBootId = readLinuxBootId,
  readProcessStat = readLinuxProcessStat,
  runNoReplaceMove,
  userId = typeof process.getuid === 'function' ? process.getuid() : undefined,
} = {}) {
  if (noReplacePlatform !== 'linux' || typeof afterPhase !== 'function'
      || typeof childPath !== 'function' || typeof descriptorDirectoryPath !== 'function'
      || typeof readBootId !== 'function'
      || typeof readProcessStat !== 'function' || !Number.isSafeInteger(userId)
      || userId < 0) {
    throw lockError('staging release host-lock requires exact Linux authority', 69);
  }
  return Object.freeze({
    afterPhase,
    descriptorChildPath: childPath,
    descriptorDirectoryPath,
    filesystem,
    noReplacePlatform,
    readBootId,
    readProcessStat,
    runNoReplaceMove,
    userId,
  });
}

function sameJournalAuthority(left, right) {
  return canonicalJson(left) === canonicalJson(right);
}

function verifyCurrentCapability(capability, options) {
  const exact = typeof capability === 'string' ? parseCapability(capability)
    : exactCapability(capability);
  assertAppDirectoryUnchanged(exact.binding, options);
  const chain = readChain(exact.lockDirectory, exact.binding, options);
  if (!sameIdentity(chain.directoryIdentity, exact.directoryIdentity)
      || chain.current.file !== exact.claimPath
      || chain.current.sha256 !== exact.claimSha256
      || !sameIdentity(chain.current.identity, exact.claimIdentity)
      || !sameOwner(chain.current.record.owner, exact.owner)
      || chain.current.record.phase !== exact.phase
      || !sameJournalAuthority(chain.current.record.journalAuthority,
        exact.journalAuthority)
      || ownerState(exact.owner, options) !== 'live') {
    throw lockError('staging release host-lock capability is no longer current');
  }
  return Object.freeze({ capability: exact, chain });
}

function verifyCapability(capability, ownerPid, options) {
  const current = verifyCurrentCapability(capability, options);
  const caller = captureOwner({ ...options, ownerPid });
  if (!sameOwner(current.capability.owner, caller)) {
    throw lockError('staging release host-lock capability belongs to another process');
  }
  const { capability: exact, chain } = current;
  return Object.freeze({ capability: exact, chain, owner: caller });
}

function exactRetirementClaim(value) {
  if (!exactKeys(value, ['identity', 'name', 'sha256'])
      || (value.name !== OWNER_FILE
        && !/^claim-[a-f0-9]{64}\.json$/u.test(value.name ?? ''))
      || !SHA.test(value.sha256 ?? '')) {
    throw lockError('staging release retirement claim is invalid');
  }
  return Object.freeze({
    identity: exactIdentityRecord(value.identity, 'staging release retirement claim'),
    name: value.name,
    sha256: value.sha256,
  });
}

function exactRetirementRecord(value) {
  if (!exactKeys(value, [
    'binding', 'claims', 'directoryIdentity', 'journalAuthority', 'phase',
    'protocol', 'reason',
  ]) || value.protocol !== RETIREMENT_PROTOCOL || !PHASES.includes(value.phase)
      || !['DEAD_PRE_JOURNAL', 'OWNER_RELEASE'].includes(value.reason)
      || !Array.isArray(value.claims) || value.claims.length < 1
      || value.claims.length > MAX_CHAIN_LENGTH
      || (value.phase === 'PRE_JOURNAL') !== (value.journalAuthority === null)
      || (value.reason === 'DEAD_PRE_JOURNAL' && value.phase !== 'PRE_JOURNAL')
      || (value.reason === 'OWNER_RELEASE'
        && !['PRE_JOURNAL', 'FINALIZED'].includes(value.phase))) {
    throw lockError('staging release retirement authority is invalid');
  }
  const claims = value.claims.map(exactRetirementClaim);
  if (claims[0].name !== OWNER_FILE) {
    throw lockError('staging release retirement claim sequence is invalid');
  }
  for (let index = 1; index < claims.length; index += 1) {
    if (claims[index].name !== `claim-${claims[index - 1].sha256}.json`) {
      throw lockError('staging release retirement claim sequence is invalid');
    }
  }
  return Object.freeze({
    binding: exactBinding(value.binding),
    claims: Object.freeze(claims),
    directoryIdentity: exactIdentityRecord(value.directoryIdentity,
      'staging release retiring directory'),
    journalAuthority: value.journalAuthority === null
      ? null : exactJournalAuthority(value.journalAuthority),
    phase: value.phase,
    protocol: RETIREMENT_PROTOCOL,
    reason: value.reason,
  });
}

function retirementBytes(record) {
  const bytes = Buffer.from(canonicalJson(exactRetirementRecord(record)));
  if (bytes.length > MAX_RECORD_BYTES) {
    throw lockError('staging release retirement authority is too large');
  }
  return bytes;
}

function readRetirementFile(file, options, allowedLinks) {
  const stable = safeRecordFile(file, { ...options, allowedLinks });
  let parsed;
  try {
    parsed = JSON.parse(stable.bytes.toString('utf8'));
  } catch {
    throw lockError('staging release retirement authority is not JSON');
  }
  const record = exactRetirementRecord(parsed);
  if (!stable.bytes.equals(retirementBytes(record))) {
    throw lockError('staging release retirement authority is not canonical');
  }
  return Object.freeze({ bytes: stable.bytes, identity: stable.identity, record });
}

function retirementFromChain(chain, reason) {
  return exactRetirementRecord({
    binding: chain.current.record.binding,
    claims: chain.claims.map((claim) => ({
      identity: identityRecord(claim.identity),
      name: path.basename(claim.file),
      sha256: claim.sha256,
    })),
    directoryIdentity: identityRecord(chain.directoryIdentity),
    journalAuthority: chain.current.record.journalAuthority,
    phase: chain.current.record.phase,
    protocol: RETIREMENT_PROTOCOL,
    reason,
  });
}

function retirementMatchesChain(retirement, chain) {
  return sameBinding(retirement.binding, chain.current.record.binding)
    && sameIdentity(retirement.directoryIdentity, chain.directoryIdentity)
    && retirement.phase === chain.current.record.phase
    && sameJournalAuthority(retirement.journalAuthority,
      chain.current.record.journalAuthority)
    && retirement.claims.length === chain.claims.length
    && retirement.claims.every((claim, index) => {
      const chained = chain.claims[index];
      return claim.name === path.basename(chained.file)
        && claim.sha256 === chained.sha256
        && sameIdentity(claim.identity, chained.identity);
    });
}

function pathExists(target, filesystem) {
  try {
    filesystem.lstatSync(target);
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

function linkRetirementAuthority(lockDirectory, authority, options) {
  const { afterPhase, filesystem } = options;
  const marker = path.join(lockDirectory, RETIREMENT_FILE);
  try {
    filesystem.linkSync(retirementAuthorityPath(lockDirectory), marker);
  } catch (error) {
    if (error?.code !== 'EEXIST') throw error;
  }
  const linkedAuthority = readRetirementFile(retirementAuthorityPath(lockDirectory),
    options, [2]);
  const linkedMarker = readRetirementFile(marker, options, [2]);
  if (!sameIdentity(linkedAuthority.identity, authority.identity)
      || !sameIdentity(linkedMarker.identity, authority.identity)
      || !linkedAuthority.bytes.equals(authority.bytes)
      || !linkedMarker.bytes.equals(authority.bytes)) {
    throw lockError('staging release retirement authority link is invalid');
  }
  syncDirectory(lockDirectory, filesystem);
  syncDirectory(path.dirname(lockDirectory), filesystem);
  afterPhase('after-retirement-link', Object.freeze({ lockDirectory, marker }));
  return linkedAuthority;
}

function moveCanonicalToRetiring(lockDirectory, expectedDirectory, options) {
  const { afterPhase, filesystem, noReplacePlatform, runNoReplaceMove, userId } = options;
  const retiring = retirementDirectory(lockDirectory);
  try {
    movePosixDirectoryNoReplace(lockDirectory, retiring, {
      filesystem,
      platform: noReplacePlatform,
      runMove: runNoReplaceMove,
    });
  } catch (error) {
    let destination;
    try {
      destination = safeDirectory(retiring, {
        expectedMode: 0o700, filesystem, userId,
      });
    } catch {}
    if (!destination || !sameIdentity(destination, expectedDirectory)) throw error;
  }
  syncDirectory(path.dirname(lockDirectory), filesystem);
  safeDirectory(retiring, {
    expectedIdentity: expectedDirectory, expectedMode: 0o700, filesystem, userId,
  });
  afterPhase('after-retiring-directory', Object.freeze({ retiring }));
}

function validateRetiringDirectory(lockDirectory, authority, options) {
  const { filesystem, userId } = options;
  const retiring = retirementDirectory(lockDirectory);
  const directory = safeDirectory(retiring, {
    expectedIdentity: authority.record.directoryIdentity,
    expectedMode: 0o700,
    filesystem,
    userId,
  });
  const names = boundedDirectoryNames(retiring, directory, options, MAX_DIRECTORY_ENTRIES);
  const marker = path.join(retiring, RETIREMENT_FILE);
  const hasMarker = names.includes(RETIREMENT_FILE);
  if (!hasMarker) {
    if (names.length !== 0 || Number(authority.identity.nlink) !== 1) {
      throw lockError('staging release retiring directory lost its authority');
    }
    return Object.freeze({ directory, remaining: Object.freeze([]) });
  }
  const markerRecord = readRetirementFile(marker, options, [2]);
  if (!sameIdentity(markerRecord.identity, authority.identity)
      || !markerRecord.bytes.equals(authority.bytes)) {
    throw lockError('staging release retiring directory authority changed');
  }
  const remaining = [];
  let missingSeen = false;
  for (const claim of authority.record.claims) {
    const file = path.join(retiring, claim.name);
    if (!pathExists(file, filesystem)) {
      missingSeen = true;
      continue;
    }
    if (missingSeen) {
      throw lockError('staging release retiring claim sequence is not a prefix');
    }
    const stable = safeRecordFile(file, {
      allowedLinks: [1],
      expectedIdentity: claim.identity,
      filesystem,
      userId,
    });
    if (sha256(stable.bytes) !== claim.sha256) {
      throw lockError('staging release retiring claim bytes changed');
    }
    remaining.push(Object.freeze({ ...claim, file, identity: stable.identity }));
  }
  const expectedNames = [...remaining.map((claim) => claim.name), RETIREMENT_FILE].sort();
  if (JSON.stringify(names) !== JSON.stringify(expectedNames)) {
    throw lockError('staging release retiring directory contains foreign state');
  }
  return Object.freeze({ directory, remaining: Object.freeze(remaining) });
}

function finishRetirement(lockDirectory, options) {
  const { afterPhase, filesystem, userId } = options;
  const authorityPath = retirementAuthorityPath(lockDirectory);
  let authority = readRetirementFile(authorityPath, options, [1, 2]);
  const retiring = retirementDirectory(lockDirectory);
  if (pathExists(retiring, filesystem)) {
    let validated = validateRetiringDirectory(lockDirectory, authority, options);
    for (let index = validated.remaining.length - 1; index >= 0; index -= 1) {
      const claim = validated.remaining[index];
      const stable = safeRecordFile(claim.file, {
        allowedLinks: [1], expectedIdentity: claim.identity, filesystem, userId,
      });
      if (sha256(stable.bytes) !== claim.sha256) {
        throw lockError('staging release retiring claim changed before removal');
      }
      filesystem.unlinkSync(claim.file);
      syncDirectory(retiring, filesystem);
      afterPhase('after-retirement-claim-unlink', Object.freeze({
        claim: claim.name,
        retiring,
      }));
    }
    validated = validateRetiringDirectory(lockDirectory, authority, options);
    if (validated.remaining.length !== 0) {
      throw lockError('staging release retiring claim cleanup is incomplete');
    }
    const marker = path.join(retiring, RETIREMENT_FILE);
    if (pathExists(marker, filesystem)) {
      const stable = readRetirementFile(marker, options, [2]);
      if (!sameIdentity(stable.identity, authority.identity)
          || !stable.bytes.equals(authority.bytes)) {
        throw lockError('staging release retiring authority changed before removal');
      }
      filesystem.unlinkSync(marker);
      syncDirectory(retiring, filesystem);
      authority = readRetirementFile(authorityPath, options, [1]);
      afterPhase('after-retirement-marker-unlink', Object.freeze({ retiring }));
    }
    safeDirectory(retiring, {
      expectedIdentity: authority.record.directoryIdentity,
      expectedMode: 0o700,
      filesystem,
      userId,
    });
    if (boundedDirectoryNames(retiring, authority.record.directoryIdentity,
      options, 1).length !== 0) {
      throw lockError('staging release retiring directory is not empty');
    }
    filesystem.rmdirSync(retiring);
    syncDirectory(path.dirname(lockDirectory), filesystem);
    afterPhase('after-retirement-directory-removal', Object.freeze({ retiring }));
  } else if (Number(authority.identity.nlink) !== 1) {
    throw lockError('staging release retirement authority has an unexplained link');
  }
  const finalAuthority = readRetirementFile(authorityPath, options, [1]);
  if (!finalAuthority.bytes.equals(authority.bytes)
      || !sameIdentity(finalAuthority.identity, authority.identity)) {
    throw lockError('staging release retirement authority changed before completion');
  }
  filesystem.unlinkSync(authorityPath);
  syncDirectory(path.dirname(lockDirectory), filesystem);
  afterPhase('after-retirement-authority-removal', Object.freeze({ authorityPath }));
}

function reconcileRetirement(lockDirectory, options) {
  const { filesystem, userId } = options;
  const authorityPath = retirementAuthorityPath(lockDirectory);
  const canonicalExists = pathExists(lockDirectory, filesystem);
  const retiring = retirementDirectory(lockDirectory);
  const retiringExists = pathExists(retiring, filesystem);
  const authorityExists = pathExists(authorityPath, filesystem);
  if (!authorityExists) {
    if (retiringExists) {
      throw lockError('staging release retiring directory has no authority');
    }
    return false;
  }
  if (canonicalExists && retiringExists) {
    throw lockError('staging release retirement occupies canonical and retiring paths');
  }
  let authority = readRetirementFile(authorityPath, options, [1, 2]);
  if (journalCandidateState(authority.record.binding, options) !== 'absent') {
    throw lockError('staging release retirement cannot continue with a journal candidate');
  }
  if (inspectJournal(authority.record.binding, options).state !== 'absent') {
    throw lockError('staging release retirement cannot continue while journal exists');
  }
  if (canonicalExists) {
    const chain = readChain(lockDirectory, authority.record.binding, options, {
      allowRetirement: true,
    });
    if (!retirementMatchesChain(authority.record, chain)) {
      throw lockError('staging release retirement does not match canonical lock');
    }
    const marker = path.join(lockDirectory, RETIREMENT_FILE);
    if (!pathExists(marker, filesystem)) {
      if (Number(authority.identity.nlink) !== 1) {
        throw lockError('staging release retirement authority link count is invalid');
      }
      authority = linkRetirementAuthority(lockDirectory, authority, options);
    } else {
      const markerRecord = readRetirementFile(marker, options, [2]);
      if (!sameIdentity(markerRecord.identity, authority.identity)
          || !markerRecord.bytes.equals(authority.bytes)) {
        throw lockError('staging release canonical retirement authority changed');
      }
    }
    const canonical = safeDirectory(lockDirectory, {
      expectedIdentity: authority.record.directoryIdentity,
      expectedMode: 0o700,
      filesystem,
      userId,
    });
    moveCanonicalToRetiring(lockDirectory, canonical, options);
  }
  finishRetirement(lockDirectory, options);
  return true;
}

function reconcileRetiringClaimCandidate(lockDirectory, chain, options) {
  const { filesystem, userId } = options;
  const directory = claimCandidateDirectory(lockDirectory, chain.current.sha256);
  let directoryIdentity;
  try {
    directoryIdentity = safeDirectory(directory, {
      expectedMode: 0o700, filesystem, userId,
    });
  } catch (error) {
    if (error?.code === 'ENOENT') return;
    throw error;
  }
  const names = boundedDirectoryNames(directory, directoryIdentity, options, 1);
  if (names.length === 0) {
    cleanupPrivateCandidate(directory, directoryIdentity, null, options);
    return;
  }
  if (names.length !== 1 || names[0] !== 'claim.json') {
    throw lockError('staging release retiring claim candidate contains foreign state');
  }
  const claim = readRecord(path.join(directory, 'claim.json'), options, [1]);
  if (claim.record.action !== 'ADOPT'
      || claim.record.predecessorSha256 !== chain.current.sha256
      || claim.record.phase !== 'PRE_JOURNAL'
      || claim.record.journalAuthority !== null
      || !sameBinding(claim.record.binding, chain.current.record.binding)
      || claim.record.publicationSource !== path.join(directory, 'claim.json')) {
    throw lockError('staging release retiring claim candidate is not authorized');
  }
  if (ownerState(claim.record.owner, options) === 'live') {
    throw lockError('staging release retiring claim candidate has a live owner');
  }
  cleanupPrivateCandidate(directory, directoryIdentity, {
    bytes: claim.bytes,
    identity: claim.identity,
    name: 'claim.json',
  }, options);
}

function retireChain(lockDirectory, chain, reason, options) {
  const { afterPhase, filesystem } = options;
  const authorityPath = retirementAuthorityPath(lockDirectory);
  if (pathExists(authorityPath, filesystem)
      || pathExists(retirementDirectory(lockDirectory), filesystem)) {
    reconcileRetirement(lockDirectory, options);
    return;
  }
  reconcileRetiringClaimCandidate(lockDirectory, chain, options);
  if (journalCandidateState(chain.current.record.binding, options) !== 'absent') {
    throw lockError('staging release lease cannot retire with a journal candidate');
  }
  if (inspectJournal(chain.current.record.binding, options).state !== 'absent') {
    throw lockError('staging release lease cannot retire while journal exists');
  }
  const retirement = retirementFromChain(chain, reason);
  const bytes = retirementBytes(retirement);
  const identity = writeRecordFile(authorityPath, bytes, options);
  syncDirectory(path.dirname(lockDirectory), filesystem);
  let authority = Object.freeze({ bytes, identity, record: retirement });
  afterPhase('after-retirement-record', Object.freeze({ authorityPath }));
  authority = linkRetirementAuthority(lockDirectory, authority, options);
  moveCanonicalToRetiring(lockDirectory, chain.directoryIdentity, options);
  finishRetirement(lockDirectory, options);
}

function appendAndOwn(lockDirectory, chain, transition, owner, options) {
  const appended = appendClaim(lockDirectory, chain, { ...transition, owner }, options);
  if (appended === null) {
    const raced = readChain(lockDirectory, chain.current.record.binding, options);
    if (ownerState(raced.current.record.owner, options) === 'live') {
      throw locked(lockDirectory);
    }
    throw lockError('staging release host-lock transition lost publication race');
  }
  if (!sameOwner(appended.current.record.owner, owner)) {
    if (ownerState(appended.current.record.owner, options) === 'live') {
      throw locked(lockDirectory);
    }
    throw lockError('staging release host-lock transition was not adopted');
  }
  return appended;
}

export function deriveStagingReleaseHostLockBinding({
  appDirectory,
  arguments: suppliedArguments,
  operation,
} = {}, dependencies = {}) {
  const options = operationOptions(dependencies);
  const resolvedApp = exactAbsolutePath(appDirectory, 'staging application directory');
  const appIdentity = safeDirectory(resolvedApp, {
    expectedMode: 0o700,
    filesystem: options.filesystem,
    userId: options.userId,
  });
  return bindingFromRequest({
    appDirectory: resolvedApp,
    arguments: suppliedArguments,
    operation,
  }, identityRecord(appIdentity));
}

export function createStagingReleaseJournal(capability, journal = {}) {
  const exact = typeof capability === 'string' ? parseCapability(capability)
    : exactCapability(capability);
  const bytes = Buffer.from(canonicalJson(journalDocument(exact.binding, journal)));
  if (bytes.length > MAX_RECORD_BYTES) {
    throw lockError('staging release journal exceeds its byte bound', 64);
  }
  return bytes;
}

export function stagingReleaseJournalCandidatePath(capability) {
  const exact = typeof capability === 'string' ? parseCapability(capability)
    : exactCapability(capability);
  return path.join(exact.binding.appDirectory, journalCandidateName(exact.binding));
}

function proveExpectedJournal(file, expected, binding, options, allowedLinks) {
  const stable = safeJournalFile(file, {
    allowedLinks,
    filesystem: options.filesystem,
    maximumBytes: expected.length,
    minimumBytes: expected.length,
    openFlags: options.filesystem.constants.O_RDONLY,
    userId: options.userId,
  });
  if (!stable.bytes.equals(expected)) {
    throw lockError('staging release journal differs from requested exact bytes');
  }
  exactJournalBytes(stable.bytes, binding);
  return stable;
}

export function publishStagingReleaseJournal(capability, {
  failure = null,
  ownerPid = process.pid,
  state = 'IN_PROGRESS',
  ...dependencies
} = {}) {
  const options = operationOptions(dependencies);
  const verified = verifyCapability(capability, ownerPid, options);
  if (verified.capability.phase !== 'PRE_JOURNAL') {
    throw lockError('only a PRE_JOURNAL capability may publish its journal');
  }
  const expected = createStagingReleaseJournal(verified.capability, { failure, state });
  const root = openBoundAppRoot(verified.capability.binding, options);
  let result;
  try {
    const paths = anchoredJournalPaths(verified.capability.binding, root, options);
    const finalExists = pathExists(paths.final, options.filesystem);
    const candidateExists = pathExists(paths.candidate, options.filesystem);
    if (finalExists) {
      let final;
      if (candidateExists) {
        final = proveExpectedJournal(paths.final, expected,
          verified.capability.binding, options, [2]);
        const candidate = proveExpectedJournal(paths.candidate, expected,
          verified.capability.binding, options, [2]);
        if (!sameIdentity(final.identity, candidate.identity)) {
          throw lockError('staging release journal candidate and final are foreign links');
        }
        options.filesystem.fsyncSync(root.descriptor);
        options.afterPhase('after-journal-final-directory-fsync', Object.freeze({
          candidate: stagingReleaseJournalCandidatePath(verified.capability),
          journalPath: verified.capability.binding.journalPath,
        }));
        assertBoundAppRoot(verified.capability.binding, root, options);
        final = proveExpectedJournal(paths.final, expected,
          verified.capability.binding, options, [2]);
        const reprovedCandidate = proveExpectedJournal(paths.candidate, expected,
          verified.capability.binding, options, [2]);
        if (!sameIdentity(final.identity, reprovedCandidate.identity)) {
          throw lockError('staging release journal publication link changed');
        }
        options.filesystem.unlinkSync(paths.candidate);
        options.afterPhase('after-journal-candidate-unlink', Object.freeze({
          candidate: stagingReleaseJournalCandidatePath(verified.capability),
        }));
      } else {
        final = proveExpectedJournal(paths.final, expected,
          verified.capability.binding, options, [1]);
      }
      assertBoundAppRoot(verified.capability.binding, root, options);
      options.filesystem.fsyncSync(root.descriptor);
      const settled = proveExpectedJournal(paths.final, expected,
        verified.capability.binding, options, [1]);
      if (pathExists(paths.candidate, options.filesystem)) {
        throw lockError('staging release journal candidate reappeared after publication');
      }
      result = Object.freeze({
        authority: journalAuthority(settled),
        candidatePath: stagingReleaseJournalCandidatePath(verified.capability),
        journalPath: verified.capability.binding.journalPath,
        state,
      });
    } else {
      if (candidateExists) {
        safeJournalFile(paths.candidate, {
          allowedLinks: [1],
          filesystem: options.filesystem,
          maximumBytes: expected.length,
          minimumBytes: 0,
          openFlags: options.filesystem.constants.O_RDONLY,
          userId: options.userId,
        });
      }
      appendJournalCandidate(paths.candidate, expected, root, options);
      assertBoundAppRoot(verified.capability.binding, root, options);
      const candidate = proveExpectedJournal(paths.candidate, expected,
        verified.capability.binding, options, [1]);
      try {
        options.filesystem.linkSync(paths.candidate, paths.final);
      } catch (error) {
        if (error?.code !== 'EEXIST') throw error;
        throw lockError('staging release journal final appeared during publication');
      }
      const linkedCandidate = proveExpectedJournal(paths.candidate, expected,
        verified.capability.binding, options, [2]);
      let linkedFinal = proveExpectedJournal(paths.final, expected,
        verified.capability.binding, options, [2]);
      if (!sameIdentity(linkedCandidate.identity, candidate.identity)
          || !sameIdentity(linkedFinal.identity, candidate.identity)) {
        throw lockError('staging release journal publication did not preserve identity');
      }
      options.afterPhase('after-journal-final-link', Object.freeze({
        candidate: stagingReleaseJournalCandidatePath(verified.capability),
        journalPath: verified.capability.binding.journalPath,
      }));
      assertBoundAppRoot(verified.capability.binding, root, options);
      options.filesystem.fsyncSync(root.descriptor);
      options.afterPhase('after-journal-final-directory-fsync', Object.freeze({
        candidate: stagingReleaseJournalCandidatePath(verified.capability),
        journalPath: verified.capability.binding.journalPath,
      }));
      assertBoundAppRoot(verified.capability.binding, root, options);
      linkedFinal = proveExpectedJournal(paths.final, expected,
        verified.capability.binding, options, [2]);
      const beforeUnlink = proveExpectedJournal(paths.candidate, expected,
        verified.capability.binding, options, [2]);
      if (!sameIdentity(linkedFinal.identity, beforeUnlink.identity)) {
        throw lockError('staging release journal publication changed before settling');
      }
      options.filesystem.unlinkSync(paths.candidate);
      options.afterPhase('after-journal-candidate-unlink', Object.freeze({
        candidate: stagingReleaseJournalCandidatePath(verified.capability),
      }));
      assertBoundAppRoot(verified.capability.binding, root, options);
      options.filesystem.fsyncSync(root.descriptor);
      const settled = proveExpectedJournal(paths.final, expected,
        verified.capability.binding, options, [1]);
      if (pathExists(paths.candidate, options.filesystem)) {
        throw lockError('staging release journal candidate still exists after settling');
      }
      result = Object.freeze({
        authority: journalAuthority(settled),
        candidatePath: stagingReleaseJournalCandidatePath(verified.capability),
        journalPath: verified.capability.binding.journalPath,
        state,
      });
    }
    options.afterPhase('after-journal-published', result);
    assertBoundAppRoot(verified.capability.binding, root, options);
  } finally {
    closeBoundAppRoot(verified.capability.binding, root, options);
  }
  return result;
}

export function clearStagingReleaseJournal(capability, {
  ownerPid = process.pid,
  ...dependencies
} = {}) {
  const options = operationOptions(dependencies);
  const verified = verifyCapability(capability, ownerPid, options);
  if (verified.capability.phase !== 'FINALIZED'
      || verified.capability.journalAuthority === null) {
    throw lockError('only a FINALIZED capability may clear its exact journal');
  }
  const root = openBoundAppRoot(verified.capability.binding, options);
  try {
    const paths = anchoredJournalPaths(verified.capability.binding, root, options);
    if (pathExists(paths.candidate, options.filesystem)) {
      throw lockError('staging release journal candidate exists during clear');
    }
    if (pathExists(paths.final, options.filesystem)) {
      let stable = safeJournalFile(paths.final, {
        allowedLinks: [1],
        filesystem: options.filesystem,
        maximumBytes: MAX_RECORD_BYTES,
        minimumBytes: 1,
        openFlags: options.filesystem.constants.O_RDONLY,
        userId: options.userId,
      });
      exactJournalBytes(stable.bytes, verified.capability.binding);
      if (!sameJournalAuthority(journalAuthority(stable),
        verified.capability.journalAuthority)) {
        throw lockError('staging release journal no longer matches FINALIZED authority');
      }
      options.afterPhase('after-journal-clear-open', Object.freeze({
        journalPath: verified.capability.binding.journalPath,
      }));
      assertBoundAppRoot(verified.capability.binding, root, options);
      stable = safeJournalFile(paths.final, {
        allowedLinks: [1],
        expectedIdentity: stable.identity,
        filesystem: options.filesystem,
        maximumBytes: stable.bytes.length,
        minimumBytes: stable.bytes.length,
        openFlags: options.filesystem.constants.O_RDONLY,
        userId: options.userId,
      });
      if (!sameJournalAuthority(journalAuthority(stable),
        verified.capability.journalAuthority)) {
        throw lockError('staging release journal changed before clear');
      }
      options.filesystem.unlinkSync(paths.final);
      options.afterPhase('after-journal-clear-unlink', Object.freeze({
        journalPath: verified.capability.binding.journalPath,
      }));
      assertBoundAppRoot(verified.capability.binding, root, options);
    }
    options.filesystem.fsyncSync(root.descriptor);
    options.afterPhase('after-journal-clear-fsync', Object.freeze({
      appDirectory: verified.capability.binding.appDirectory,
    }));
    assertBoundAppRoot(verified.capability.binding, root, options);
    if (pathExists(paths.final, options.filesystem)
        || pathExists(paths.candidate, options.filesystem)) {
      throw lockError('staging release journal clear absence proof failed');
    }
    options.afterPhase('after-journal-clear-absence', Object.freeze({
      journalPath: verified.capability.binding.journalPath,
    }));
  } finally {
    closeBoundAppRoot(verified.capability.binding, root, options);
  }
  return true;
}

export function acquireStagingReleaseHostLock({
  appDirectory,
  arguments: suppliedArguments,
  lockDirectory,
  operation,
  ownerPid = process.pid,
  ...dependencies
} = {}) {
  const resolvedLock = exactAbsolutePath(lockDirectory,
    'staging release host-lock path');
  const options = operationOptions(dependencies);
  const resolvedApp = exactAbsolutePath(appDirectory, 'staging application directory');
  const appIdentity = safeDirectory(resolvedApp, {
    expectedMode: 0o700, filesystem: options.filesystem, userId: options.userId,
  });
  const binding = bindingFromRequest({
    appDirectory: resolvedApp,
    arguments: suppliedArguments,
    operation,
  }, identityRecord(appIdentity));
  const parentIdentity = safeParent(resolvedLock, options);
  const owner = captureOwner({ ...options, ownerPid });
  for (let attempt = 0; attempt < MAX_CHAIN_LENGTH; attempt += 1) {
    reconcileRetirement(resolvedLock, options);
    reconcileInitialCandidate(resolvedLock, binding, owner, options);
    let chain;
    if (!pathExists(resolvedLock, options.filesystem)) {
      if (journalCandidateState(binding, options) !== 'absent') {
        throw lockError('staging release host-lock cannot start with a journal candidate');
      }
      if (inspectJournal(binding, options).state !== 'absent') {
        throw lockError('staging release host-lock cannot start while journal exists');
      }
      chain = publishInitial(resolvedLock, binding, owner, options);
      if (chain === null) continue;
      assertParentUnchanged(resolvedLock, parentIdentity, options);
      assertAppDirectoryUnchanged(binding, options);
      if (!sameOwner(chain.current.record.owner, owner)) {
        throw lockError('staging release host-lock initial publication changed owner');
      }
      return capabilityFromChain(resolvedLock, chain);
    } else {
      chain = readChain(resolvedLock, null, options);
    }
    assertParentUnchanged(resolvedLock, parentIdentity, options);
    assertAppDirectoryUnchanged(binding, options);
    if (!sameBinding(chain.current.record.binding, binding)) {
      if (ownerState(chain.current.record.owner, options) === 'live') {
        throw lockError('staging release host-lock belongs to another live transaction');
      }
      if (chain.current.record.phase !== 'PRE_JOURNAL'
          || journalCandidateState(chain.current.record.binding, options) !== 'absent'
          || inspectJournal(chain.current.record.binding, options).state !== 'absent') {
        throw lockError('staging release host-lock belongs to a recoverable transaction');
      }
      const guarded = appendAndOwn(resolvedLock, chain, {
        action: 'ADOPT', journalAuthority: null, phase: 'PRE_JOURNAL',
      }, owner, options);
      if (inspectJournal(chain.current.record.binding, options).state !== 'absent') {
        throw lockError('staging release PRE_JOURNAL retirement raced journal publication');
      }
      retireChain(resolvedLock, guarded, 'DEAD_PRE_JOURNAL', options);
      continue;
    }
    if (ownerState(chain.current.record.owner, options) === 'live') {
      throw locked(resolvedLock);
    }
    const journal = inspectJournal(binding, options);
    if (chain.current.record.phase !== 'PRE_JOURNAL' || journal.state !== 'absent') {
      throw lockError('staging release host-lock requires exact recovery');
    }
    const adopted = appendAndOwn(resolvedLock, chain, {
      action: 'ADOPT', journalAuthority: null, phase: 'PRE_JOURNAL',
    }, owner, options);
    assertParentUnchanged(resolvedLock, parentIdentity, options);
    return capabilityFromChain(resolvedLock, adopted);
  }
  throw lockError('staging release host-lock acquisition attempts were exhausted');
}

export function recoverStagingReleaseHostLock({
  appDirectory,
  arguments: suppliedArguments,
  lockDirectory,
  operation,
  ownerPid = process.pid,
  ...dependencies
} = {}) {
  const resolvedLock = exactAbsolutePath(lockDirectory,
    'staging release host-lock path');
  const options = operationOptions(dependencies);
  const resolvedApp = exactAbsolutePath(appDirectory, 'staging application directory');
  const appIdentity = safeDirectory(resolvedApp, {
    expectedMode: 0o700, filesystem: options.filesystem, userId: options.userId,
  });
  const binding = bindingFromRequest({
    appDirectory: resolvedApp,
    arguments: suppliedArguments,
    operation,
  }, identityRecord(appIdentity));
  const parentIdentity = safeParent(resolvedLock, options);
  reconcileRetirement(resolvedLock, options);
  const chain = readChain(resolvedLock, binding, options);
  if (ownerState(chain.current.record.owner, options) === 'live') {
    throw locked(resolvedLock);
  }
  const journal = inspectJournal(binding, options);
  let phase = chain.current.record.phase;
  let journalAuthority = chain.current.record.journalAuthority;
  if (phase === 'PRE_JOURNAL') {
    if (journal.state === 'present') {
      phase = 'JOURNALED';
      journalAuthority = journal.authority;
    }
  } else if (phase === 'JOURNALED') {
    if (journal.state !== 'present'
        || !sameJournalAuthority(journal.authority, journalAuthority)) {
      throw lockError('staging release journal authority changed during recovery');
    }
  } else if (journal.state !== 'absent'
      && (journal.state !== 'present'
        || !sameJournalAuthority(journal.authority, journalAuthority))) {
    throw lockError('staging release FINALIZED journal authority changed');
  }
  const owner = captureOwner({ ...options, ownerPid });
  const adopted = appendAndOwn(resolvedLock, chain, {
    action: 'ADOPT', journalAuthority, phase,
  }, owner, options);
  assertParentUnchanged(resolvedLock, parentIdentity, options);
  return capabilityFromChain(resolvedLock, adopted);
}

export function verifyStagingReleaseHostLock(capability, {
  ownerPid = process.pid,
  ...dependencies
} = {}) {
  verifyCapability(capability, ownerPid, operationOptions(dependencies));
  return true;
}

export function markStagingReleaseHostLockJournaled(capability, {
  ownerPid = process.pid,
  ...dependencies
} = {}) {
  const options = operationOptions(dependencies);
  const verified = verifyCapability(capability, ownerPid, options);
  if (verified.chain.current.record.phase !== 'PRE_JOURNAL') {
    throw lockError('staging release host-lock is not awaiting its journal');
  }
  const journal = inspectJournal(verified.capability.binding, options);
  if (journal.state !== 'present') {
    throw lockError('staging release journal was not published');
  }
  const advanced = appendAndOwn(verified.capability.lockDirectory, verified.chain, {
    action: 'ADVANCE', journalAuthority: journal.authority, phase: 'JOURNALED',
  }, verified.owner, options);
  return capabilityFromChain(verified.capability.lockDirectory, advanced);
}

export function finalizeStagingReleaseHostLock(capability, {
  ownerPid = process.pid,
  ...dependencies
} = {}) {
  const options = operationOptions(dependencies);
  const verified = verifyCapability(capability, ownerPid, options);
  if (verified.chain.current.record.phase !== 'JOURNALED') {
    throw lockError('staging release host-lock is not journaled');
  }
  const journal = inspectJournal(verified.capability.binding, options);
  if (journal.state !== 'present'
      || !sameJournalAuthority(journal.authority,
        verified.capability.journalAuthority)) {
    throw lockError('staging release journal authority changed before finalization');
  }
  const advanced = appendAndOwn(verified.capability.lockDirectory, verified.chain, {
    action: 'ADVANCE',
    journalAuthority: verified.capability.journalAuthority,
    phase: 'FINALIZED',
  }, verified.owner, options);
  return capabilityFromChain(verified.capability.lockDirectory, advanced);
}

function capabilityMatchesRetirement(capability, retirement) {
  const current = retirement.record.claims.at(-1);
  return retirement.record.reason === 'OWNER_RELEASE'
    && sameBinding(capability.binding, retirement.record.binding)
    && sameIdentity(capability.directoryIdentity, retirement.record.directoryIdentity)
    && capability.phase === retirement.record.phase
    && sameJournalAuthority(capability.journalAuthority,
      retirement.record.journalAuthority)
    && path.basename(capability.claimPath) === current.name
    && capability.claimSha256 === current.sha256
    && sameIdentity(capability.claimIdentity, current.identity);
}

export function releaseStagingReleaseHostLock(capability, {
  ownerPid = process.pid,
  ...dependencies
} = {}) {
  const options = operationOptions(dependencies);
  const exact = typeof capability === 'string' ? parseCapability(capability)
    : exactCapability(capability);
  const caller = captureOwner({ ...options, ownerPid });
  if (!sameOwner(exact.owner, caller)) {
    throw lockError('staging release host-lock capability belongs to another process');
  }
  const authorityPath = retirementAuthorityPath(exact.lockDirectory);
  if (pathExists(authorityPath, options.filesystem)) {
    const authority = readRetirementFile(authorityPath, options, [1, 2]);
    if (!capabilityMatchesRetirement(exact, authority)) {
      throw lockError('staging release retirement does not match capability');
    }
    reconcileRetirement(exact.lockDirectory, options);
    return true;
  }
  if (!pathExists(exact.lockDirectory, options.filesystem)) {
    const journal = inspectJournal(exact.binding, options);
    if (journal.state === 'absent'
        && !pathExists(retirementDirectory(exact.lockDirectory), options.filesystem)) {
      return true;
    }
    throw lockError('staging release host-lock disappeared before terminal cleanup');
  }
  const verified = verifyCapability(exact, ownerPid, options);
  const journal = inspectJournal(exact.binding, options);
  if (exact.phase === 'PRE_JOURNAL') {
    if (journal.state !== 'absent') {
      throw lockError('staging release PRE_JOURNAL lease has a journal');
    }
  } else if (exact.phase !== 'FINALIZED') {
    throw lockError('staging release JOURNALED lease cannot be released');
  } else if (journal.state !== 'absent') {
    throw lockError('staging release FINALIZED lease retains its journal');
  }
  retireChain(exact.lockDirectory, verified.chain, 'OWNER_RELEASE', options);
  return true;
}

function cliUsage() {
  return 'Usage: staging-release-host-lock.js acquire|recover LOCK_DIR OWNER_PID APP_DIR OPERATION [ARG...] | journal CAPABILITY_JSON IN_PROGRESS|RECOVERY_REQUIRED [PRIMARY_STATUS RECOVERY_STATUS STEP] | publish-journal OWNER_PID CAPABILITY_JSON IN_PROGRESS|RECOVERY_REQUIRED [PRIMARY_STATUS RECOVERY_STATUS STEP] | clear-journal|mark-journaled|finalize|verify|release OWNER_PID CAPABILITY_JSON';
}

function cliJournalOptions(args) {
  if (!((args[1] === 'IN_PROGRESS' && args.length === 2)
      || (args[1] === 'RECOVERY_REQUIRED' && args.length === 5))) {
    throw lockError(cliUsage(), 64);
  }
  return Object.freeze({
    failure: args[1] === 'RECOVERY_REQUIRED' ? {
      primaryStatus: Number(args[2]),
      recoveryStatus: Number(args[3]),
      step: args[4],
    } : null,
    state: args[1],
  });
}

function runCli() {
  const [command, ...args] = process.argv.slice(2);
  if ((command === 'acquire' || command === 'recover') && args.length >= 4) {
    const action = command === 'acquire'
      ? acquireStagingReleaseHostLock : recoverStagingReleaseHostLock;
    const capability = action({
      appDirectory: path.resolve(args[2]),
      arguments: args.slice(4),
      lockDirectory: path.resolve(args[0]),
      operation: args[3],
      ownerPid: Number(args[1]),
    });
    process.stdout.write(canonicalJson(capability));
    return;
  }
  if ((command === 'journal' && args.length >= 2)
      || (command === 'publish-journal' && args.length >= 3)) {
    const journalArguments = command === 'journal' ? args : args.slice(1);
    const journal = cliJournalOptions(journalArguments);
    if (command === 'journal') {
      process.stdout.write(createStagingReleaseJournal(args[0], journal));
    } else {
      process.stdout.write(canonicalJson(publishStagingReleaseJournal(args[1], {
        ...journal,
        ownerPid: Number(args[0]),
      })));
    }
    return;
  }
  if (['clear-journal', 'finalize', 'mark-journaled', 'release', 'verify'].includes(command)
      && args.length === 2) {
    const actions = {
      'clear-journal': clearStagingReleaseJournal,
      finalize: finalizeStagingReleaseHostLock,
      'mark-journaled': markStagingReleaseHostLockJournaled,
      release: releaseStagingReleaseHostLock,
      verify: verifyStagingReleaseHostLock,
    };
    const result = actions[command](args[1], { ownerPid: Number(args[0]) });
    if (command === 'finalize' || command === 'mark-journaled') {
      process.stdout.write(canonicalJson(result));
    } else {
      const messages = {
        'clear-journal': 'cleared',
        release: 'released',
        verify: 'verified',
      };
      process.stdout.write(`${messages[command]}\n`);
    }
    return;
  }
  throw lockError(cliUsage(), 64);
}

const invoked = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invoked === fileURLToPath(import.meta.url)) {
  try {
    runCli();
  } catch (error) {
    process.stderr.write(`${error?.message ?? String(error)}\n`);
    process.exitCode = Number.isInteger(error?.exitCode) ? error.exitCode : 70;
  }
}
