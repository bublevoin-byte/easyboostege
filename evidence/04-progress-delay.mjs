import { ServerResponse } from 'node:http';

// Loaded by the local fixture runner only, in the private loopback process.
const port = Number(process.env.PORT);
if (process.env.NODE_ENV !== 'test' || process.env.VK_ID_MODE !== 'local'
  || !Number.isInteger(port) || port < 1024 || port > 65535
  || process.env.APP_URL !== 'http://127.0.0.1:' + port
  || typeof process.send !== 'function') {
  throw new Error('PROGRESS_DELAY_FIXTURE_OUTSIDE_LOOPBACK');
}

let armed = false;
let pending = null;
const originalEnd = ServerResponse.prototype.end;

function report(message) {
  if (process.connected) process.send(message, () => {});
}

ServerResponse.prototype.end = function fixtureEnd(...args) {
  const request = this.req;
  if (!armed || pending || request?.method !== 'GET' || request.url !== '/api/v1/progress'
    || this.statusCode !== 200 || !/^Bearer ad1_[A-Za-z0-9_-]{43}$/u.test(request.headers.authorization || '')) {
    return originalEnd.apply(this, args);
  }

  armed = false;
  pending = reason => {
    clearTimeout(limit);
    pending = null;
    const attempted = !this.destroyed && !this.writableEnded;
    if (!attempted) return report({ stage: 'progress-released', attempted, flushed: false, reason });
    const onFinish = () => complete(true);
    const onClose = () => complete(false);
    const complete = flushed => {
      this.removeListener('finish', onFinish);
      this.removeListener('close', onClose);
      report({ stage: 'progress-released', attempted, flushed, reason });
    };
    this.once('finish', onFinish);
    this.once('close', onClose);
    originalEnd.apply(this, args);
  };
  const limit = setTimeout(() => pending?.('timeout'), 15_000);
  limit.unref();
  report({ stage: 'progress-held', status: 200 });
  return this;
};

process.on('message', message => {
  if (message?.operation === 'hold-progress' && !pending && !armed) {
    armed = true;
    report({ stage: 'progress-armed' });
  } else if (message?.operation === 'release-progress' && pending) {
    pending('requested');
  } else {
    report({ stage: 'progress-control-unavailable' });
  }
});
