import type {
  DecryptedMailPayload,
  EncryptedEnvelope,
  EncryptedPrivateKeyBundle,
} from "../types/mailbox";

const PBKDF2_ITERATIONS = 600_000;
const ECDH_PARAMS: EcKeyGenParams = { name: "ECDH", namedCurve: "P-256" };
const HKDF_INFO = new TextEncoder().encode("lorapok-e2ee-mailbox-v1");

function getCrypto(): Crypto {
  if (typeof globalThis !== "undefined" && globalThis.crypto?.subtle) {
    return globalThis.crypto;
  }
  throw new Error("Web Crypto API is unavailable in this environment.");
}

export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function derivePassphraseKey(
  passphrase: string,
  salt: Uint8Array,
  iterations = PBKDF2_ITERATIONS
): Promise<CryptoKey> {
  const cryptoApi = getCrypto();
  const baseKey = await cryptoApi.subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return cryptoApi.subtle.deriveKey(
    { name: "PBKDF2", salt: toArrayBuffer(salt), iterations, hash: "SHA-256" },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function generateMailboxKeyPair(passphrase: string): Promise<{
  publicKeyJwk: JsonWebKey;
  encryptedPrivateKey: EncryptedPrivateKeyBundle;
  privateKey: CryptoKey;
}> {
  if (passphrase.trim().length < 10) {
    throw new Error("Mailbox passphrase must be at least 10 characters.");
  }
  const cryptoApi = getCrypto();
  const keyPair = await cryptoApi.subtle.generateKey(ECDH_PARAMS, true, ["deriveBits"]);
  const publicKeyJwk = await cryptoApi.subtle.exportKey("jwk", keyPair.publicKey);
  const pkcs8 = new Uint8Array(await cryptoApi.subtle.exportKey("pkcs8", keyPair.privateKey));

  const salt = cryptoApi.getRandomValues(new Uint8Array(16));
  const iv = cryptoApi.getRandomValues(new Uint8Array(12));
  const wrappingKey = await derivePassphraseKey(passphrase, salt, PBKDF2_ITERATIONS);
  const ciphertext = new Uint8Array(
    await cryptoApi.subtle.encrypt(
      { name: "AES-GCM", iv: toArrayBuffer(iv) },
      wrappingKey,
      toArrayBuffer(pkcs8)
    )
  );

  return {
    publicKeyJwk,
    encryptedPrivateKey: {
      algorithm: "PBKDF2-AES-256-GCM",
      iterations: PBKDF2_ITERATIONS,
      salt: toBase64(salt),
      iv: toBase64(iv),
      ciphertext: toBase64(ciphertext),
    },
    privateKey: keyPair.privateKey,
  };
}

export async function unlockPrivateKey(
  bundle: EncryptedPrivateKeyBundle,
  passphrase: string
): Promise<CryptoKey> {
  const cryptoApi = getCrypto();
  const salt = fromBase64(bundle.salt);
  const iv = fromBase64(bundle.iv);
  const ciphertext = fromBase64(bundle.ciphertext);
  const wrappingKey = await derivePassphraseKey(passphrase, salt, bundle.iterations || PBKDF2_ITERATIONS);

  let pkcs8: ArrayBuffer;
  try {
    pkcs8 = await cryptoApi.subtle.decrypt(
      { name: "AES-GCM", iv: toArrayBuffer(iv) },
      wrappingKey,
      toArrayBuffer(ciphertext)
    );
  } catch {
    throw new Error("Invalid mailbox passphrase.");
  }

  return cryptoApi.subtle.importKey("pkcs8", pkcs8, ECDH_PARAMS, false, ["deriveBits"]);
}

async function deriveEnvelopeAesKey(
  privateKey: CryptoKey,
  publicKey: CryptoKey,
  salt: Uint8Array
): Promise<CryptoKey> {
  const cryptoApi = getCrypto();
  const sharedBits = await cryptoApi.subtle.deriveBits(
    { name: "ECDH", public: publicKey },
    privateKey,
    256
  );
  const hkdfKey = await cryptoApi.subtle.importKey("raw", sharedBits, "HKDF", false, ["deriveKey"]);
  return cryptoApi.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: toArrayBuffer(salt), info: toArrayBuffer(HKDF_INFO) },
    hkdfKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function encryptMailPayload(
  payload: DecryptedMailPayload,
  recipientPublicKeyJwk: JsonWebKey
): Promise<EncryptedEnvelope> {
  const cryptoApi = getCrypto();
  const recipientPublicKey = await cryptoApi.subtle.importKey(
    "jwk",
    recipientPublicKeyJwk,
    ECDH_PARAMS,
    false,
    []
  );
  const ephemeral = await cryptoApi.subtle.generateKey(ECDH_PARAMS, true, ["deriveBits"]);
  const ephemeralPublicKeyJwk = await cryptoApi.subtle.exportKey("jwk", ephemeral.publicKey);

  const salt = cryptoApi.getRandomValues(new Uint8Array(16));
  const iv = cryptoApi.getRandomValues(new Uint8Array(12));
  const aesKey = await deriveEnvelopeAesKey(ephemeral.privateKey, recipientPublicKey, salt);

  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const ciphertext = new Uint8Array(
    await cryptoApi.subtle.encrypt(
      { name: "AES-GCM", iv: toArrayBuffer(iv) },
      aesKey,
      toArrayBuffer(encoded)
    )
  );

  return {
    version: 1,
    algorithm: "ECDH-P256-HKDF-AES-256-GCM",
    ephemeralPublicKeyJwk,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(ciphertext),
  };
}

export async function decryptMailPayload(
  envelope: EncryptedEnvelope,
  recipientPrivateKey: CryptoKey
): Promise<DecryptedMailPayload> {
  const cryptoApi = getCrypto();
  const ephemeralPublicKey = await cryptoApi.subtle.importKey(
    "jwk",
    envelope.ephemeralPublicKeyJwk,
    ECDH_PARAMS,
    false,
    []
  );
  const salt = fromBase64(envelope.salt);
  const iv = fromBase64(envelope.iv);
  const ciphertext = fromBase64(envelope.ciphertext);
  const aesKey = await deriveEnvelopeAesKey(recipientPrivateKey, ephemeralPublicKey, salt);

  const plaintext = await cryptoApi.subtle.decrypt(
    { name: "AES-GCM", iv: toArrayBuffer(iv) },
    aesKey,
    toArrayBuffer(ciphertext)
  );
  return JSON.parse(new TextDecoder().decode(plaintext)) as DecryptedMailPayload;
}

const DANGEROUS_TAG_PAIR_RE =
  /<\s*(script|iframe|object|embed|form|meta|base|link)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi;
const DANGEROUS_TAG_SINGLE_RE =
  /<\s*\/?\s*(script|iframe|object|embed|form|meta|base|link)\b[^>]*\/?>/gi;
const EVENT_HANDLER_RE =
  /([\s/]+)on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;
const URI_ATTR_RE =
  /\b(href|src|action|formaction)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;

function safeCodePoint(num: number): string {
  return Number.isInteger(num) && num >= 0 && num <= 0x10ffff ? String.fromCodePoint(num) : "";
}

function isDangerousUri(rawValue: string): boolean {
  const decoded = rawValue
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex) => safeCodePoint(parseInt(hex, 16)))
    .replace(/&#([0-9]+);?/g, (_, dec) => safeCodePoint(parseInt(dec, 10)))
    .replace(/[\u0000-\u0020]+/g, "")
    .toLowerCase();
  return (
    decoded.startsWith("javascript:") ||
    decoded.startsWith("vbscript:") ||
    decoded.startsWith("data:text/html")
  );
}

/**
 * Strip dangerous tags, event handlers, and javascript:/data: script URIs
 * before rendering untrusted HTML emails inside a sandboxed iframe.
 */
export function sanitizeEmailHtml(rawHtml: string): string {
  if (!rawHtml) return "";
  let sanitized = rawHtml;
  for (let i = 0; i < 10; i += 1) {
    const next = sanitized
      .replace(DANGEROUS_TAG_PAIR_RE, "")
      .replace(DANGEROUS_TAG_SINGLE_RE, "")
      .replace(EVENT_HANDLER_RE, " ")
      .replace(URI_ATTR_RE, (match, attr, dq, sq, uq) => {
        const value = dq ?? sq ?? uq ?? "";
        return isDangerousUri(value) ? `${attr}="#"` : match;
      });
    if (next === sanitized) break;
    sanitized = next;
  }
  return sanitized;
}
