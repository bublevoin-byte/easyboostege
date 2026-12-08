import test from 'node:test';
import assert from 'node:assert/strict';
import { dockerArguments } from '../.scratch/aisy-speaking-preliminary-20260922/quality/remote-kit/run.remote.mjs';

test('remote quality container is isolated, readonly, nonroot and receives no secrets in arguments', () => {
  const work = '/opt/aisy-speaking-preliminary-quality-20260922.test';
  const manifest = { baseImage: 'sha256:fixture', bundleId: 'reviewed-fixture',
    overlay: { 'ai/speaking-estimate.js': {} }, support: { 'quality/speaking-2-fipi.json': {} } };
  const args = dockerArguments(work, manifest, 'aisy-speaking-quality-fixture');
  assert.ok(args.includes('--read-only'));
  assert.equal(args[args.indexOf('--user') + 1], '1000:1000');
  assert.equal(args[args.indexOf('--cap-drop') + 1], 'ALL');
  assert.equal(args[args.indexOf('--security-opt') + 1], 'no-new-privileges');
  assert.equal(args[args.indexOf('--network') + 1], 'bridge');
  assert.equal(args.filter((value) => ['--env', '--env-file', '-e', '-v', '--volumes-from', '--publish'].includes(value)).length, 0);
  const mounts = args.filter((_value, index) => args[index - 1] === '--mount');
  assert.equal(mounts.filter((value) => !value.endsWith(',readonly')).length, 1);
  assert.ok(mounts.every((value) => !value.includes('/opt/easyboost-production')));
  assert.ok(mounts.every((value) => !value.includes('postgres')));
  assert.ok(mounts.some((value) => value.includes('/bootstrap.mjs,dst=/quality-bootstrap.mjs,readonly')));
  assert.ok(!mounts.some((value) => value === `type=bind,src=${work},dst=/quality-bundle,readonly`));
});
