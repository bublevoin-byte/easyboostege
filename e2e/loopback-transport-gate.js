import net from 'node:net';

// WebKit's native offline emulation rejects requests before service-worker dispatch.
// This test-only TCP boundary models an unreachable application without changing browser
// properties, HTTP bytes, cookies, cached resources or the application's network logic.
export async function createLoopbackTransportGate({ upstreamPort }) {
  if (!Number.isInteger(upstreamPort) || upstreamPort < 1 || upstreamPort > 65_535) {
    throw new TypeError('upstreamPort must be an integer from 1 to 65535');
  }
  let offline = false;
  let closed = false;
  let closePromise;
  let forwardedBytes = 0;
  const pairs = new Set();
  const listener = net.createServer(client => {
    if (offline || closed) { client.destroy(); return; }
    const upstream = net.connect({ host: '127.0.0.1', port: upstreamPort });
    const pair = {
      destroy() {
        client.unpipe(upstream);
        upstream.unpipe(client);
        client.destroy();
        upstream.destroy();
      },
      closed: Promise.all([client, upstream].map(socket => (
        new Promise(resolve => socket.once('close', resolve))
      ))),
    };
    pairs.add(pair);
    pair.closed.then(() => pairs.delete(pair));
    for (const socket of [client, upstream]) {
      socket.on('error', () => pair.destroy());
      socket.once('close', () => pair.destroy());
      socket.on('data', bytes => { forwardedBytes += bytes.length; });
    }
    client.pipe(upstream);
    upstream.pipe(client);
  });
  await new Promise((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', resolve);
  });
  const port = listener.address().port;
  async function destroyConnections() {
    await Promise.all([...pairs].map(pair => { pair.destroy(); return pair.closed; }));
  }
  return {
    port,
    get forwardedBytes() { return forwardedBytes; },
    async setOffline(value) {
      if (typeof value !== 'boolean') throw new TypeError('offline must be a boolean');
      if (closed) throw new Error('The loopback transport gate is closed');
      offline = value;
      if (value) await destroyConnections();
    },
    close() {
      if (closePromise) return closePromise;
      closed = true;
      offline = true;
      closePromise = Promise.all([
        destroyConnections(),
        new Promise((resolve, reject) => listener.close(error => error ? reject(error) : resolve())),
      ]).then(() => undefined);
      return closePromise;
    },
  };
}
