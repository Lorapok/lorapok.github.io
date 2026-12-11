import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { handleRequest, purgeExpiredDeliveries } from '../src/index.js';
import { PRODUCTS } from '../src/products.js';

const NOW = 1797018000;
const SIGNING_KEY = 'test-only-signing-key-with-at-least-32-characters';
const EVENT_ID = 'a'.repeat(64);
const VISITOR_ID = 'b'.repeat(64);
const FBP = 'fb.1.1797018000000.123456789012';
const AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36';

function database() {
  const rows = new Map();
  const consents = new Map();
  const quotas = new Map();
  return {
    rows, consents, quotas,
    prepare(sql) {
      return { bind(...args) {
        return {
          async run() {
            if (sql.startsWith('INSERT OR IGNORE INTO event_quota')) {
              const [product, id, window_start] = args;
              const key = `${product}:${id}`;
              if (quotas.has(key)) return { meta: { changes: 0 } };
              quotas.set(key, { window_start, event_count: 0 });
              return { meta: { changes: 1 } };
            }
            if (sql.startsWith('UPDATE event_quota')) {
              const [cutoff, , now, product, id] = args;
              const row = quotas.get(`${product}:${id}`);
              if (!row || (row.window_start > cutoff && row.event_count >= 20)) return { meta: { changes: 0 } };
              if (row.window_start <= cutoff) { row.window_start = now; row.event_count = 1; }
              else row.event_count += 1;
              return { meta: { changes: 1 } };
            }
            if (sql.startsWith('DELETE FROM event_quota')) {
              let changes = 0;
              for (const [key, row] of quotas) if (row.window_start < args[0] && changes < 500) { quotas.delete(key); changes++; }
              return { meta: { changes } };
            }
            if (sql.startsWith('INSERT INTO consents')) {
              const [product, id, granted_at, expires_at] = args;
              consents.set(`${product}:${id}`, { granted_at, expires_at });
              return { meta: { changes: 1 } };
            }
            if (sql.startsWith('DELETE FROM consents WHERE product')) {
              const existed = consents.delete(`${args[0]}:${args[1]}`);
              return { meta: { changes: Number(existed) } };
            }
            if (sql.startsWith('DELETE FROM consents WHERE rowid')) {
              let changes = 0;
              for (const [key, row] of consents) if (row.expires_at < args[0] && changes < 500) { consents.delete(key); changes++; }
              return { meta: { changes } };
            }
            if (sql.startsWith('INSERT')) {
              const [product, id, name, status, locked, created] = args;
              const key = `${product}:${id}`;
              if (rows.has(key)) return { meta: { changes: 0 } };
              rows.set(key, { event_name: name, status, locked_until: locked, created_at: created });
              return { meta: { changes: 1 } };
            }
            if (sql.startsWith("UPDATE deliveries SET status = 'pending'")) {
              const [locked, product, id, now] = args;
              const row = rows.get(`${product}:${id}`);
              if (!row || row.status === 'sent' || row.locked_until >= now) return { meta: { changes: 0 } };
              Object.assign(row, { status: 'pending', locked_until: locked });
              return { meta: { changes: 1 } };
            }
            if (sql.startsWith('UPDATE deliveries SET status = ?')) {
              const [status, locked, sent, product, id] = args;
              Object.assign(rows.get(`${product}:${id}`), { status, locked_until: locked, sent_at: sent });
              return { meta: { changes: 1 } };
            }
            if (sql.startsWith('DELETE FROM deliveries')) {
              const cutoff = args[0];
              let changes = 0;
              for (const [key, row] of rows) {
                if (row.created_at < cutoff && changes < 500) { rows.delete(key); changes++; }
              }
              return { meta: { changes } };
            }
            throw new Error(`Unexpected SQL: ${sql}`);
          },
          async first() {
            if (!sql.startsWith('SELECT')) throw new Error(`Unexpected SQL: ${sql}`);
            if (sql.includes('FROM consents')) return consents.get(`${args[0]}:${args[1]}`) || null;
            return rows.get(`${args[0]}:${args[1]}`) || null;
          },
        };
      } };
    },
  };
}

function environment() {
  return { PRODUCT_HMAC_LORAHOST: SIGNING_KEY, META_CAPI_TOKEN_LORAHOST: 'test-only-meta-token', DELIVERIES: database() };
}

function validEvent() {
  return {
    product: 'lorahost', visitor_id: VISITOR_ID, event_name: 'PageView', event_id: EVENT_ID,
    event_time: NOW, event_source_url: 'https://lorahost.tech/hosting',
    client_user_agent: AGENT, fbp: FBP,
    consent: { purpose: 'marketing', source: 'first-party-server', granted_at: NOW - 60, expires_at: NOW + 3600 },
  };
}

