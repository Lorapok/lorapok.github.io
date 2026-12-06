import test from "node:test";
import assert from "node:assert/strict";
import { createMailboxHandler } from "../src/index.js";
import { parseRawMimeEmail } from "../src/crypto.js";

function createMockDb(initialMailboxes = []) {
  const mailboxes = new Map(initialMailboxes.map((m) => [m.address, m]));
  const messages = [];
  const audit = [];
  const pushSubs = [];

  return {
    mailboxes,
    messages,
    audit,
    prepare(sql) {
      let args = [];
      const stmt = {
        bind(...b) {
          args = b;
          return stmt;
        },
        async first() {
          if (sql.includes("FROM mailboxes WHERE address = ?")) {
            return mailboxes.get(args[0]) || null;
          }
          if (sql.includes("SELECT thread_id FROM messages")) {
            return messages.find((m) => m.mailbox === args[0] && m.message_id_header === args[1]) || null;
          }
          return null;
        },
        async all() {
          if (sql.includes("SELECT address FROM mailboxes WHERE status = 'active'")) {
            return {
              results: Array.from(mailboxes.values())
                .filter((m) => m.status === "active" && (m.owner_email.toLowerCase() === args[0] || m.owner_uid === args[1]))
                .map((m) => ({ address: m.address })),
            };
          }
          if (sql.includes("FROM messages") && sql.includes("is_read = 0")) {
            return {
              results: messages.filter((m) => args.includes(m.mailbox) && m.folder === "inbox" && m.is_read === 0),
            };
          }
          if (sql.includes("FROM mailboxes ORDER BY")) {
            return { results: Array.from(mailboxes.values()) };
          }
          if (sql.includes("FROM mailboxes WHERE lower(owner_email)")) {
            return {
              results: Array.from(mailboxes.values()).filter(
                (m) => m.owner_email.toLowerCase() === args[0] || m.owner_uid === args[1]
              ),
            };
          }
          if (sql.includes("FROM push_subscriptions")) {
            return { results: pushSubs.filter((p) => p.mailbox === args[0]) };
          }
          return { results: [] };
        },
        async run() {
          if (sql.startsWith("INSERT INTO mailboxes")) {
            const [
              address,
              local_part,
              domain,
              display_name,
              owner_uid,
              owner_email,
              forward_to,
              avatar_url,
              signature,
              created_by,
              created_at,
              updated_at,
            ] = args;
            mailboxes.set(address, {
              address,
              local_part,
              domain,
              display_name,
              owner_uid,
              owner_email,
              forward_to,
              avatar_url,
              signature,
              status: "active",
              public_key_jwk: null,
              encrypted_private_key: null,
              key_version: 1,
              created_by,
              created_at,
              updated_at,
            });
          } else if (sql.startsWith("INSERT INTO mailbox_audit")) {
            audit.push({ id: args[0], actor: args[1], action: args[2], target: args[3] });
          } else if (sql.startsWith("INSERT INTO messages")) {
            messages.push({
              id: args[0],
              mailbox: args[1],
              thread_id: args[2],
              message_id_header: args[3],
              folder: sql.includes("'drafts'") ? "drafts" : sql.includes("'sent'") ? "sent" : "inbox",
              is_read: sql.includes("'drafts'") || sql.includes("'sent'") ? 1 : 0,
              sender_address: args[args.length - 3],
              sender_avatar_url: args[args.length - 2],
              received_at: args[args.length - 1],
              envelope_json: args[args.length - 2],
            });
          }
          return { success: true };
        },
      };
      return stmt;
    },
  };
}

function makeHandlerForUser(email, role) {
  return createMailboxHandler({
    verifyFirebaseToken: async () => ({
      sub: `uid-${email}`,
      email,
      email_verified: true,
      firebase: { sign_in_second_factor: "totp" },
    }),
    fetchFirestoreUser: async () => ({
      uid: `uid-${email}`,
      email,
      role,
      status: "active",
    }),
  });
}

