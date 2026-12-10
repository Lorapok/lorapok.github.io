import test from "node:test";
import assert from "node:assert/strict";
import {
  generateMailboxKeyPair,
  unlockPrivateKey,
  encryptMailPayload,
  decryptMailPayload,
  sanitizeEmailHtml,
} from "../src/lib/mailboxCrypto.ts";

test("E2EE keygen, passphrase unlock, encrypt & decrypt round-trip", async () => {
  const passphrase = "correct-horse-battery-staple-99";
  const { publicKeyJwk, encryptedPrivateKey } = await generateMailboxKeyPair(passphrase);

  const unlockedKey = await unlockPrivateKey(encryptedPrivateKey, passphrase);
  const payload = {
    subject: "Confidential Q4 Roadmap",
    from: { name: "Maizied", address: "founder@lorapok.tech" },
    to: [{ name: "Office", address: "office@lorapok.tech" }],
    text: "Top secret roadmap details.",
    html: "<p>Top secret <strong>roadmap</strong> details.</p>",
    attachments: [],
    sentAt: new Date().toISOString(),
  };

  const envelope = await encryptMailPayload(payload, publicKeyJwk);
  assert.equal(envelope.algorithm, "ECDH-P256-HKDF-AES-256-GCM");
  assert.ok(!envelope.ciphertext.includes("Confidential"));

  const decrypted = await decryptMailPayload(envelope, unlockedKey);
  assert.deepEqual(decrypted, payload);
});

test("unlockPrivateKey rejects wrong passphrase", async () => {
  const { encryptedPrivateKey } = await generateMailboxKeyPair("strong-passphrase-1234");
  await assert.rejects(
    () => unlockPrivateKey(encryptedPrivateKey, "wrong-passphrase-1234"),
    /Invalid mailbox passphrase/
  );
});

test("decryptMailPayload rejects tampered ciphertext", async () => {
  const passphrase = "strong-passphrase-1234";
  const { publicKeyJwk, encryptedPrivateKey } = await generateMailboxKeyPair(passphrase);
  const unlockedKey = await unlockPrivateKey(encryptedPrivateKey, passphrase);

  const envelope = await encryptMailPayload(
    {
      subject: "Hi",
      from: { name: "A", address: "a@lorapok.tech" },
      to: [{ address: "b@lorapok.tech" }],
      text: "hello",
      html: "",
      sentAt: new Date().toISOString(),
    },
    publicKeyJwk
  );

  // Flip a character in the middle of the base64 ciphertext
  const mid = Math.floor(envelope.ciphertext.length / 2);
  const flipped = envelope.ciphertext[mid] === "A" ? "B" : "A";
  envelope.ciphertext = envelope.ciphertext.slice(0, mid) + flipped + envelope.ciphertext.slice(mid + 1);

  await assert.rejects(() => decryptMailPayload(envelope, unlockedKey));
});

test("sanitizeEmailHtml strips scripts, event handlers, and javascript URIs", () => {
  const dirty = `<div onclick="alert(1)"><script>steal()</script><a href="javascript:evil()">Click</a><p>Safe</p></div>`;
  const clean = sanitizeEmailHtml(dirty);
  assert.ok(!clean.includes("<script"));
  assert.ok(!clean.includes("onclick"));
  assert.ok(!clean.includes("javascript:"));
  assert.ok(clean.includes("<p>Safe</p>"));
});

test("sanitizeEmailHtml blocks unquoted, obfuscated URIs, slash event handlers, and nested tags", () => {
  const dirty = [
    `<a href=javascript:alert(1)>Unquoted</a>`,
    `<a href="java&#x09;script:alert(2)">TabEntity</a>`,
    `<a href="&#106;avascript:alert(3)">DecEntity</a>`,
    `<img/onerror=alert(4) src="https://lorapok.tech/logo.png">`,
    `<scr<script>ipt>alert(5)</scr</script>ipt>`,
    `<a href="&#999999999;https://lorapok.tech">OutOfRange</a>`,
    `<a href="https://lorapok.tech/docs">Safe Link</a>`,
  ].join("");

  const clean = sanitizeEmailHtml(dirty);
  assert.ok(!/javascript:/i.test(clean));
  assert.ok(!/onerror/i.test(clean));
  assert.ok(!/<script/i.test(clean));
  assert.ok(clean.includes(`href="https://lorapok.tech/docs"`));
  assert.ok(clean.includes(`src="https://lorapok.tech/logo.png"`));
});
