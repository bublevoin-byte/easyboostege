const CACHE_PREFIX = 'easyboost-ege-mock-assets-v1-';

function writtenAssetIds(form) {
  return [...new Set((form?.positions || []).slice(0, 36).flatMap((position) => position.assetIds || []))];
}

function egeMockWrittenAssetManifest(form) {
  const ids = writtenAssetIds(form);
  const byId = new Map((form?.assets || []).map((asset) => [asset.id, asset]));
  const assets = ids.map((id) => byId.get(id));
  if (assets.length !== 20 || assets.some((asset) => !asset || asset.kind !== 'audio'
    || asset.mimeType !== 'audio/mpeg' || !Number.isSafeInteger(asset.bytes) || asset.bytes <= 0
    || !/^[a-f0-9]{64}$/u.test(asset.sha256) || asset.path !== asset.id)) {
    throw new TypeError('EGE_MOCK_WRITTEN_ASSET_MANIFEST_INVALID');
  }
  return assets;
}

function egeMockAssetCacheName(form) {
  const identity = String(form?.identity || '').replace(/[^a-z0-9@._-]/giu, '_');
  const match = /^sha256:([a-f0-9]{64})$/u.exec(String(form?.fingerprint || ''));
  const fingerprint = match?.[1] || '';
  if (!identity || !fingerprint) throw new TypeError('EGE_MOCK_WRITTEN_ASSET_IDENTITY_INVALID');
  return `${CACHE_PREFIX}${identity}-${fingerprint}`;
}

function egeMockExactAssetUrl(form, assetPath, assetDigest) {
  if (typeof assetPath !== 'string' || !assetPath.startsWith('/')
    || !/^[a-f0-9]{64}$/u.test(String(assetDigest || ''))) {
    throw new TypeError('EGE_MOCK_ASSET_BINDING_INVALID');
  }
  const parameters = new URLSearchParams({
    egeMockAssetCache: egeMockAssetCacheName(form), egeMockAssetDigest: assetDigest,
  });
  return `${assetPath}?${parameters}`;
}

function egeMockAssetPlaybackUrl(form, assetPath) {
  const asset = egeMockWrittenAssetManifest(form).find((candidate) => candidate.path === assetPath);
  if (!asset) throw new TypeError('EGE_MOCK_WRITTEN_ASSET_PATH_INVALID');
  return egeMockExactAssetUrl(form, assetPath, asset.sha256);
}

async function sha256(bytes) {
  const result = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(result)].map((value) => value.toString(16).padStart(2, '0')).join('');
}

async function controllingServiceWorkerSupportsExactAssets(serviceWorker, MessageChannelConstructor) {
  const controller = serviceWorker?.controller;
  if (!controller || typeof controller.postMessage !== 'function'
    || typeof MessageChannelConstructor !== 'function') return false;
  return new Promise((resolve) => {
    const channel = new MessageChannelConstructor();
    const timer = setTimeout(() => resolve(false), 1_500);
    channel.port1.onmessage = (event) => {
      clearTimeout(timer);
      resolve(event?.data?.capability === 'easyboost-ege-mock-assets-v1');
    };
    try { controller.postMessage({ type: 'EGE_MOCK_ASSET_CAPABILITY' }, [channel.port2]); }
    catch (_) { clearTimeout(timer); resolve(false); }
  });
}

async function verifyResponse(response, asset, digest) {
  if (!response?.ok || response.status !== 200) throw Object.assign(new Error('EGE_MOCK_ASSET_FETCH_FAILED'), {
    code: 'EGE_MOCK_ASSET_FETCH_FAILED', assetId: asset.id,
  });
  const contentType = String(response.headers?.get?.('content-type') || '').split(';')[0].trim().toLowerCase();
  if (contentType !== asset.mimeType) throw Object.assign(new Error('EGE_MOCK_ASSET_MIME_MISMATCH'), {
    code: 'EGE_MOCK_ASSET_MIME_MISMATCH', assetId: asset.id,
  });
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength !== asset.bytes || await digest(bytes, asset) !== asset.sha256) {
    throw Object.assign(new Error('EGE_MOCK_ASSET_DIGEST_MISMATCH'), {
      code: 'EGE_MOCK_ASSET_DIGEST_MISMATCH', assetId: asset.id,
    });
  }
  return bytes;
}

function evidenceFor(form, manifest) {
  return Object.freeze({
    schema: 'ege-mock-written-assets-v1', identity: form.identity,
    fingerprint: form.fingerprint, assetCount: manifest.length,
  });
}

function hasFormEvidence(form, manifest, evidence) {
  return evidence?.schema === 'ege-mock-written-assets-v1' && evidence.identity === form.identity
    && evidence.fingerprint === form.fingerprint && evidence.assetCount === manifest.length;
}

