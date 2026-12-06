import { fetchFirestoreUser, isSuperAdminIdentity, verifyFirebaseToken } from "./auth.js";
import { encryptEnvelopeForPublicKey, parseRawMimeEmail } from "./crypto.js";
import { sendPushWakeup } from "./push.js";

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };

function trustedOrigin(origin, env) {
  if (!origin) return false;
  const explicit = new Set(
    (env.ALLOWED_ORIGINS || "").split(",").map((v) => v.trim()).filter(Boolean)
  );
  if (explicit.has(origin)) return true;
  try {
    const u = new URL(origin);
    return u.protocol === "https:" && (u.hostname === "lorapok.tech" || u.hostname.endsWith(".lorapok.tech"));
  } catch {
    return false;
  }
}

function corsHeaders(origin, env) {
  if (!trustedOrigin(origin, env)) return { vary: "Origin" };
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-headers": "Authorization, Content-Type",
    "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "access-control-max-age": "86400",
    vary: "Origin",
  };
}

function json(body, status, origin, env) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...JSON_HEADERS,
      ...corsHeaders(origin, env),
      "cache-control": "private, no-store",
      "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
    },
  });
}

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function isValidLocalPart(localPart) {
  return /^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/.test(localPart) && !localPart.includes("..");
}

function isValidEmailAddress(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function mapMailboxRow(row) {
  if (!row) return null;
  return {
    address: row.address,
    localPart: row.local_part,
    domain: row.domain,
    displayName: row.display_name,
    ownerUid: row.owner_uid,
    ownerEmail: row.owner_email,
    forwardTo: row.forward_to || "",
    avatarUrl: row.avatar_url || "",
    signature: row.signature || "",
    status: row.status,
    publicKeyJwk: row.public_key_jwk ? JSON.parse(row.public_key_jwk) : null,
    encryptedPrivateKey: row.encrypted_private_key ? JSON.parse(row.encrypted_private_key) : null,
    keyVersion: row.key_version,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapMessageRow(row) {
  return {
    id: row.id,
    mailbox: row.mailbox,
    threadId: row.thread_id,
    messageIdHeader: row.message_id_header,
    inReplyTo: row.in_reply_to,
    folder: row.folder,
    isRead: Boolean(row.is_read),
    isStarred: Boolean(row.is_starred),
    labels: JSON.parse(row.labels || "[]"),
    snoozedUntil: row.snoozed_until,
    hasAttachments: Boolean(row.has_attachments),
    senderAddress: row.sender_address,
    senderAvatarUrl: row.sender_avatar_url || "",
    e2eeMode: row.e2ee_mode,
    envelope: JSON.parse(row.envelope_json),
    receivedAt: row.received_at,
  };
}

async function writeAudit(db, actorEmail, action, targetMailbox, details = "") {
  await db
    .prepare(
      "INSERT INTO mailbox_audit (id, actor_email, action, target_mailbox, details, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    )
    .bind(crypto.randomUUID(), actorEmail, action, targetMailbox, details, new Date().toISOString())
    .run();
}

async function syncCloudflareRoutingRule(address, forwardTo, env) {
  if (!env.CLOUDFLARE_API_TOKEN || !env.CLOUDFLARE_ZONE_ID) return { synced: false };
  const headers = {
    authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`,
    "content-type": "application/json",
  };
  const listRes = await fetch(
    `https://api.cloudflare.com/client/v4/zones/${env.CLOUDFLARE_ZONE_ID}/email/routing/rules?per_page=100`,
    { headers }
  );
  if (!listRes.ok) return { synced: false };
  const listData = await listRes.json();
  const existing = (listData.result || []).find((r) =>
    (r.matchers || []).some((m) => m.field === "to" && normalizeEmail(m.value) === address)
  );

  // Route to this Worker when active; if Worker is deployed, inbound email() handles both E2EE store & optional forward.
  const workerName = env.WORKER_NAME || "lorapok-mailbox";
  const body = {
    name: `Lorapok E2EE Mailbox: ${address}`,
    enabled: true,
    matchers: [{ type: "literal", field: "to", value: address }],
    actions: [{ type: "worker", value: [workerName] }],
  };
  const url = existing
    ? `https://api.cloudflare.com/client/v4/zones/${env.CLOUDFLARE_ZONE_ID}/email/routing/rules/${existing.id}`
    : `https://api.cloudflare.com/client/v4/zones/${env.CLOUDFLARE_ZONE_ID}/email/routing/rules`;
  const method = existing ? "PUT" : "POST";
  const saveRes = await fetch(url, { method, headers, body: JSON.stringify(body) });
  return { synced: saveRes.ok, forwardTo };
}

async function authenticateRequest(request, env, deps = {}) {
  const authHeader = request.headers.get("authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    throw Object.assign(new Error("Missing Bearer token"), { status: 401 });
  }
  const idToken = authHeader.slice(7).trim();
  const projectId = env.FIREBASE_PROJECT_ID || "lorapok-labs";
  const verifyFn = deps.verifyFirebaseToken || verifyFirebaseToken;
  const fetchUserFn = deps.fetchFirestoreUser || fetchFirestoreUser;

  const tokenPayload = await verifyFn(idToken, projectId);
  const userRecord = await fetchUserFn(projectId, tokenPayload.sub, idToken);
  if (!userRecord || userRecord.status !== "active") {
    throw Object.assign(new Error("Active Office account required"), { status: 403 });
  }
  const superAdmin = isSuperAdminIdentity(tokenPayload, userRecord, env.SUPER_ADMIN_EMAIL);
  return { tokenPayload, userRecord, superAdmin };
}

function canAccessMailbox(mailboxRow, auth) {
  if (!mailboxRow || mailboxRow.status !== "active") return false;
  const userEmail = normalizeEmail(auth.tokenPayload.email);
  return (
    normalizeEmail(mailboxRow.owner_email) === userEmail ||
    (mailboxRow.owner_uid && mailboxRow.owner_uid === auth.tokenPayload.sub)
  );
}

export function createMailboxHandler(deps = {}) {
  return {
    async fetch(request, env) {
      const origin = request.headers.get("origin") || "";
      const url = new URL(request.url);

      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: corsHeaders(origin, env) });
      }

      if (url.pathname === "/api/health" && request.method === "GET") {
        return json(
          {
            ok: true,
            service: "lorapok-mailbox",
            domain: env.MAIL_DOMAIN || "lorapok.tech",
            e2ee: "ECDH-P256-HKDF-AES-256-GCM",
            pushConfigured: Boolean(env.VAPID_PUBLIC_KEY),
          },
          200,
          origin,
          env
        );
      }

      // Public avatar endpoint for email clients / BIMI-style lookups (no PII beyond public avatar)
      const avatarMatch = url.pathname.match(/^\/api\/avatar\/([^/]+)$/);
      if (avatarMatch && request.method === "GET") {
        const addr = normalizeEmail(decodeURIComponent(avatarMatch[1]));
        const row = await env.MAILBOX_DB.prepare("SELECT avatar_url FROM mailboxes WHERE address = ?")
          .bind(addr)
          .first();
        if (!row?.avatar_url) {
          return new Response(null, { status: 404, headers: corsHeaders(origin, env) });
        }
        if (row.avatar_url.startsWith("data:")) {
          const match = row.avatar_url.match(/^data:([^;]+);base64,(.+)$/);
          if (match) {
            const bin = atob(match[2]);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
            return new Response(bytes, {
              status: 200,
              headers: { "content-type": match[1], "cache-control": "public, max-age=300" },
            });
          }
        }
        return Response.redirect(row.avatar_url, 302);
      }

      let auth;
      try {
        auth = await authenticateRequest(request, env, deps);
      } catch (err) {
        return json({ ok: false, error: err.message || "Unauthorized" }, err.status || 401, origin, env);
      }

      const db = env.MAILBOX_DB;
      const mailDomain = env.MAIL_DOMAIN || "lorapok.tech";
      const actorEmail = normalizeEmail(auth.tokenPayload.email);

      // GET /api/mailboxes — super-admin sees all; teammates see only assigned active mailboxes
      if (url.pathname === "/api/mailboxes" && request.method === "GET") {
        const query = auth.superAdmin
          ? db.prepare("SELECT * FROM mailboxes ORDER BY created_at DESC")
          : db
              .prepare("SELECT * FROM mailboxes WHERE lower(owner_email) = ? OR owner_uid = ? ORDER BY created_at DESC")
              .bind(actorEmail, auth.tokenPayload.sub);
        const rows = await query.all();
        return json(
          {
            ok: true,
            isSuperAdmin: auth.superAdmin,
            vapidPublicKey: env.VAPID_PUBLIC_KEY || null,
            mailboxes: (rows.results || []).map(mapMailboxRow),
          },
          200,
          origin,
          env
        );
      }

      // POST /api/mailboxes — ONLY super-admin (mdshuvo40@gmail.com)
      if (url.pathname === "/api/mailboxes" && request.method === "POST") {
        if (!auth.superAdmin) {
          return json({ ok: false, error: "Only Super Admin (mdshuvo40@gmail.com) can create mailboxes." }, 403, origin, env);
        }
        const body = await request.json().catch(() => ({}));
        const localPart = normalizeEmail(body.localPart).replace(/@.*$/, "");
        if (!isValidLocalPart(localPart)) {
          return json({ ok: false, error: "Invalid mailbox username." }, 400, origin, env);
        }
        const address = `${localPart}@${mailDomain}`;
        const ownerEmail = normalizeEmail(body.ownerEmail || actorEmail);
        if (!isValidEmailAddress(ownerEmail)) {
          return json({ ok: false, error: "Valid teammate email is required." }, 400, origin, env);
        }
        const forwardTo = normalizeEmail(body.forwardTo || "");
        if (forwardTo && !isValidEmailAddress(forwardTo)) {
          return json({ ok: false, error: "Forwarding address must be valid or left empty." }, 400, origin, env);
        }

        const existing = await db.prepare("SELECT address FROM mailboxes WHERE address = ?").bind(address).first();
        if (existing) {
          return json({ ok: false, error: `Mailbox ${address} already exists.` }, 409, origin, env);
        }

        const now = new Date().toISOString();
        await db
          .prepare(
            `INSERT INTO mailboxes (
              address, local_part, domain, display_name, owner_uid, owner_email,
              forward_to, avatar_url, signature, status, created_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`
          )
          .bind(
            address,
            localPart,
            mailDomain,
            String(body.displayName || localPart).trim(),
            String(body.ownerUid || "").trim(),
            ownerEmail,
            forwardTo,
            String(body.avatarUrl || "").trim(),
            String(body.signature || "").trim(),
            actorEmail,
            now,
            now
          )
          .run();

        await syncCloudflareRoutingRule(address, forwardTo, env).catch(() => {});
        await writeAudit(db, actorEmail, "CREATE_MAILBOX", address, `owner=${ownerEmail} forwardTo=${forwardTo || "none"}`);

        const created = await db.prepare("SELECT * FROM mailboxes WHERE address = ?").bind(address).first();
        return json({ ok: true, mailbox: mapMailboxRow(created) }, 201, origin, env);
      }

      // PATCH/DELETE /api/mailboxes/:address — ONLY super-admin
      const mbAdminMatch = url.pathname.match(/^\/api\/mailboxes\/([^/]+)$/);
      if (mbAdminMatch && (request.method === "PATCH" || request.method === "DELETE")) {
        if (!auth.superAdmin) {
          return json({ ok: false, error: "Only Super Admin can modify or delete mailboxes." }, 403, origin, env);
        }
        const address = normalizeEmail(decodeURIComponent(mbAdminMatch[1]));
        const existing = await db.prepare("SELECT * FROM mailboxes WHERE address = ?").bind(address).first();
        if (!existing) return json({ ok: false, error: "Mailbox not found." }, 404, origin, env);

        if (request.method === "DELETE") {
          await db.prepare("DELETE FROM messages WHERE mailbox = ?").bind(address).run();
          await db.prepare("DELETE FROM push_subscriptions WHERE mailbox = ?").bind(address).run();
          await db.prepare("DELETE FROM mailboxes WHERE address = ?").bind(address).run();
          await writeAudit(db, actorEmail, "DELETE_MAILBOX", address);
          return json({ ok: true }, 200, origin, env);
        }

        const body = await request.json().catch(() => ({}));
        const forwardTo = body.forwardTo !== undefined ? normalizeEmail(body.forwardTo) : existing.forward_to;
        if (forwardTo && !isValidEmailAddress(forwardTo)) {
          return json({ ok: false, error: "Invalid forwarding address." }, 400, origin, env);
        }
        const ownerEmail = body.ownerEmail !== undefined ? normalizeEmail(body.ownerEmail) : existing.owner_email;
        const status = body.status === "suspended" ? "suspended" : "active";
        const displayName = body.displayName !== undefined ? String(body.displayName).trim() : existing.display_name;

        await db
          .prepare(
            "UPDATE mailboxes SET owner_email = ?, forward_to = ?, status = ?, display_name = ?, updated_at = ? WHERE address = ?"
          )
          .bind(ownerEmail, forwardTo, status, displayName, new Date().toISOString(), address)
          .run();

        await writeAudit(db, actorEmail, "UPDATE_MAILBOX", address, `owner=${ownerEmail} status=${status} forwardTo=${forwardTo || "none"}`);
        const updated = await db.prepare("SELECT * FROM mailboxes WHERE address = ?").bind(address).first();
        return json({ ok: true, mailbox: mapMailboxRow(updated) }, 200, origin, env);
      }

      // PUT /api/mailboxes/:address/keys — Owner uploads E2EE public key + encrypted private key bundle
      const keysMatch = url.pathname.match(/^\/api\/mailboxes\/([^/]+)\/keys$/);
      if (keysMatch && request.method === "PUT") {
        const address = normalizeEmail(decodeURIComponent(keysMatch[1]));
        const mb = await db.prepare("SELECT * FROM mailboxes WHERE address = ?").bind(address).first();
        if (!canAccessMailbox(mb, auth)) return json({ ok: false, error: "Forbidden" }, 403, origin, env);

        const body = await request.json().catch(() => ({}));
        if (!body.publicKeyJwk || !body.encryptedPrivateKey) {
          return json({ ok: false, error: "publicKeyJwk and encryptedPrivateKey are required." }, 400, origin, env);
        }
        await db
          .prepare(
            "UPDATE mailboxes SET public_key_jwk = ?, encrypted_private_key = ?, key_version = key_version + 1, updated_at = ? WHERE address = ?"
          )
          .bind(JSON.stringify(body.publicKeyJwk), JSON.stringify(body.encryptedPrivateKey), new Date().toISOString(), address)
          .run();
        await writeAudit(db, actorEmail, "ROTATE_E2EE_KEYS", address);
        return json({ ok: true }, 200, origin, env);
      }

      // PUT /api/mailboxes/:address/profile — Owner updates profile pic, display name, signature
      const profileMatch = url.pathname.match(/^\/api\/mailboxes\/([^/]+)\/profile$/);
      if (profileMatch && request.method === "PUT") {
        const address = normalizeEmail(decodeURIComponent(profileMatch[1]));
        const mb = await db.prepare("SELECT * FROM mailboxes WHERE address = ?").bind(address).first();
        if (!canAccessMailbox(mb, auth)) return json({ ok: false, error: "Forbidden" }, 403, origin, env);

        const body = await request.json().catch(() => ({}));
        const avatarUrl = String(body.avatarUrl ?? mb.avatar_url ?? "").slice(0, 300_000);
        const displayName = String(body.displayName ?? mb.display_name ?? "").trim().slice(0, 120);
        const signature = String(body.signature ?? mb.signature ?? "").slice(0, 4000);

        await db
          .prepare("UPDATE mailboxes SET avatar_url = ?, display_name = ?, signature = ?, updated_at = ? WHERE address = ?")
          .bind(avatarUrl, displayName, signature, new Date().toISOString(), address)
          .run();
        return json({ ok: true }, 200, origin, env);
      }

      // GET /api/messages?mailbox=...&folder=...
      if (url.pathname === "/api/messages" && request.method === "GET") {
        const mailbox = normalizeEmail(url.searchParams.get("mailbox"));
        const mb = await db.prepare("SELECT * FROM mailboxes WHERE address = ?").bind(mailbox).first();
        if (!canAccessMailbox(mb, auth)) return json({ ok: false, error: "Forbidden" }, 403, origin, env);

        const folder = url.searchParams.get("folder") || "inbox";
        let stmt;
        if (folder === "starred") {
          stmt = db
            .prepare("SELECT * FROM messages WHERE mailbox = ? AND is_starred = 1 AND folder != 'trash' ORDER BY received_at DESC LIMIT 200")
            .bind(mailbox);
        } else {
          stmt = db
            .prepare("SELECT * FROM messages WHERE mailbox = ? AND folder = ? ORDER BY received_at DESC LIMIT 200")
            .bind(mailbox, folder);
        }
        const rows = await stmt.all();
        return json({ ok: true, messages: (rows.results || []).map(mapMessageRow) }, 200, origin, env);
      }

      // POST /api/messages/send — Send mail via Resend + store E2EE Sent copy (+ internal client E2EE delivery)
      if (url.pathname === "/api/messages/send" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        const fromAddress = normalizeEmail(body.mailbox);
        const mb = await db.prepare("SELECT * FROM mailboxes WHERE address = ?").bind(fromAddress).first();
        if (!canAccessMailbox(mb, auth)) return json({ ok: false, error: "Forbidden" }, 403, origin, env);

        const toList = Array.isArray(body.to) ? body.to.map(normalizeEmail).filter(isValidEmailAddress) : [];
        const ccList = Array.isArray(body.cc) ? body.cc.map(normalizeEmail).filter(isValidEmailAddress) : [];
        const bccList = Array.isArray(body.bcc) ? body.bcc.map(normalizeEmail).filter(isValidEmailAddress) : [];
        if (toList.length === 0) {
          return json({ ok: false, error: "At least one valid recipient is required." }, 400, origin, env);
        }

        const now = new Date().toISOString();
        const messageIdHeader = `<${crypto.randomUUID()}@${mailDomain}>`;
        const threadId = String(body.threadId || crypto.randomUUID());

        // Send externally via Resend if any external recipient or RESEND_API_KEY configured
        if (env.RESEND_API_KEY) {
          const fromDisplay = mb.display_name ? `${mb.display_name} <${fromAddress}>` : fromAddress;
          const resendPayload = {
            from: fromDisplay,
            to: toList,
            cc: ccList.length ? ccList : undefined,
            bcc: bccList.length ? bccList : undefined,
            subject: String(body.subject || "(no subject)"),
            text: String(body.text || ""),
            html: String(body.html || ""),
            headers: {
              "Message-ID": messageIdHeader,
              ...(body.inReplyTo ? { "In-Reply-To": String(body.inReplyTo), References: String(body.inReplyTo) } : {}),
            },
            attachments: Array.isArray(body.attachments)
              ? body.attachments.map((a) => ({ filename: a.filename, content: a.contentBase64 }))
              : undefined,
          };
          const resendRes = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              authorization: `Bearer ${env.RESEND_API_KEY}`,
              "content-type": "application/json",
            },
            body: JSON.stringify(resendPayload),
          });
          if (!resendRes.ok) {
            const errTxt = await resendRes.text();
            return json({ ok: false, error: `Mail transport failed: ${errTxt.slice(0, 200)}` }, 502, origin, env);
          }
        }

        // Store E2EE encrypted Sent envelope (client-encrypted if provided, else edge-encrypted)
        if (body.sentEnvelope) {
          await db
            .prepare(
              `INSERT INTO messages (
                id, mailbox, thread_id, message_id_header, in_reply_to, folder, is_read,
                is_starred, labels, has_attachments, sender_address, sender_avatar_url,
                e2ee_mode, envelope_json, received_at
              ) VALUES (?, ?, ?, ?, ?, 'sent', 1, 0, '[]', ?, ?, ?, 'client-e2ee', ?, ?)`
            )
            .bind(
              crypto.randomUUID(),
              fromAddress,
              threadId,
              messageIdHeader,
              body.inReplyTo || null,
              Array.isArray(body.attachments) && body.attachments.length > 0 ? 1 : 0,
              fromAddress,
              mb.avatar_url || "",
              JSON.stringify(body.sentEnvelope),
              now
            )
            .run();
        }

        return json({ ok: true, messageIdHeader, threadId }, 200, origin, env);
      }

      // GET /api/unread-summary — Unread counts & recent incoming envelope metadata for top-bar notifications
      if (url.pathname === "/api/unread-summary" && request.method === "GET") {
        const owned = await db
          .prepare("SELECT address FROM mailboxes WHERE status = 'active' AND (lower(owner_email) = ? OR owner_uid = ?)")
          .bind(actorEmail, auth.tokenPayload.sub)
          .all();
        const addresses = (owned.results || []).map((r) => r.address);
        if (addresses.length === 0) {
          return json({ ok: true, totalUnread: 0, byMailbox: {}, recentUnread: [] }, 200, origin, env);
        }
        const placeholders = addresses.map(() => "?").join(", ");
        const rows = await db
          .prepare(
            `SELECT id, mailbox, thread_id, sender_address, sender_avatar_url, received_at
             FROM messages
             WHERE mailbox IN (${placeholders}) AND folder = 'inbox' AND is_read = 0
             ORDER BY received_at DESC
             LIMIT 25`
          )
          .bind(...addresses)
          .all();
        const items = rows.results || [];
        const byMailbox = {};
        for (const item of items) {
          byMailbox[item.mailbox] = (byMailbox[item.mailbox] || 0) + 1;
        }
        return json(
          {
            ok: true,
            totalUnread: items.length,
            byMailbox,
            recentUnread: items.slice(0, 10).map((item) => ({
              id: item.id,
              mailbox: item.mailbox,
              threadId: item.thread_id,
              senderAddress: item.sender_address,
              senderAvatarUrl: item.sender_avatar_url || "",
              receivedAt: item.received_at,
            })),
          },
          200,
          origin,
          env
        );
      }

      // POST /api/messages/draft — Save or update E2EE encrypted draft
      if (url.pathname === "/api/messages/draft" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        const fromAddress = normalizeEmail(body.mailbox);
        const mb = await db.prepare("SELECT * FROM mailboxes WHERE address = ?").bind(fromAddress).first();
        if (!canAccessMailbox(mb, auth)) return json({ ok: false, error: "Forbidden" }, 403, origin, env);
        if (!body.draftEnvelope) return json({ ok: false, error: "draftEnvelope is required." }, 400, origin, env);

        const now = new Date().toISOString();
        const draftId = String(body.draftId || crypto.randomUUID());
        const threadId = String(body.threadId || crypto.randomUUID());
        const existing = await db.prepare("SELECT id, mailbox FROM messages WHERE id = ?").bind(draftId).first();
        if (existing) {
          if (existing.mailbox !== fromAddress) return json({ ok: false, error: "Forbidden" }, 403, origin, env);
          await db
            .prepare("UPDATE messages SET envelope_json = ?, received_at = ?, has_attachments = ? WHERE id = ?")
            .bind(
              JSON.stringify(body.draftEnvelope),
              now,
              body.hasAttachments ? 1 : 0,
              draftId
            )
            .run();
        } else {
          await db
            .prepare(
              `INSERT INTO messages (
                id, mailbox, thread_id, message_id_header, in_reply_to, folder, is_read,
                is_starred, labels, has_attachments, sender_address, sender_avatar_url,
                e2ee_mode, envelope_json, received_at
              ) VALUES (?, ?, ?, ?, ?, 'drafts', 1, 0, '[]', ?, ?, ?, 'client-e2ee', ?, ?)`
            )
            .bind(
              draftId,
              fromAddress,
              threadId,
              `<draft-${draftId}@${mailDomain}>`,
              body.inReplyTo || null,
              body.hasAttachments ? 1 : 0,
              fromAddress,
              mb.avatar_url || "",
              JSON.stringify(body.draftEnvelope),
              now
            )
            .run();
        }
        return json({ ok: true, draftId, threadId }, 200, origin, env);
      }

      // PATCH/DELETE /api/messages/:id — Mark read/unread, star, move folder, labels, snooze, or delete
      const msgMatch = url.pathname.match(/^\/api\/messages\/([^/]+)$/);
      if (msgMatch && (request.method === "PATCH" || request.method === "DELETE")) {
        const msgId = msgMatch[1];
        const msg = await db.prepare("SELECT * FROM messages WHERE id = ?").bind(msgId).first();
        if (!msg) return json({ ok: false, error: "Message not found." }, 404, origin, env);
        const mb = await db.prepare("SELECT * FROM mailboxes WHERE address = ?").bind(msg.mailbox).first();
        if (!canAccessMailbox(mb, auth)) return json({ ok: false, error: "Forbidden" }, 403, origin, env);

        if (request.method === "DELETE") {
          await db.prepare("DELETE FROM messages WHERE id = ?").bind(msgId).run();
          return json({ ok: true }, 200, origin, env);
        }

        const body = await request.json().catch(() => ({}));
        const isRead = body.isRead !== undefined ? (body.isRead ? 1 : 0) : msg.is_read;
        const isStarred = body.isStarred !== undefined ? (body.isStarred ? 1 : 0) : msg.is_starred;
        const folder = body.folder || msg.folder;
        const labels = body.labels !== undefined ? JSON.stringify(body.labels) : msg.labels;
        const snoozedUntil = body.snoozedUntil !== undefined ? body.snoozedUntil : msg.snoozed_until;

        await db
          .prepare("UPDATE messages SET is_read = ?, is_starred = ?, folder = ?, labels = ?, snoozed_until = ? WHERE id = ?")
          .bind(isRead, isStarred, folder, labels, snoozedUntil, msgId)
          .run();
        return json({ ok: true }, 200, origin, env);
      }

      // POST /api/push/subscribe
      if (url.pathname === "/api/push/subscribe" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        const mailbox = normalizeEmail(body.mailbox);
        const mb = await db.prepare("SELECT * FROM mailboxes WHERE address = ?").bind(mailbox).first();
        if (!canAccessMailbox(mb, auth)) return json({ ok: false, error: "Forbidden" }, 403, origin, env);
        if (!body.endpoint || !body.keys?.p256dh || !body.keys?.auth) {
          return json({ ok: false, error: "Invalid push subscription." }, 400, origin, env);
        }
        await db
          .prepare(
            `INSERT OR REPLACE INTO push_subscriptions (id, mailbox, owner_email, endpoint, p256dh, auth, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(crypto.randomUUID(), mailbox, actorEmail, body.endpoint, body.keys.p256dh, body.keys.auth, new Date().toISOString())
          .run();
        return json({ ok: true }, 200, origin, env);
      }

      // GET /api/audit — Super Admin audit log
      if (url.pathname === "/api/audit" && request.method === "GET") {
        if (!auth.superAdmin) return json({ ok: false, error: "Forbidden" }, 403, origin, env);
        const rows = await db.prepare("SELECT * FROM mailbox_audit ORDER BY created_at DESC LIMIT 100").all();
        return json({ ok: true, audit: rows.results || [] }, 200, origin, env);
      }

      return json({ ok: false, error: "Not found" }, 404, origin, env);
    },

    async email(message, env) {
      const recipient = normalizeEmail(message.to);
      const db = env.MAILBOX_DB;
      const mb = await db.prepare("SELECT * FROM mailboxes WHERE address = ? AND status = 'active'").bind(recipient).first();
      if (!mb) {
        message.setReject("Unknown or suspended mailbox");
        return;
      }

      // Optional personal Gmail forwarding (empty = private E2EE mailbox only)
      if (mb.forward_to && isValidEmailAddress(mb.forward_to)) {
        await message.forward(mb.forward_to);
      }

      if (!mb.public_key_jwk) {
        // Mailbox owner hasn't initialized their E2EE keypair yet; cannot store plaintext at rest.
        return;
      }

      const rawText = await new Response(message.raw).text();
      const parsed = parseRawMimeEmail(rawText);
      const senderAddr = normalizeEmail(message.from);
      const senderMb = await db.prepare("SELECT avatar_url, display_name FROM mailboxes WHERE address = ?").bind(senderAddr).first();

      const payload = {
        subject: parsed.subject,
        from: {
          name: senderMb?.display_name || parsed.headers["from"] || senderAddr,
          address: senderAddr,
          avatarUrl: senderMb?.avatar_url || "",
        },
        to: [{ address: recipient }],
        text: parsed.text,
        html: parsed.html,
        attachments: parsed.attachments,
        sentAt: new Date().toISOString(),
      };

      const envelope = await encryptEnvelopeForPublicKey(payload, JSON.parse(mb.public_key_jwk));

      // Thread matching via In-Reply-To
      let threadId = crypto.randomUUID();
      if (parsed.inReplyTo) {
        const parent = await db
          .prepare("SELECT thread_id FROM messages WHERE mailbox = ? AND message_id_header = ? LIMIT 1")
          .bind(recipient, parsed.inReplyTo)
          .first();
        if (parent?.thread_id) threadId = parent.thread_id;
      }

      await db
        .prepare(
          `INSERT INTO messages (
            id, mailbox, thread_id, message_id_header, in_reply_to, folder, is_read,
            is_starred, labels, has_attachments, sender_address, sender_avatar_url,
            e2ee_mode, envelope_json, received_at
          ) VALUES (?, ?, ?, ?, ?, 'inbox', 0, 0, '[]', ?, ?, ?, 'edge-e2ee', ?, ?)`
        )
        .bind(
          crypto.randomUUID(),
          recipient,
          threadId,
          parsed.messageId,
          parsed.inReplyTo,
          parsed.attachments.length > 0 ? 1 : 0,
          senderAddr,
          senderMb?.avatar_url || "",
          JSON.stringify(envelope),
          new Date().toISOString()
        )
        .run();

      await sendPushWakeup(db, recipient, env);
    },
  };
}

export default createMailboxHandler();
