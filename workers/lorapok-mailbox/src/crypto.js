const ECDH_PARAMS = { name: "ECDH", namedCurve: "P-256" };
const HKDF_INFO = new TextEncoder().encode("lorapok-e2ee-mailbox-v1");

export function toBase64(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function encryptEnvelopeForPublicKey(payload, recipientPublicKeyJwk) {
  const recipientPublicKey = await crypto.subtle.importKey(
    "jwk",
    recipientPublicKeyJwk,
    ECDH_PARAMS,
    false,
    []
  );
  const ephemeral = await crypto.subtle.generateKey(ECDH_PARAMS, true, ["deriveBits"]);
  const ephemeralPublicKeyJwk = await crypto.subtle.exportKey("jwk", ephemeral.publicKey);
  const sharedBits = await crypto.subtle.deriveBits(
    { name: "ECDH", public: recipientPublicKey },
    ephemeral.privateKey,
    256
  );

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const hkdfKey = await crypto.subtle.importKey("raw", sharedBits, "HKDF", false, ["deriveKey"]);
  const aesKey = await crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt, info: HKDF_INFO },
    hkdfKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"]
  );

  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aesKey, encoded)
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

function decodeQuotedPrintable(input) {
  return input
    .replace(/=\r?\n/g, "")
    .replace(/=([0-9A-Fa-f]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function decodePartBody(body, transferEncoding) {
  const enc = (transferEncoding || "").toLowerCase().trim();
  if (enc === "base64") {
    try {
      const cleaned = body.replace(/\s+/g, "");
      const bin = atob(cleaned);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      return { text: new TextDecoder("utf-8", { fatal: false }).decode(bytes), base64: cleaned };
    } catch {
      return { text: body, base64: "" };
    }
  }
  if (enc === "quoted-printable") {
    return { text: decodeQuotedPrintable(body), base64: "" };
  }
  return { text: body, base64: "" };
}

function splitHeadersAndBody(raw) {
  const match = raw.match(/\r?\n\r?\n/);
  if (!match || match.index === undefined) return { headerBlock: raw, body: "" };
  return {
    headerBlock: raw.slice(0, match.index),
    body: raw.slice(match.index + match[0].length),
  };
}

function parseHeaders(headerBlock) {
  const unfolded = headerBlock.replace(/\r?\n[ \t]+/g, " ");
  const headers = {};
  for (const line of unfolded.split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const val = line.slice(idx + 1).trim();
    headers[key] = headers[key] ? `${headers[key]}, ${val}` : val;
  }
  return headers;
}

function extractBoundary(contentType) {
  const m = contentType?.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  return m ? m[1] || m[2] : null;
}

function extractFilename(disposition, contentType) {
  const m =
    disposition?.match(/filename\*?=(?:UTF-8'')?"?([^";\r\n]+)"?/i) ||
    contentType?.match(/name="?([^";\r\n]+)"?/i);
  return m ? m[1].trim() : "attachment";
}

function walkMimePart(rawPart, state) {
  const { headerBlock, body } = splitHeadersAndBody(rawPart);
  const headers = parseHeaders(headerBlock);
  const contentType = headers["content-type"] || "text/plain; charset=utf-8";
  const transferEncoding = headers["content-transfer-encoding"] || "";
  const disposition = headers["content-disposition"] || "";

  const boundary = extractBoundary(contentType);
  if (boundary && contentType.toLowerCase().includes("multipart/")) {
    const delimiter = `--${boundary}`;
    const chunks = body.split(delimiter).slice(1);
    for (const chunk of chunks) {
      if (chunk.startsWith("--")) break;
      const trimmed = chunk.replace(/^\r?\n/, "").replace(/\r?\n$/, "");
      if (trimmed) walkMimePart(trimmed, state);
    }
    return;
  }

  const mimeLower = contentType.split(";")[0].trim().toLowerCase();
  const isAttachment =
    disposition.toLowerCase().includes("attachment") ||
    (disposition.toLowerCase().includes("inline") && !mimeLower.startsWith("text/"));

  if (isAttachment) {
    const decoded = decodePartBody(body, transferEncoding);
    const b64 = decoded.base64 || btoa(unescape(encodeURIComponent(decoded.text)));
    state.attachments.push({
      filename: extractFilename(disposition, contentType),
      contentType: mimeLower || "application/octet-stream",
      size: Math.floor((b64.length * 3) / 4),
      contentBase64: b64,
    });
    return;
  }

  const decoded = decodePartBody(body, transferEncoding);
  if (mimeLower === "text/html" && !state.html) {
    state.html = decoded.text;
  } else if (mimeLower === "text/plain" && !state.text) {
    state.text = decoded.text;
  } else if (!state.text && mimeLower.startsWith("text/")) {
    state.text = decoded.text;
  }
}

export function parseRawMimeEmail(rawEmailText) {
  const { headerBlock } = splitHeadersAndBody(rawEmailText);
  const headers = parseHeaders(headerBlock);
  const state = { text: "", html: "", attachments: [] };
  walkMimePart(rawEmailText, state);
  return {
    headers,
    subject: headers["subject"] || "(no subject)",
    messageId: headers["message-id"] || `<${crypto.randomUUID()}@lorapok.tech>`,
    inReplyTo: headers["in-reply-to"] || null,
    references: headers["references"] || "",
    text: state.text,
    html: state.html,
    attachments: state.attachments,
  };
}
