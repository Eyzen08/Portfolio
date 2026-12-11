import test from 'node:test';
import assert from 'node:assert/strict';

const VALID = { name: 'EJ Medilo', email: 'ej@example.com', message: 'A project inquiry with enough detail.', _gotcha: '' };
const ENVIRONMENT = ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'CONTACT_IP_HASH_SECRET'];

test('contact endpoint shares an IP limit, forwards only allowed submissions, and fails closed', async t => {
  const savedEnvironment = new Map(ENVIRONMENT.map(name => [name, process.env[name]]));
  const savedFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
  t.after(() => {
    for (const [name, value] of savedEnvironment) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    if (savedFetch) Object.defineProperty(globalThis, 'fetch', savedFetch);
    else delete globalThis.fetch;
  });

  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token';
  process.env.CONTACT_IP_HASH_SECRET = 'test-hmac-secret';
  const buckets = new Map();
  const redisKeys = [];
  const forwarded = [];
  let providerStatus = 200;
  let providerUnavailable = false;
  let limiterUnavailable = false;
  globalThis.fetch = async (url, options) => {
    if (url === 'https://redis.example/pipeline') {
      if (limiterUnavailable) throw new Error('Redis unavailable');
      assert.equal(options.headers.Authorization, 'Bearer test-token');
      const [command] = JSON.parse(options.body);
      assert.equal(command[0], 'EVAL');
      assert.equal(command[2], '1');
      assert.match(command[1], /ZREMRANGEBYSCORE/);
      const key = command[3];
      const now = Number(command[4]);
      redisKeys.push(key);
      const attempts = (buckets.get(key) || []).filter(timestamp => timestamp > now - 900_000);
      if (attempts.length >= 3) {
        const retryAfter = Math.max(1, Math.ceil((900_000 - (now - attempts[0])) / 1000));
        buckets.set(key, attempts);
        return { ok: true, json: async () => [{ result: [0, retryAfter] }] };
      }
      attempts.push(now);
      buckets.set(key, attempts);
      return { ok: true, json: async () => [{ result: [1, attempts.length] }] };
    }
    assert.equal(url, 'https://formspree.io/f/xnjekjdq');
    if (providerUnavailable) throw new Error('Formspree unavailable');
    forwarded.push(JSON.parse(options.body));
    return { ok: providerStatus < 400, status: providerStatus };
  };

  const firstInstance = (await import('../api/contact.js?contact-instance-a')).default;
  const secondInstance = (await import('../api/contact.js?contact-instance-b')).default;
  const makeResponse = () => ({
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    end(value) { this.body = JSON.parse(value); return this; },
  });
  const send = async (handler, body, ip = '203.0.113.8') => {
    const res = makeResponse();
    await handler({ method: 'POST', headers: { 'x-vercel-forwarded-for': ip }, body }, res);
    return res;
  };

  assert.equal((await send(firstInstance, '{invalid')).statusCode, 400);
  assert.equal((await send(firstInstance, { ...VALID, email: 'not-an-email' })).statusCode, 400);
  assert.equal((await send(firstInstance, 'x'.repeat(16_385))).statusCode, 400);
  assert.equal(redisKeys.length, 0, 'Invalid requests do not reach the limiter');

  for (const [index, handler] of [firstInstance, secondInstance, firstInstance].entries()) {
    const response = await send(handler, VALID);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body, { ok: true });
    assert.deepEqual(forwarded[index], VALID);
  }
  assert.equal(new Set(redisKeys).size, 1, 'Separate function instances use the same hashed-IP key');
  assert.ok(!redisKeys[0].includes('203.0.113.8'), 'The Redis key does not expose the client IP');
  const limited = await send(secondInstance, VALID);
  assert.equal(limited.statusCode, 429);
  assert.match(limited.headers['Retry-After'], /^\d+$/);
  assert.equal(forwarded.length, 3, 'Rate-limited attempts are not forwarded');

  providerStatus = 500;
  const providerError = await send(firstInstance, VALID, '198.51.100.4');
  assert.equal(providerError.statusCode, 502);
  assert.equal(forwarded.length, 4);

  providerUnavailable = true;
  const providerUnavailableResponse = await send(firstInstance, VALID, '198.51.100.6');
  assert.equal(providerUnavailableResponse.statusCode, 502);
  assert.equal(forwarded.length, 4);

  delete process.env.CONTACT_IP_HASH_SECRET;
  const missingSecret = await send(firstInstance, VALID, '198.51.100.7');
  assert.equal(missingSecret.statusCode, 503);
  assert.equal(forwarded.length, 4);
  process.env.CONTACT_IP_HASH_SECRET = 'test-hmac-secret';

  limiterUnavailable = true;
  const unavailable = await send(firstInstance, VALID, '198.51.100.5');
  assert.equal(unavailable.statusCode, 503);
  assert.equal(forwarded.length, 4, 'Limiter failures never fall through to Formspree');

  limiterUnavailable = false;
  providerUnavailable = false;
  providerStatus = 200;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  process.env.KV_REST_API_URL = 'https://redis.example';
  process.env.KV_REST_API_TOKEN = 'test-token';
  const vercelIntegration = await send(firstInstance, VALID, '198.51.100.8');
  assert.equal(vercelIntegration.statusCode, 200, 'Vercel Upstash integration variables are supported');
  assert.equal(forwarded.length, 5);
});
