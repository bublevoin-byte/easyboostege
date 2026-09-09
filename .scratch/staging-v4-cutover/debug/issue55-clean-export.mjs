// Local reproducibility export. Only an explicit source allowlist is copied.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const debug = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(debug, '../../..');
const commit = 'cdf01bdf275a31f078ff83e962f339f25f0f2fae';
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'easyboost-issue55-clean-'));
const sources = [
  'issue55-post-reboot.mjs', 'issue55-capsule-generator.mjs',
  'issue55-post-reboot.probe.mjs', 'issue55-post-reboot-cases.mjs',
  'issue54-capsule-entry.mjs', 'issue54-capsule-bootstrap.py',
  'issue54-capsule-generator.mjs', 'issue54-maintenance-adapter.mjs',
  'issue54-metadata-entry.probe.mjs', 'issue54-capsule-metadata.probe.mjs',
  'issue54-capsule-retired-observer.mjs',
].map(name => `.scratch/staging-v4-cutover/debug/${name}`);
sources.push('.scratch/staging-v4-cutover/artifacts/issue54-raw-candidate-20260909.json');
const helpers = [
  'posix-session-supervisor.js', 'staging-bounded-stream.js', 'staging-command-supervisor.js',
  'staging-cutover-host-lock.js', 'staging-cutover.sh', 'staging-deadline-control.js',
  'staging-deploy.sh', 'staging-helper-bundle.js', 'staging-quiescent-maintenance.js',
  'staging-release-archive.js', 'staging-release-common.sh', 'staging-restart-app.sh',
  'staging-rollback.sh', 'staging-runtime-authority.js', 'staging-transaction-supervisor.js',
  'verify-staging-compose.js',
].map(name => `scripts/${name}`);
const pinned = [...helpers, 'package.json', 'compose.staging.yml', 'test/staging-deploy.test.js'];
const inventory = [];
for (const [names, source] of [[sources, 'local-delivery'], [pinned, commit]]) {
  for (const name of names) {
    const bytes = source === commit
      ? execFileSync('git', ['show', `${commit}:${name}`], { cwd: repo, maxBuffer: 8 * 1024 * 1024 })
      : fs.readFileSync(path.join(repo, name));
    const target = path.resolve(output, name);
    assert.ok(target.startsWith(`${output}${path.sep}`));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, bytes, { flag: 'wx' });
    inventory.push({ name, source, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
  }
}
const receipt = { protocol: 'easyboost-issue55-clean-export-v1', output, sourceCommit: commit, inventory };
fs.writeFileSync(path.join(output, 'issue55-clean-export.json'), `${JSON.stringify(receipt, null, 2)}\n`, { flag: 'wx' });
console.log(JSON.stringify(receipt));
