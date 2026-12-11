import { createHmac, randomUUID } from 'node:crypto';
import { isIP } from 'node:net';

const FORM_SPREE_ENDPOINT = 'https://formspree.io/f/xnjekjdq';
const RATE_LIMIT = 3;
const WINDOW_MS = 15 * 60 * 1000;
const MAX_BODY_BYTES = 16 * 1024;
const RATE_LIMIT_SCRIPT = `
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
local count = redis.call('ZCARD', KEYS[1])
if count >= limit then
  local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
  return {0, math.max(1, math.ceil((window - (now - tonumber(oldest[2]))) / 1000))}
end
redis.call('ZADD', KEYS[1], now, ARGV[4])
redis.call('PEXPIRE', KEYS[1], window)
return {1, count + 1}
`;

function respond(res, status, body, headers = {}) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    return res.status(status).json(body);
  }
  res.statusCode = status;
  return res.end(JSON.stringify(body));
}

async function requestBody(req) {
  if (req.body !== undefined) {
    const encoded = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    if (Buffer.byteLength(encoded || '', 'utf8') > MAX_BODY_BYTES) throw new Error('Request body too large');
    if (typeof req.body === 'string') return JSON.parse(req.body);
    return req.body;
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > MAX_BODY_BYTES) throw new Error('Request body too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function validSubmission(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const { name, email, message, _gotcha: honeypot = '' } = body;
  if (typeof name !== 'string' || typeof email !== 'string' || typeof message !== 'string'
      || typeof honeypot !== 'string') return null;
  const cleanName = name.trim();
  const cleanEmail = email.trim();
  const cleanMessage = message.trim();
  if (!cleanName || cleanName.length > 100 || cleanEmail.length > 254
      || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)
      || cleanMessage.length < 10 || cleanMessage.length > 5000
      || honeypot.length > 200) return null;
  return { name: cleanName, email: cleanEmail, message: cleanMessage, _gotcha: honeypot };
}

function clientIp(req) {
  const forwarded = req.headers['x-vercel-forwarded-for'] || req.headers['x-forwarded-for'];
  if (typeof forwarded !== 'string') return null;
  const addresses = forwarded.split(',').map(value => value.trim()).filter(value => isIP(value));
  return addresses.at(-1) || null;
}

async function checkRateLimit(req) {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  const secret = process.env.CONTACT_IP_HASH_SECRET;
  const ip = clientIp(req);
  if (!url || !token || !secret || !ip) throw new Error('Contact limiter is not configured');

  const key = createHmac('sha256', secret).update(ip).digest('hex');
  const endpoint = `${url.replace(/\/+$/, '')}/pipeline`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify([['EVAL', RATE_LIMIT_SCRIPT, '1', `contact:rate:${key}`, String(Date.now()), String(WINDOW_MS), String(RATE_LIMIT), randomUUID()]]),
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error('Contact limiter request failed');
  const data = await response.json();
  const result = data?.[0]?.result;
  if (!Array.isArray(result) || result.length !== 2
      || ![0, 1].includes(result[0]) || !Number.isSafeInteger(result[1])
      || result[1] < 0 || (result[0] === 0 && result[1] < 1)) {
    throw new Error('Contact limiter returned an invalid response');
  }
  return { allowed: result[0] === 1, retryAfter: result[1] };
}

export default async function contact(req, res) {
  if (req.method !== 'POST') {
    return respond(res, 405, { error: 'Method not allowed.' }, { Allow: 'POST' });
  }

  let body;
  try {
    body = await requestBody(req);
  } catch {
    return respond(res, 400, { error: 'Submit a valid contact form.' });
  }
  const submission = validSubmission(body);
  if (!submission) return respond(res, 400, { error: 'Check the contact form fields and try again.' });

  let limit;
  try {
    limit = await checkRateLimit(req);
  } catch {
    return respond(res, 503, { error: 'Contact submissions are temporarily unavailable.' });
  }
  if (!limit.allowed) {
    return respond(res, 429, { error: 'Too many recent contact attempts.' }, { 'Retry-After': String(limit.retryAfter) });
  }

  try {
    const response = await fetch(FORM_SPREE_ENDPOINT, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(submission),
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return respond(res, 502, { error: 'The contact provider could not accept this message.' });
  } catch {
    return respond(res, 502, { error: 'The contact provider could not accept this message.' });
  }
  return respond(res, 200, { ok: true });
}
