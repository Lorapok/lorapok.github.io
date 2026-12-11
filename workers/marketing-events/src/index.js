import { PRODUCTS } from './products.js';

const MAX_BODY_BYTES = 4096;
const MAX_CLOCK_SKEW_SECONDS = 300;
const MAX_CONSENT_SECONDS = 180 * 24 * 60 * 60;
const GRAPH_VERSION = 'v27.0';
const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };

function respond(status, code, extra = {}) {
  return new Response(JSON.stringify({ ok: status < 400, code, ...extra }), { status, headers: JSON_HEADERS });
}

function exactKeys(value, required) {
  return value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === required.length
    && required.every((key) => Object.hasOwn(value, key));
}

async function boundedBody(request) {
  if (Number(request.headers.get('content-length')) > MAX_BODY_BYTES) return null;
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > MAX_BODY_BYTES) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return null; }
}

async function signatureFor(secret, timestamp, raw) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}.${raw}`)));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function constantTimeEqual(expected, supplied) {
  if (typeof supplied !== 'string' || supplied.length !== expected.length) return false;
  let mismatch = 0;
  for (let i = 0; i < expected.length; i++) mismatch |= expected.charCodeAt(i) ^ supplied.charCodeAt(i);
  return mismatch === 0;
}

function validateEvent(input, product, now) {
  if (!exactKeys(input, ['product', 'visitor_id', 'event_name', 'event_id', 'event_time', 'event_source_url', 'client_user_agent', 'fbp', 'consent'])) return false;
  if (!/^[a-f0-9]{64}$/.test(input.visitor_id)) return false;
  if (input.event_name !== 'PageView' || !/^[a-f0-9]{64}$/.test(input.event_id)) return false;
  if (!Number.isInteger(input.event_time) || Math.abs(now - input.event_time) > MAX_CLOCK_SKEW_SECONDS) return false;
  if (typeof input.client_user_agent !== 'string' || input.client_user_agent.length < 12 || input.client_user_agent.length > 512 || /[\r\n@?&=]/.test(input.client_user_agent)) return false;
  if (typeof input.fbp !== 'string' || !/^fb\.1\.\d{13}\.[A-Za-z0-9]{4,128}$/.test(input.fbp)) return false;
  if (!exactKeys(input.consent, ['purpose', 'source', 'granted_at', 'expires_at'])) return false;
  const consent = input.consent;
  if (consent.purpose !== 'marketing' || consent.source !== 'first-party-server') return false;
  if (!Number.isInteger(consent.granted_at) || !Number.isInteger(consent.expires_at)
    || consent.granted_at > input.event_time || consent.expires_at <= input.event_time
    || consent.expires_at - consent.granted_at > MAX_CONSENT_SECONDS) return false;
  try {
    const url = new URL(input.event_source_url);
    if (url.origin !== product.origin || url.search || url.hash || url.username || url.password
      || !product.paths.includes(url.pathname) || url.href !== `${product.origin}${url.pathname}`) return false;
  } catch { return false; }
  return true;
}

async function consentRecord(db, product, visitorId, now) {
  const row = await db.prepare('SELECT granted_at, expires_at FROM consents WHERE product = ? AND visitor_id = ?')
    .bind(product, visitorId).first();
  return row && row.granted_at <= now && row.expires_at > now ? row : null;
}

async function consumeEventQuota(db, product, visitorId, now) {
  await db.prepare('INSERT OR IGNORE INTO event_quota (product, visitor_id, window_start, event_count) VALUES (?, ?, ?, 0)')
    .bind(product, visitorId, now).run();
  const cutoff = now - 60;
  const result = await db.prepare('UPDATE event_quota SET event_count = CASE WHEN window_start <= ? THEN 1 ELSE event_count + 1 END, window_start = CASE WHEN window_start <= ? THEN ? ELSE window_start END WHERE product = ? AND visitor_id = ? AND (window_start <= ? OR event_count < 20)')
    .bind(cutoff, cutoff, now, product, visitorId, cutoff).run();
  return result.meta?.changes === 1;
}

async function handleConsent(db, input, productId, now) {
  if (!exactKeys(input, ['product', 'visitor_id', 'action']) || input.product !== productId
    || !/^[a-f0-9]{64}$/.test(input.visitor_id)
    || !['grant', 'revoke', 'status'].includes(input.action)) return respond(400, 'invalid_consent');
  try {
    if (input.action === 'revoke') {
      await db.prepare('DELETE FROM consents WHERE product = ? AND visitor_id = ?').bind(productId, input.visitor_id).run();
      return respond(200, 'revoked');
    }
    if (input.action === 'grant') {
      const expires = now + MAX_CONSENT_SECONDS;
      await db.prepare('INSERT INTO consents (product, visitor_id, granted_at, expires_at) VALUES (?, ?, ?, ?) ON CONFLICT(product, visitor_id) DO UPDATE SET granted_at = excluded.granted_at, expires_at = excluded.expires_at')
        .bind(productId, input.visitor_id, now, expires).run();
      return respond(200, 'granted', { consent: { purpose: 'marketing', source: 'first-party-server', granted_at: now, expires_at: expires } });
    }
    const row = await consentRecord(db, productId, input.visitor_id, now);
    return row ? respond(200, 'granted', { consent: { purpose: 'marketing', source: 'first-party-server', granted_at: row.granted_at, expires_at: row.expires_at } }) : respond(200, 'not_granted');
  } catch { return respond(503, 'storage_unavailable'); }
}

async function claimEvent(db, product, event, now) {
  const key = [product, event.event_id];
  const insert = await db.prepare('INSERT OR IGNORE INTO deliveries (product, event_id, event_name, status, locked_until, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(...key, event.event_name, 'pending', now + 30, now).run();
  if (insert.meta?.changes === 1) return 'claimed';
  const existing = await db.prepare('SELECT event_name, status, locked_until FROM deliveries WHERE product = ? AND event_id = ?').bind(...key).first();
  if (!existing || existing.event_name !== event.event_name) return 'conflict';
  if (existing.status === 'sent') return 'duplicate';
  if (existing.status === 'pending' && existing.locked_until >= now) return 'busy';
  const retry = await db.prepare("UPDATE deliveries SET status = 'pending', locked_until = ? WHERE product = ? AND event_id = ? AND status != 'sent' AND locked_until < ?")
    .bind(now + 30, ...key, now).run();
  return retry.meta?.changes === 1 ? 'claimed' : 'busy';
}

async function markEvent(db, product, id, status, now) {
  await db.prepare('UPDATE deliveries SET status = ?, locked_until = ?, sent_at = ? WHERE product = ? AND event_id = ?')
    .bind(status, status === 'sent' ? 0 : now - 1, status === 'sent' ? now : null, product, id).run();
}

export async function handleRequest(request, env, { fetchImpl = fetch, now = Math.floor(Date.now() / 1000) } = {}) {
  const url = new URL(request.url);
  if (url.pathname === '/health' && request.method === 'GET' && !url.search) return respond(200, 'healthy');
  if (!['/v1/events', '/v1/consents'].includes(url.pathname) || request.method !== 'POST' || url.search) return respond(404, 'not_found');
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type') || '')) return respond(415, 'json_required');
  const productId = request.headers.get('x-lorapok-product');
  const product = Object.hasOwn(PRODUCTS, productId) ? PRODUCTS[productId] : null;
  if (!product) return respond(401, 'unauthorized');
  const signingKey = env[product.signingKeyBinding];
  if (typeof signingKey !== 'string' || signingKey.length < 32 || !env.DELIVERIES
    || (url.pathname === '/v1/events' && typeof env[product.metaTokenBinding] !== 'string')) return respond(503, 'not_configured');
  const timestamp = request.headers.get('x-lorapok-timestamp');
  const signature = request.headers.get('x-lorapok-signature');
  if (!/^\d{10}$/.test(timestamp || '') || Math.abs(now - Number(timestamp)) > MAX_CLOCK_SKEW_SECONDS || !/^sha256=[a-f0-9]{64}$/.test(signature || '')) return respond(401, 'unauthorized');
  const raw = await boundedBody(request);
  if (!raw) return respond(413, 'invalid_body');
  const expected = await signatureFor(signingKey, timestamp, raw);
  if (!constantTimeEqual(expected, signature.slice(7))) return respond(401, 'unauthorized');
  let event;
  try { event = JSON.parse(raw); } catch { return respond(400, 'invalid_event'); }
  if (url.pathname === '/v1/consents') return handleConsent(env.DELIVERIES, event, productId, now);
  if (event.product !== productId || !validateEvent(event, product, now)) return respond(400, 'invalid_event');
  try {
    const stored = await consentRecord(env.DELIVERIES, productId, event.visitor_id, now);
    if (!stored || stored.granted_at !== event.consent.granted_at || stored.expires_at !== event.consent.expires_at) return respond(403, 'consent_required');
    if (!await consumeEventQuota(env.DELIVERIES, productId, event.visitor_id, now)) return respond(429, 'rate_limited');
  } catch { return respond(503, 'storage_unavailable'); }
  let claim;
  try { claim = await claimEvent(env.DELIVERIES, productId, event, now); }
  catch { return respond(503, 'storage_unavailable'); }
  if (claim === 'duplicate') return respond(202, 'duplicate');
  if (claim !== 'claimed') return respond(409, claim === 'busy' ? 'retry_later' : 'event_conflict');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const result = await fetchImpl(`https://graph.facebook.com/${GRAPH_VERSION}/${product.datasetId}/events`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env[product.metaTokenBinding]}`, 'content-type': 'application/json' },
      body: JSON.stringify({ data: [{
        event_name: event.event_name,
        event_time: event.event_time,
        event_id: event.event_id,
        action_source: 'website',
        event_source_url: event.event_source_url,
        user_data: { client_user_agent: event.client_user_agent, fbp: event.fbp },
      }] }),
      signal: controller.signal,
    });
    const payload = await result.json().catch(() => ({}));
    if (!result.ok || payload.events_received !== 1) throw new Error('Meta did not accept the event');
    try { await markEvent(env.DELIVERIES, productId, event.event_id, 'sent', now); }
    catch { return respond(503, 'storage_unavailable'); }
    return respond(202, 'accepted');
  } catch {
    try { await markEvent(env.DELIVERIES, productId, event.event_id, 'failed', now); }
    catch { return respond(503, 'storage_unavailable'); }
    return respond(502, 'delivery_failed');
  } finally { clearTimeout(timer); }
}

export async function purgeExpiredDeliveries(env, now = Math.floor(Date.now() / 1000)) {
  if (!env.DELIVERIES) return 0;
  const result = await env.DELIVERIES.prepare('DELETE FROM deliveries WHERE rowid IN (SELECT rowid FROM deliveries WHERE created_at < ? ORDER BY created_at LIMIT 500)')
    .bind(now - 7 * 24 * 60 * 60).run();
  await env.DELIVERIES.prepare('DELETE FROM consents WHERE rowid IN (SELECT rowid FROM consents WHERE expires_at < ? ORDER BY expires_at LIMIT 500)')
    .bind(now).run();
  await env.DELIVERIES.prepare('DELETE FROM event_quota WHERE rowid IN (SELECT rowid FROM event_quota WHERE window_start < ? ORDER BY window_start LIMIT 500)')
    .bind(now - 7 * 24 * 60 * 60).run();
  return result.meta?.changes || 0;
}

export default {
  fetch: (request, env) => handleRequest(request, env),
  scheduled: (_event, env, ctx) => ctx.waitUntil(purgeExpiredDeliveries(env)),
};