test("health endpoint returns E2EE configuration", async () => {
  const handler = makeHandlerForUser("mdshuvo40@gmail.com", "super-admin");
  const res = await handler.fetch(new Request("https://mail.lorapok.tech/api/health"), {
    MAILBOX_DB: createMockDb(),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.e2ee, "ECDH-P256-HKDF-AES-256-GCM");
});

test("non-super-admin teammate cannot create a mailbox", async () => {
  const handler = makeHandlerForUser("teammate@gmail.com", "admin");
  const db = createMockDb();
  const res = await handler.fetch(
    new Request("https://mail.lorapok.tech/api/mailboxes", {
      method: "POST",
      headers: { authorization: "Bearer valid", "content-type": "application/json" },
      body: JSON.stringify({ localPart: "office", ownerEmail: "teammate@gmail.com" }),
    }),
    { MAILBOX_DB: db, SUPER_ADMIN_EMAIL: "mdshuvo40@gmail.com" }
  );
  assert.equal(res.status, 403);
  assert.equal(db.mailboxes.size, 0);
});

test("super-admin (mdshuvo40@gmail.com) can create mailbox with empty forwardTo", async () => {
  const handler = makeHandlerForUser("mdshuvo40@gmail.com", "super-admin");
  const db = createMockDb();
  const res = await handler.fetch(
    new Request("https://mail.lorapok.tech/api/mailboxes", {
      method: "POST",
      headers: { authorization: "Bearer valid", "content-type": "application/json" },
      body: JSON.stringify({
        localPart: "alice",
        displayName: "Alice",
        ownerEmail: "alice@gmail.com",
        forwardTo: "",
      }),
    }),
    { MAILBOX_DB: db, SUPER_ADMIN_EMAIL: "mdshuvo40@gmail.com", MAIL_DOMAIN: "lorapok.tech" }
  );
  assert.equal(res.status, 201);
  const data = await res.json();
  assert.equal(data.mailbox.address, "alice@lorapok.tech");
  assert.equal(data.mailbox.forwardTo, "");
  assert.equal(db.audit.length, 1);
});

test("parseRawMimeEmail extracts headers, text, and html", () => {
  const raw = [
    "From: Sender <sender@example.com>",
    "To: office@lorapok.tech",
    "Subject: Hello Lorapok",
    'Content-Type: multipart/alternative; boundary="bnd123"',
    "",
    "--bnd123",
    "Content-Type: text/plain; charset=utf-8",
    "",
    "Plain text body",
    "--bnd123",
    "Content-Type: text/html; charset=utf-8",
    "",
    "<p>HTML body</p>",
    "--bnd123--",
  ].join("\r\n");

  const parsed = parseRawMimeEmail(raw);
  assert.equal(parsed.subject, "Hello Lorapok");
  assert.equal(parsed.text.trim(), "Plain text body");
  assert.equal(parsed.html.trim(), "<p>HTML body</p>");
});

test("unread-summary returns counts scoped to owned mailboxes", async () => {
  const db = createMockDb([
    {
      address: "alice@lorapok.tech",
      local_part: "alice",
      domain: "lorapok.tech",
      display_name: "Alice",
      owner_uid: "uid-alice@gmail.com",
      owner_email: "alice@gmail.com",
      status: "active",
      key_version: 1,
    },
    {
      address: "office@lorapok.tech",
      local_part: "office",
      domain: "lorapok.tech",
      display_name: "Office",
      owner_uid: "uid-mdshuvo40@gmail.com",
      owner_email: "mdshuvo40@gmail.com",
      status: "active",
      key_version: 1,
    },
  ]);
  db.messages.push(
    { id: "m1", mailbox: "alice@lorapok.tech", thread_id: "t1", folder: "inbox", is_read: 0, sender_address: "ext@example.com", sender_avatar_url: "", received_at: "2026-12-07T00:00:00Z" },
    { id: "m2", mailbox: "office@lorapok.tech", thread_id: "t2", folder: "inbox", is_read: 0, sender_address: "ceo@example.com", sender_avatar_url: "", received_at: "2026-12-07T00:01:00Z" }
  );

  const handler = makeHandlerForUser("alice@gmail.com", "teammate");
  const res = await handler.fetch(
    new Request("https://lorapok-mailbox.mdshuvo40.workers.dev/api/unread-summary", {
      headers: { authorization: "Bearer valid" },
    }),
    { MAILBOX_DB: db }
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.totalUnread, 1);
  assert.equal(body.recentUnread[0].mailbox, "alice@lorapok.tech");
});

test("draft endpoint saves encrypted draft for owner and rejects non-owner", async () => {
  const db = createMockDb([
    {
      address: "alice@lorapok.tech",
      local_part: "alice",
      domain: "lorapok.tech",
      display_name: "Alice",
      owner_uid: "uid-alice@gmail.com",
      owner_email: "alice@gmail.com",
      status: "active",
      key_version: 1,
    },
  ]);

  const aliceHandler = makeHandlerForUser("alice@gmail.com", "teammate");
  const okRes = await aliceHandler.fetch(
    new Request("https://lorapok-mailbox.mdshuvo40.workers.dev/api/messages/draft", {
      method: "POST",
      headers: { authorization: "Bearer valid", "content-type": "application/json" },
      body: JSON.stringify({
        mailbox: "alice@lorapok.tech",
        draftEnvelope: { version: 1, ciphertext: "abc" },
      }),
    }),
    { MAILBOX_DB: db }
  );
  assert.equal(okRes.status, 200);
  assert.equal(db.messages.length, 1);

  const otherHandler = makeHandlerForUser("bob@gmail.com", "teammate");
  const forbidRes = await otherHandler.fetch(
    new Request("https://lorapok-mailbox.mdshuvo40.workers.dev/api/messages/draft", {
      method: "POST",
      headers: { authorization: "Bearer valid", "content-type": "application/json" },
      body: JSON.stringify({
        mailbox: "alice@lorapok.tech",
        draftEnvelope: { version: 1, ciphertext: "abc" },
      }),
    }),
    { MAILBOX_DB: db }
  );
  assert.equal(forbidRes.status, 403);
});
