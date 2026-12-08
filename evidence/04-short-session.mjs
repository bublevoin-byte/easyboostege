import { ServerResponse } from 'node:http';
import { registerHooks } from 'node:module';

// Test-only preload. Keep the ordinary server entry point, route and store.
const port = Number(process.env.PORT);
if (process.env.NODE_ENV !== 'test' || process.env.VK_ID_MODE !== 'local'
  || process.env.DATABASE_PROVIDER !== 'file'
  || !Number.isInteger(port) || port < 1024 || port > 65535
  || process.env.APP_URL !== 'http://127.0.0.1:' + port
  || typeof process.send !== 'function') {
  throw new Error('SHORT_SESSION_FIXTURE_OUTSIDE_LOOPBACK');
}

const duration = 35_000;
const serverUrl = new URL('../server.js', import.meta.url).href;
const productOption = 'androidSessionTtlMs: Math.min(config.sessionDays * 86_400_000, 8 * 60 * 60 * 1000)';
registerHooks({
  load(url, context, nextLoad) {
    const loaded = nextLoad(url, context);
    if (url !== serverUrl) return loaded;
    const source = typeof loaded.source === 'string' ? loaded.source : Buffer.from(loaded.source).toString('utf8');
    if (source.split(productOption).length !== 2) throw new Error('SHORT_SESSION_FIXTURE_SERVER_OPTION_CHANGED');
    return { ...loaded, source: source.replace(productOption, 'androidSessionTtlMs: ' + duration) };
  },
});

const end = ServerResponse.prototype.end;
ServerResponse.prototype.end = function observeShortSession(...args) {
  if (this.statusCode === 201 && this.req?.method === 'POST'
    && this.req.url === '/api/v1/auth/android/redeem') {
    try {
      const expiresAt = JSON.parse(String(args[0])).expiresAt;
      const remaining = expiresAt - Date.now();
      if (Number.isSafeInteger(expiresAt) && remaining > 0 && remaining <= duration && process.connected) {
        process.send({ stage: 'short-session-issued', expiresAt, duration }, () => {});
      }
    } catch {
      // The driver requires the expiry event. Keep any unrelated body out of evidence.
    }
  }
  return end.apply(this, args);
};
