/* Cloudflare overwrites X-Forwarded-Proto with the visitor's protocol. The origin
   itself remains HTTP, including readiness probes that carry no forwarded header. */
export function createCanonicalHttpsRedirect({ isProduction, appUrl }) {
  const configuredUrl = new URL(appUrl);
  const enabled = isProduction && configuredUrl.protocol === 'https:';
  const origin = configuredUrl.origin;

  return function redirectCanonicalHttps(req, res, next) {
    if (!enabled) return next();

    const forwardedProtocol = req.get('x-forwarded-proto');
    const trustProxy = req.app.get('trust proxy fn');
    if (typeof forwardedProtocol !== 'string'
      || forwardedProtocol.trim().toLowerCase() !== 'http'
      || typeof trustProxy !== 'function'
      || !trustProxy(req.socket.remoteAddress, 0)) return next();

    let pathAndQuery = req.originalUrl || '/';
    if (!pathAndQuery.startsWith('/')) {
      // Absolute-form proxy requests still cannot supply the redirect authority.
      try {
        const requestedUrl = new URL(pathAndQuery);
        pathAndQuery = requestedUrl.pathname.startsWith('/')
          ? requestedUrl.pathname + requestedUrl.search
          : '/';
      } catch { pathAndQuery = '/'; }
    }
    // Concatenate rather than resolve: a leading // remains a path on our origin.
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    return res.redirect(308, origin + pathAndQuery);
  };
}
