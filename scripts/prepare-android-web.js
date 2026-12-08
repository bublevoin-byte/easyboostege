import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inlineScriptHashes } from '../security/csp.js';
import { verifyReleaseArtifact } from './verify-release-artifact.js';

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function protectHtml(name, html) {
  if (html.split('<head>').length !== 2 || /<meta\b[^>]*content-security-policy/iu.test(html)) {
    throw new Error(name + ': expected one canonical head without an existing CSP');
  }

  const policy = [
    "default-src 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    "frame-src 'none'",
    "form-action 'self'",
    "connect-src 'self'",
    "font-src 'self' data:",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    ["script-src 'self'", ...inlineScriptHashes(html)].join(' '),
    name === 'index.html' ? "script-src-attr 'unsafe-inline'" : "script-src-attr 'none'",
    "worker-src 'none'",
  ].join('; ');
  // Capacitor 8 inserts its bundled bridge at the opening head, ahead of this
  // meta. The policy comes before all application scripts and resource hints.
  const content = html.replace('<head>', '<head>\n<meta http-equiv="Content-Security-Policy" content="' + policy + '">');
  return { policy, bytes: Buffer.from(content, 'utf8') };
}

const source = fileURLToPath(new URL('../dist/public', import.meta.url));
const androidOutput = fileURLToPath(new URL('../dist/android-web', import.meta.url));
const verified = await verifyReleaseArtifact({ publicDirectory: source });
const manifestName = 'asset-manifest.json';
const manifest = JSON.parse(await fs.readFile(path.join(source, manifestName), 'utf8'));

const sharedModules = Object.fromEntries(Object.entries(manifest.modules)
  .filter(([name]) => name.startsWith('../shared/')));
if (Object.keys(sharedModules).length === 0) throw new Error('Missing compiled shared module graph');
for (const [name, chunk] of Object.entries(sharedModules)) {
  if (!Object.hasOwn(manifest.assets, chunk)) throw new Error(name + ': bundled chunk missing');
}

const htmlFiles = Object.keys(manifest.assets).filter(name => name.endsWith('.html')).sort();
if (!htmlFiles.includes('index.html') || !htmlFiles.includes('privacy.html')) {
  throw new Error('Missing the local entry or privacy page');
}
const transformed = new Map();
const androidAssets = { ...manifest.assets };
const documents = {};
for (const name of htmlFiles) {
  const html = await fs.readFile(path.join(source, name), 'utf8');
  const { policy, bytes } = protectHtml(name, html);
  const sha = sha256(bytes);
  transformed.set(name, bytes);
  androidAssets[name] = { bytes: bytes.length, sha256: sha };
  documents[name] = { webSha256: manifest.assets[name].sha256, sha256: sha, policy };
}
const androidPackaging = {
  generatedBy: 'npm run android:prepare',
  schemaVersion: 1,
  webAggregateSha256: verified.aggregateSha256,
  documents,
};
const androidManifest = JSON.stringify({ ...manifest, assets: androidAssets, androidPackaging }, null, 2) + '\n';
const manifestSha256 = sha256(androidManifest);
const webDir = path.join(androidOutput, manifestSha256);

await fs.mkdir(androidOutput, { recursive: true });
const assetRoot = path.join(webDir, 'public');
try {
  await fs.access(webDir);
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  const staging = await fs.mkdtemp(path.join(androidOutput, '.prepare-'));
  const stagedPublic = path.join(staging, 'public');
  await fs.cp(source, stagedPublic, { recursive: true, errorOnExist: true, force: false });
  for (const [name, bytes] of transformed) await fs.writeFile(path.join(stagedPublic, name), bytes);
  await fs.writeFile(path.join(stagedPublic, manifestName), androidManifest);
  await verifyReleaseArtifact({ publicDirectory: stagedPublic });
  await fs.rename(staging, webDir);
}

const packaged = await verifyReleaseArtifact({ publicDirectory: assetRoot });
if (sha256(await fs.readFile(path.join(assetRoot, manifestName))) !== manifestSha256) {
  throw new Error('Existing Android webDir manifest changed');
}
process.stdout.write(JSON.stringify({ webDir, ...packaged, manifestSha256, sharedModules, androidPackaging }, null, 2) + '\n');
