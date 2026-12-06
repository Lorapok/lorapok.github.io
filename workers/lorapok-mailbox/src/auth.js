const JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

let cachedJwks = null;
let jwksExpiresAt = 0;

export function decodeBase64Url(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

function decodeJsonPart(value) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
}

async function getJwks() {
  const now = Date.now();
  if (cachedJwks && now < jwksExpiresAt) return cachedJwks;
  const response = await fetch(JWKS_URL, { headers: { accept: "application/json" } });
  if (!response.ok) throw new Error("Identity signing keys are unavailable");
  cachedJwks = await response.json();
  const maxAge = Number(response.headers.get("cache-control")?.match(/max-age=(\d+)/)?.[1] || 300);
  jwksExpiresAt = now + Math.min(Math.max(maxAge, 60), 21600) * 1000;
  return cachedJwks;
}

export async function verifyFirebaseToken(token, projectId, nowSeconds = Math.floor(Date.now() / 1000)) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new Error("Malformed identity token");
  const [headerPart, payloadPart, signaturePart] = parts;
  const header = decodeJsonPart(headerPart);
  const payload = decodeJsonPart(payloadPart);
  if (header.alg !== "RS256" || !header.kid) throw new Error("Unsupported identity token");

  const expectedIssuer = `https://securetoken.google.com/${projectId}`;
  if (payload.aud !== projectId || payload.iss !== expectedIssuer || !payload.sub) {
    throw new Error("Identity token does not match Lorapok Labs");
  }
  if (typeof payload.exp !== "number" || payload.exp <= nowSeconds) {
    throw new Error("Identity session expired");
  }
  if (typeof payload.iat !== "number" || payload.iat > nowSeconds + 300) {
    throw new Error("Invalid identity token timestamp");
  }
  if (!payload.email || payload.email_verified !== true) {
    throw new Error("Verified email required");
  }
  if (!payload.firebase?.sign_in_second_factor) {
    throw new Error("Two-factor authentication required");
  }

  const jwks = await getJwks();
  const jwk = (jwks.keys || []).find((k) => k.kid === header.kid);
  if (!jwk) throw new Error("Identity signing key not found");

  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    decodeBase64Url(signaturePart),
    new TextEncoder().encode(`${headerPart}.${payloadPart}`)
  );
  if (!valid) throw new Error("Invalid identity token signature");
  return payload;
}

export async function fetchFirestoreUser(projectId, uid, idToken) {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/users/${encodeURIComponent(uid)}`;
  const res = await fetch(url, {
    headers: { authorization: `Bearer ${idToken}` },
  });
  if (!res.ok) return null;
  const doc = await res.json();
  const fields = doc.fields || {};
  return {
    uid,
    email: String(fields.email?.stringValue || "").toLowerCase(),
    role: String(fields.role?.stringValue || "viewer"),
    status: String(fields.status?.stringValue || "pending"),
    displayName: String(fields.displayName?.stringValue || ""),
  };
}

export function isSuperAdminIdentity(tokenPayload, userRecord, superAdminEmail) {
  const expected = String(superAdminEmail || "mdshuvo40@gmail.com").trim().toLowerCase();
  const tokenEmail = String(tokenPayload?.email || "").trim().toLowerCase();
  return (
    tokenEmail === expected &&
    tokenPayload?.email_verified === true &&
    userRecord?.status === "active" &&
    userRecord?.role === "super-admin"
  );
}
