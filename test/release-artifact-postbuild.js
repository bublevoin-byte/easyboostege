import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

import { verifyReleaseArtifact } from '../scripts/verify-release-artifact.js';

test('post-single-build artifact authority verifies every transitive built digest', async () => {
  const publicDirectory = path.resolve('dist/public');
  const result = await verifyReleaseArtifact({ publicDirectory });
  const manifest = JSON.parse(await fs.readFile(path.join(publicDirectory, 'asset-manifest.json'), 'utf8'));
  const assetNames = new Set(Object.keys(manifest.assets));
  assert.equal(result.assets, assetNames.size);
  assert.equal(result.files, assetNames.size + 1, 'the manifest itself belongs to the frozen artifact');
  assert.match(result.releaseVersion, /^sha256-[a-f0-9]{64}$/u);

  const requiredAssets = new Set([
    'index.html', 'service-worker.js', 'manifest.json', manifest.entry,
    ...manifest.shell.map((url) => url === '/' ? 'index.html' : url.slice(1)),
    ...manifest.dynamicChunks,
    ...Object.values(manifest.modules),
  ]);
  for (const name of requiredAssets) {
    assert.ok(assetNames.has(name), `the production manifest references a missing asset: ${name}`);
  }

  // Illustration variants and their provenance must survive packaging with their source bytes.
  const illustrationDirectory = path.resolve('public/assets/asya');
  const illustrationFiles = await fs.readdir(illustrationDirectory);
  assert.ok(illustrationFiles.includes('manifest.json'), 'the source illustration catalog is required');
  for (const name of illustrationFiles) {
    const bytes = await fs.readFile(path.join(illustrationDirectory, name));
    assert.deepEqual(manifest.assets[`assets/asya/${name}`], {
      bytes: bytes.length,
      sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    }, `the artifact must preserve illustration asset ${name}`);
  }
});