function signedRequest(event = validEvent(), { timestamp = NOW, signature = true, body = JSON.stringify(event), path = '/v1/events' } = {}) {
  const digest = createHmac('sha256', SIGNING_KEY).update(`${timestamp}.${body}`).digest('hex');
  return new Request(`https://marketing.lorapok.tech${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-lorapok-product': 'lorahost',
      'x-lorapok-timestamp': String(timestamp),
      'x-lorapok-signature': `sha256=${signature ? digest : '0'.repeat(64)}`,
    },
    body,
  });
}

async function code(response) { return (await response.json()).code; }

test('LoraHost product paths cover reviewed public pages and exclude private routes', () => {
  assert.equal(PRODUCTS.lorahost.paths.length, 36);
  assert.ok(PRODUCTS.lorahost.paths.includes('/bn/guides/wordpress-launch'));
  assert.ok(PRODUCTS.lorahost.paths.includes('/legal/privacy'));
  assert.ok(!PRODUCTS.lorahost.paths.includes('/account'));
});

async function grant(env, now = NOW) {
  const request = signedRequest({ product: 'lorahost', visitor_id: VISITOR_ID, action: 'grant' }, { timestamp: now, path: '/v1/consents' });
  const response = await handleRequest(request, env, { now });
  assert.equal(response.status, 200);
  return (await response.json()).consent;
}

test('health is public, event ingestion has no browser CORS and fails closed when unconfigured', async () => {
  assert.equal((await handleRequest(new Request('https://marketing.lorapok.tech/health'), {})).status, 200);
  assert.equal((await handleRequest(new Request('https://marketing.lorapok.tech/v1/events'), {})).status, 404);
  const response = await handleRequest(signedRequest(), {}, { now: NOW });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('access-control-allow-origin'), null);
});

test('requires product HMAC, current timestamp and bounded JSON before any Meta call', async () => {
  const env = environment();
  let calls = 0;
  const options = { now: NOW, fetchImpl: async () => { calls++; return new Response('{}'); } };
  assert.equal((await handleRequest(signedRequest(validEvent(), { signature: false }), env, options)).status, 401);
  assert.equal((await handleRequest(signedRequest(validEvent(), { timestamp: NOW - 301 }), env, options)).status, 401);
  assert.equal((await handleRequest(signedRequest(validEvent(), { body: ' '.repeat(4097) }), env, options)).status, 413);
  const unknown = signedRequest(); unknown.headers.set('x-lorapok-product', 'toString');
  assert.equal((await handleRequest(unknown, env, options)).status, 401);
  assert.equal(calls, 0);
});

test('rejects identity fields, private URLs, expired consent and non-opaque identifiers', async () => {
  const env = environment();
  await grant(env);
  const options = { now: NOW, fetchImpl: async () => { throw new Error('must not call Meta'); } };
  for (const change of [
    (event) => { event.email = 'customer@example.com'; },
    (event) => { event.event_source_url = 'https://lorahost.tech/account'; },
    (event) => { event.event_source_url = 'https://lorahost.tech/hosting?email=private'; },
    (event) => { event.event_source_url = 'https://other.lorapok.tech/hosting'; },
    (event) => { event.consent.expires_at = NOW; },
    (event) => { event.consent.source = 'browser-claim'; },
    (event) => { event.event_id = 'invoice-123'; },
    (event) => { event.event_name = 'Purchase'; },
    (event) => { event.client_user_agent = 'email@example.com'; },
    (event) => { event.fbp = 'customer@example.com'; },
  ]) {
    const event = validEvent(); change(event);
    const response = await handleRequest(signedRequest(event), env, options);
    assert.equal(response.status, 400, JSON.stringify(event));
    assert.equal(await code(response), 'invalid_event');
  }
  assert.equal(env.DELIVERIES.rows.size, 0);
});

test('forwards only reviewed PageView fields to the existing per-product dataset and deduplicates', async () => {
  const env = environment();
  const consent = await grant(env);
  const sent = [];
  const options = { now: NOW, fetchImpl: async (url, init) => {
    sent.push({ url, init });
    return Response.json({ events_received: 1 });
  } };
  const first = await handleRequest(signedRequest({ ...validEvent(), consent }), env, options);
  assert.equal(first.status, 202);
  assert.equal(await code(first), 'accepted');
  assert.equal((await handleRequest(signedRequest({ ...validEvent(), consent }), env, options)).status, 202);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, 'https://graph.facebook.com/v27.0/1192690359953127/events');
  assert.equal(sent[0].init.headers.authorization, 'Bearer test-only-meta-token');
  assert.deepEqual(JSON.parse(sent[0].init.body), { data: [{
    event_name: 'PageView', event_time: NOW, event_id: EVENT_ID,
    action_source: 'website', event_source_url: 'https://lorahost.tech/hosting',
    user_data: { client_user_agent: AGENT, fbp: FBP },
  }] });
  assert.equal(env.DELIVERIES.rows.get(`lorahost:${EVENT_ID}`).status, 'sent');
});

test('Meta failures return a generic error and allow a signed retry with the same deduplication ID', async () => {
  const env = environment();
  const consent = await grant(env);
  const failed = await handleRequest(signedRequest({ ...validEvent(), consent }), env, { now: NOW, fetchImpl: async () => Response.json({ error: { message: 'private Meta diagnostic' } }, { status: 400 }) });
  assert.equal(failed.status, 502);
  assert.equal(await code(failed), 'delivery_failed');
  assert.equal(env.DELIVERIES.rows.get(`lorahost:${EVENT_ID}`).status, 'failed');
  const recovered = await handleRequest(signedRequest({ ...validEvent(), consent }), env, { now: NOW + 1, fetchImpl: async () => Response.json({ events_received: 1 }) });
  assert.equal(recovered.status, 202);
  assert.equal(env.DELIVERIES.rows.get(`lorahost:${EVENT_ID}`).status, 'sent');
});

test('D1 failures are generic and expired ledger rows are purged in bounded batches', async () => {
  const env = environment();
  env.DELIVERIES.prepare = () => { throw new Error('private database diagnostic'); };
  const response = await handleRequest(signedRequest(), env, { now: NOW });
  assert.equal(response.status, 503);
  assert.equal(await code(response), 'storage_unavailable');
  const db = database();
  for (let i = 0; i < 510; i++) db.rows.set(`lorahost:${i}`, { created_at: NOW - 8 * 24 * 60 * 60 });
  db.rows.set('lorahost:current', { created_at: NOW });
  assert.equal(await purgeExpiredDeliveries({ DELIVERIES: db }, NOW), 500);
  assert.equal(db.rows.size, 11);
  assert.equal(await purgeExpiredDeliveries({ DELIVERIES: db }, NOW), 10);
  assert.equal(db.rows.size, 1);
});

test('consent is server recorded, revocable, expired and required before delivery', async () => {
  const env = environment();
  const send = async (event = validEvent()) => handleRequest(signedRequest(event), env, { now: NOW, fetchImpl: async () => { throw new Error('must not call Meta'); } });
  assert.equal((await send()).status, 403);
  const consent = await grant(env);
  assert.equal((await send()).status, 403, 'a matching client assertion alone is insufficient');
  assert.equal((await send({ ...validEvent(), consent, event_source_url: 'https://lorahost.tech/account' })).status, 400);
  const statusRequest = () => signedRequest({ product: 'lorahost', visitor_id: VISITOR_ID, action: 'status' }, { path: '/v1/consents' });
  assert.deepEqual((await (await handleRequest(statusRequest(), env, { now: NOW })).json()).consent, consent);
  const expiredStatus = signedRequest({ product: 'lorahost', visitor_id: VISITOR_ID, action: 'status' }, { timestamp: consent.expires_at, path: '/v1/consents' });
  assert.equal(await code(await handleRequest(expiredStatus, env, { now: consent.expires_at })), 'not_granted');
  const revoke = signedRequest({ product: 'lorahost', visitor_id: VISITOR_ID, action: 'revoke' }, { path: '/v1/consents' });
  assert.equal((await handleRequest(revoke, env, { now: NOW })).status, 200);
  assert.equal((await send({ ...validEvent(), consent })).status, 403);
  assert.equal(await code(await handleRequest(statusRequest(), env, { now: NOW })), 'not_granted');
  assert.equal(env.DELIVERIES.rows.size, 0);
  assert.equal((await handleRequest(signedRequest({ product: 'lorahost', visitor_id: 'x', action: 'grant' }, { path: '/v1/consents' }), env, { now: NOW })).status, 400);
  assert.equal((await handleRequest(signedRequest({ product: 'lorahost', visitor_id: VISITOR_ID, action: 'grant', email: 'a@example.com' }, { path: '/v1/consents' }), env, { now: NOW })).status, 400);
  env.DELIVERIES.consents.set('lorahost:expired', { granted_at: NOW - 1000, expires_at: NOW - 1 });
  await purgeExpiredDeliveries(env, NOW);
  assert.equal(env.DELIVERIES.consents.has('lorahost:expired'), false);
});

test('server caps one visitor at twenty events per minute', async () => {
  const env = environment();
  const consent = await grant(env);
  let metaCalls = 0;
  for (let index = 0; index < 21; index++) {
    const event = { ...validEvent(), consent, event_id: index.toString(16).padStart(64, '0') };
    const response = await handleRequest(signedRequest(event), env, { now: NOW, fetchImpl: async () => { metaCalls++; return Response.json({ events_received: 1 }); } });
    assert.equal(response.status, index < 20 ? 202 : 429, `event ${index}`);
  }
  assert.equal(metaCalls, 20);
  assert.equal(env.DELIVERIES.rows.size, 20);
});
