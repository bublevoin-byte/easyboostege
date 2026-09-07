import assert from 'node:assert/strict';
import { once } from 'node:events';
import net from 'node:net';
import test from 'node:test';
import { createLoopbackTransportGate } from '../e2e/loopback-transport-gate.js';

async function connect(port) {
  const socket = net.connect({ host: '127.0.0.1', port });
  await once(socket, 'connect');
  return socket;
}

async function exchange(socket, bytes) {
  const chunks = [];
  let length = 0;
  const received = new Promise((resolve, reject) => {
    const onError = error => { socket.off('data', onData); reject(error); };
    const onData = chunk => {
      chunks.push(chunk);
      length += chunk.length;
      if (length < bytes.length) return;
      socket.off('data', onData);
      socket.off('error', onError);
      resolve(Buffer.concat(chunks));
    };
    socket.on('data', onData);
    socket.once('error', onError);
  });
  socket.write(bytes);
  return received;
}

test('the loopback gate cuts existing and new traffic, restores exact bytes and closes only owned transport', {
  timeout: 5_000,
}, async () => {
  const upstreamSockets = new Set();
  const upstreamChunks = [];
  let upstreamConnections = 0;
  const upstream = net.createServer(socket => {
    upstreamConnections += 1;
    upstreamSockets.add(socket);
    socket.on('data', bytes => upstreamChunks.push(bytes));
    socket.on('error', () => {});
    socket.once('close', () => upstreamSockets.delete(socket));
    socket.pipe(socket);
  });
  let gate;
  const clients = [];
  try {
    upstream.listen(0, '127.0.0.1');
    await once(upstream, 'listening');
    gate = await createLoopbackTransportGate({ upstreamPort: upstream.address().port });
    const client = await connect(gate.port);
    clients.push(client);
    const request = Buffer.from('GET /health/ready HTTP/1.1\r\nHost: learner.example:4321\r\nCookie: test_session=opaque\r\n\r\n');
    assert.deepEqual(await exchange(client, request), request, 'raw request and response bytes must be unchanged');
    assert.deepEqual(Buffer.concat(upstreamChunks), request, 'the upstream receives the original origin and cookie headers');
    const forwarded = gate.forwardedBytes;
    const existingClosed = once(client, 'close');
    await gate.setOffline(true);
    await existingClosed;

    const denied = net.connect({ host: '127.0.0.1', port: gate.port });
    clients.push(denied);
    const deniedClosed = new Promise(resolve => denied.once('close', resolve));
    denied.on('error', () => {});
    denied.on('connect', () => denied.end('MUST-NOT-REACH-UPSTREAM'));
    await deniedClosed;
    assert.equal(upstreamConnections, 1, 'offline connection attempts must not create an upstream connection');
    assert.equal(gate.forwardedBytes, forwarded, 'offline attempts must not forward any bytes');
    assert.deepEqual(Buffer.concat(upstreamChunks), request, 'offline traffic must not reach the backend');

    await gate.setOffline(false);
    const restored = await connect(gate.port);
    clients.push(restored);
    const binary = Buffer.from([0, 255, 13, 10, 128, 1]);
    assert.deepEqual(await exchange(restored, binary), binary, 'restored transport remains byte transparent');
    const restoredClosed = once(restored, 'close');
    await gate.close();
    await restoredClosed;
    await gate.close();
    await assert.rejects(connect(gate.port), { code: 'ECONNREFUSED' });
    const direct = await connect(upstream.address().port);
    clients.push(direct);
    assert.deepEqual(await exchange(direct, binary), binary, 'closing the gate must leave the independent backend alive');
  } finally {
    for (const client of clients) client.destroy();
    await gate?.close();
    for (const socket of upstreamSockets) socket.destroy();
    await new Promise(resolve => upstream.close(resolve));
  }
});

test('the loopback gate rejects invalid upstream ports before opening a listener', async () => {
  for (const upstreamPort of [undefined, null, '80', 0, -1, 65_536, 1.5, NaN, Infinity]) {
    await assert.rejects(createLoopbackTransportGate({ upstreamPort }), TypeError);
  }
});
