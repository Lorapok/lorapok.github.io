import { decodeBase64Url } from "./auth.js";

function toBase64Url(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function createVapidJwt(audience, subject, privateKeyJwkOrBase64) {
  const header = toBase64Url(new TextEncoder().encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const payload = toBase64Url(new TextEncoder().encode(JSON.stringify({ aud: audience, exp, sub: subject })));
  const unsigned = `${header}.${payload}`;

  let key;
  if (privateKeyJwkOrBase64.trim().startsWith("{")) {
    key = await crypto.subtle.importKey(
      "jwk",
      JSON.parse(privateKeyJwkOrBase64),
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"]
    );
  } else {
    key = await crypto.subtle.importKey(
      "pkcs8",
      decodeBase64Url(privateKeyJwkOrBase64),
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"]
    );
  }

  const sig = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      new TextEncoder().encode(unsigned)
    )
  );
  return `${unsigned}.${toBase64Url(sig)}`;
}

/**
 * Triggers a zero-plaintext Web Push wakeup notification to subscribed browsers.
 * No subject, sender, or body leaves the Worker; the browser fetches & decrypts locally.
 */
export async function sendPushWakeup(db, mailboxAddress, env) {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return { sent: 0 };
  const rows = await db
    .prepare("SELECT id, endpoint FROM push_subscriptions WHERE mailbox = ?")
    .bind(mailboxAddress)
    .all();

  const subs = rows.results || [];
  let sent = 0;

  for (const sub of subs) {
    try {
      const origin = new URL(sub.endpoint).origin;
      const jwt = await createVapidJwt(
        origin,
        `mailto:support@${env.MAIL_DOMAIN || "lorapok.tech"}`,
        env.VAPID_PRIVATE_KEY
      );
      const res = await fetch(sub.endpoint, {
        method: "POST",
        headers: {
          TTL: "2419200",
          Urgency: "high",
          Authorization: `vapid t=${jwt}, k=${env.VAPID_PUBLIC_KEY}`,
        },
      });
      if (res.status === 404 || res.status === 410) {
        await db.prepare("DELETE FROM push_subscriptions WHERE id = ?").bind(sub.id).run();
      } else if (res.ok) {
        sent += 1;
      }
    } catch {
      // Non-fatal push error
    }
  }
  return { sent };
}