function createPackagedAssetPreflight(fetcher, digest, urlApi) {
  if (typeof fetcher !== 'function' || typeof urlApi?.createObjectURL !== 'function'
    || typeof urlApi?.revokeObjectURL !== 'function') {
    throw new TypeError('EGE_MOCK_WRITTEN_ASSET_DEPENDENCY_MISSING');
  }
  const controller = new AbortController();
  let ready = null;
  let preparing = null;

  function release(urls) { urls.forEach((url) => urlApi.revokeObjectURL(url)); }

  async function verifyPackagedAssets(form, manifest, name) {
    const urls = new Map();
    try {
      for (const asset of manifest) {
        if (!/^\/audio\/listening\/(?:[a-z0-9-]+\/)+[a-z0-9-]+\.mp3$/u.test(asset.path)) {
          throw new TypeError('EGE_MOCK_WRITTEN_ASSET_PATH_INVALID');
        }
        const response = await fetcher(asset.path, {
          cache: 'no-store', credentials: 'omit', mode: 'same-origin', redirect: 'error', signal: controller.signal,
        });
        const bytes = await verifyResponse(response, asset, digest);
        controller.signal.throwIfAborted();
        urls.set(asset.path, urlApi.createObjectURL(new Blob([bytes], { type: asset.mimeType })));
      }
      if (ready) release(ready.urls);
      ready = { name, urls, evidence: evidenceFor(form, manifest) };
      return ready.evidence;
    } catch (error) {
      release(urls);
      throw error;
    }
  }

  async function preflight(form) {
    controller.signal.throwIfAborted();
    const manifest = egeMockWrittenAssetManifest(form);
    const name = egeMockAssetCacheName(form);
    if (ready?.name === name) return ready.evidence;
    if (preparing) {
      if (preparing.name === name) return preparing.promise;
      throw new Error('EGE_MOCK_ASSET_PREFLIGHT_MISMATCH');
    }
    const promise = verifyPackagedAssets(form, manifest, name).finally(() => { preparing = null; });
    preparing = { name, promise };
    return promise;
  }

  async function isReady(form, evidence) {
    const manifest = egeMockWrittenAssetManifest(form);
    if (!hasFormEvidence(form, manifest, evidence)) return false;
    // Packaged audio is present after a WebView restart even without a PWA cache.
    try { await preflight(form); return true; }
    catch { return false; }
  }

  function assetUrl(form, path) {
    const url = ready?.name === egeMockAssetCacheName(form) ? ready.urls.get(path) : null;
    if (!url) throw new Error('EGE_MOCK_WRITTEN_ASSET_PATH_INVALID');
    return url;
  }

  function dispose() {
    controller.abort();
    if (ready) release(ready.urls);
    ready = null;
  }

  return Object.freeze({ preflight, isReady, assetUrl, dispose });
}

function createEgeMockAssetPreflight(options = {}) {
  const fetcher = options.fetch || globalThis.fetch?.bind(globalThis);
  const digest = options.digest || sha256;
  if (options.packagedAndroid) return createPackagedAssetPreflight(fetcher, digest, options.urlApi || globalThis.URL);
  const cacheStorage = options.cacheStorage || globalThis.caches;
  const lockManager = options.lockManager || globalThis.navigator?.locks;
  const playbackControl = options.playbackControl || (() => controllingServiceWorkerSupportsExactAssets(
    options.serviceWorker || globalThis.navigator?.serviceWorker, options.MessageChannel || globalThis.MessageChannel,
  ));
  if (typeof fetcher !== 'function' || !cacheStorage || typeof cacheStorage.open !== 'function') {
    throw new TypeError('EGE_MOCK_WRITTEN_ASSET_DEPENDENCY_MISSING');
  }

  async function cacheReady(form, manifest) {
    const cache = await cacheStorage.open(egeMockAssetCacheName(form));
    try {
      for (const asset of manifest) {
        const response = await cache.match(egeMockAssetPlaybackUrl(form, asset.path));
        if (!response) return false;
        await verifyResponse(response, asset, digest);
      }
      return true;
    } catch (_) { return false; }
  }


  async function preflight(form) {
    const manifest = egeMockWrittenAssetManifest(form);
    const name = egeMockAssetCacheName(form);
    if (!await playbackControl()) throw new Error('EGE_MOCK_SERVICE_WORKER_REQUIRED');
    if (!lockManager || typeof lockManager.request !== 'function') {
      throw new Error('EGE_MOCK_ASSET_LOCK_REQUIRED');
    }
    return lockManager.request(`easyboost-ege-mock-preflight:${name}`, async () => {
      const evidence = evidenceFor(form, manifest);
      if (await cacheReady(form, manifest)) return evidence;
      await cacheStorage.delete?.(name);
      const cache = await cacheStorage.open(name);
      try {
        for (const asset of manifest) {
          const response = await fetcher(asset.path, { cache: 'no-store', credentials: 'same-origin' });
          const cacheCopy = response.clone();
          await verifyResponse(response, asset, digest);
          await cache.put(egeMockAssetPlaybackUrl(form, asset.path), cacheCopy);
        }
      } catch (error) {
        await cacheStorage.delete?.(name);
        throw error;
      }
      return evidence;
    });
  }

  async function isReady(form, evidence) {
    const manifest = egeMockWrittenAssetManifest(form);
    if (!hasFormEvidence(form, manifest, evidence)) return false;
    return Boolean(await playbackControl()) && cacheReady(form, manifest);
  }

  return Object.freeze({ isReady, preflight, assetUrl: egeMockAssetPlaybackUrl });
}

export {
  CACHE_PREFIX, controllingServiceWorkerSupportsExactAssets, createEgeMockAssetPreflight,
  egeMockAssetCacheName, egeMockAssetPlaybackUrl, egeMockExactAssetUrl,
  egeMockWrittenAssetManifest,
};
