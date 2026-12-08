import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const SALT_BYTES = 16;
const KEY_BYTES = 32;
// Each derivation uses about 64 MiB with these parameters. The router caps simultaneous work.
const COST = { N: 2 ** 16, r: 8, p: 2, maxmem: 72 * 1024 * 1024 };
const SCHEME = 'scrypt-65536-8-2';
const LOGIN_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_]{2,31}$/u;
const HASH_PATTERN = /^scrypt-65536-8-2:([0-9a-f]{32}):([0-9a-f]{64})$/u;
const DUMMY_SALT = randomBytes(SALT_BYTES);
const DUMMY_HASH = Buffer.alloc(KEY_BYTES);
const MAX_OPERATIONS = 2;

export function validAisyPasswordCredential(login, passwordHash) {
  return typeof login === 'string' && login === login.toLowerCase() && LOGIN_PATTERN.test(login)
    && typeof passwordHash === 'string' && HASH_PATTERN.test(passwordHash);
}

export function parseAisyCredentials(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 2
    || typeof body.login !== 'string' || typeof body.password !== 'string') return null;
  const login = body.login.trim();
  const password = body.password;
  if (!LOGIN_PATTERN.test(login) || password.length < 12 || password.length > 256 || !password.isWellFormed()) return null;
  const characters = Array.from(password).length;
  return characters < 12 || characters > 128 ? null : { login: login.toLowerCase(), password };
}

export function createAisyPasswordService() {
  let inFlight = 0;

  async function run(operation) {
    if (inFlight >= MAX_OPERATIONS) throw new Error('AISY_KDF_BUSY');
    inFlight += 1;
    try {
      return await operation();
    } finally {
      inFlight -= 1;
    }
  }

  return {
    hash(password) {
      return run(async () => {
        const salt = randomBytes(SALT_BYTES);
        const key = await derive(password, salt, KEY_BYTES, COST);
        return [SCHEME, salt.toString('hex'), key.toString('hex')].join(':');
      });
    },
    verify(password, encodedHash) {
      return run(async () => {
        const parts = HASH_PATTERN.exec(encodedHash || '');
        const salt = parts ? Buffer.from(parts[1], 'hex') : DUMMY_SALT;
        const expected = parts ? Buffer.from(parts[2], 'hex') : DUMMY_HASH;
        const computed = await derive(password, salt, KEY_BYTES, COST);
        return timingSafeEqual(computed, expected) && parts !== null;
      });
    },
  };
}
