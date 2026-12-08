// Minimized fixture-linkage diagnostic only; not Linux launcher acceptance.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';

import { HELPER_BUNDLE_FILES } from '../../../scripts/staging-helper-bundle.js';

const mode = process.argv[2];
assert.ok(['missing-export', 'import-marker', 'clean'].includes(mode));
const repository = fileURLToPath(new URL('../../../', import.meta.url));
const testBytes = fs.readFileSync(path.join(repository, 'test/staging-helper-bundle.test.js'));
const testSource = testBytes.toString('utf8');
const testName = "test('current launcher keeps one private Node through transaction wrapper bash and nested helper',";
const testStart = testSource.indexOf(testName);
assert.ok(testStart >= 0 && testSource.indexOf(testName, testStart + 1) === -1);
const followingTest = testSource.indexOf('\ntest(', testStart + testName.length);
assert.ok(followingTest > testStart);
const testBody = testSource.slice(testStart, followingTest);
const stubCall = "await fs.writeFile(path.join(source, 'staging-command-supervisor.js'), ";
const stubStart = testBody.indexOf(stubCall);
assert.ok(stubStart >= 0 && testBody.indexOf(stubCall, stubStart + 1) === -1);
const expressionStart = stubStart + stubCall.length;
const expressionEnd = testBody.indexOf("].join('\\n')", expressionStart);
assert.ok(expressionEnd > expressionStart);
const expression = testBody.slice(expressionStart, expressionEnd + "].join('\\n')".length);
// Evaluate only the existing generated-stub array, not the test or its helpers.
const stub = vm.runInNewContext(expression, Object.create(null), { timeout: 1_000 });
assert.equal(typeof stub, 'string');
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'easyboost-ci141-fixture-linkage-'));
let allChildrenSettled = true;
const summary = { mode, node: process.versions.node, testSha256: digest(testBytes), stubSha256: digest(stub) };

function run(args, marker) {
  allChildrenSettled = false;
  const result = spawnSync(process.execPath, args, {
    encoding: 'utf8', timeout: 10_000, windowsHide: true,
    env: { ...process.env, EASYBOOST_TEST_RUNTIME_CHAIN_MARKER: marker },
  });
  allChildrenSettled = result.error === undefined && result.signal === null
    && Number.isInteger(result.status);
  assert.ok(allChildrenSettled, 'finite import/direct child did not prove settlement');
  return result;
}

try {
  for (const name of HELPER_BUNDLE_FILES.filter((file) => file.endsWith('.js'))) {
    fs.copyFileSync(path.join(repository, 'scripts', name), path.join(root, name));
  }
  fs.writeFileSync(path.join(root, 'package.json'), '{"type":"module"}\n');
  const commandFile = path.join(root, 'staging-command-supervisor.js');
  fs.writeFileSync(commandFile, stub);
  const importMarker = path.join(root, 'import.jsonl');
  const imported = run(['--input-type=module', '-e', 'await import(process.argv[1]);',
    pathToFileURL(path.join(root, 'staging-transaction-supervisor.js')).href], importMarker);
  summary.importStatus = imported.status;
  summary.missingExport = imported.stderr.includes('does not provide an export named')
    && imported.stderr.includes('STAGING_COMMAND_CONTROL_ROOT_ENVIRONMENT');
  const importRecords = fs.existsSync(importMarker)
    ? fs.readFileSync(importMarker, 'utf8').trim().split('\n').map(JSON.parse) : [];
  summary.importMarkerCount = importRecords.length;
  const directMarker = path.join(root, 'direct.jsonl');
  const direct = run([commandFile], directMarker);
  summary.directStatus = direct.status;
  const directRecords = fs.existsSync(directMarker)
    ? fs.readFileSync(directMarker, 'utf8').trim().split('\n').map(JSON.parse) : [];
  summary.directMarkerCount = directRecords.length;
  assert.equal(direct.status, 0, 'direct fixture module must execute');
  assert.deepEqual(directRecords, [{
    digest: digest(fs.readFileSync(process.execPath)),
    executable: fs.realpathSync.native(process.execPath), role: 'nested',
  }]);
  if (mode === 'missing-export') {
    assert.equal(imported.status, 1);
    assert.equal(summary.missingExport, true);
    assert.equal(importRecords.length, 0);
  } else if (mode === 'import-marker') {
    assert.equal(imported.status, 0);
    assert.equal(summary.missingExport, false);
    assert.deepEqual(importRecords, directRecords);
  } else {
    assert.equal(imported.status, 0);
    assert.equal(summary.missingExport, false);
    assert.deepEqual(importRecords, [], 'import must not masquerade as a nested execution');
  }
  summary.outcome = 'expected-observation';
  console.log(JSON.stringify(summary));
} catch (error) {
  console.error(JSON.stringify({ ...summary, outcome: 'unexpected', error: error.name,
    message: String(error.message).slice(0, 300) }));
  process.exitCode = 1;
} finally {
  if (allChildrenSettled) {
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith('easyboost-ci141-fixture-linkage-'));
    fs.rmSync(root, { recursive: true });
  } else {
    console.error(JSON.stringify({ fixtureRetained: root }));
  }
}
