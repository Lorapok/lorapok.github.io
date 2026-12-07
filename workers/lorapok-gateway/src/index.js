// Lorapok Labs Unified Microservice Gateway Worker
// Routes service discovery, cross-app event dispatch, and D1-backed office endpoints.

const DEFAULT_SERVICES = [
  { id: "lorapok-hub", name: "Lorapok Labs Hub", domain: "https://lorapok.tech", health_url: "https://lorapok.tech/", category: "core", protocol: "SPA/Edge" },
  { id: "lorapok-sso", name: "Lorapok SSO", domain: "https://sso.lorapok.tech", health_url: "https://sso.lorapok.tech/health", category: "core", protocol: "OIDC/JWT" },
  { id: "lorapok-mailbox", name: "Encrypted Mailbox", domain: "https://mailbox.lorapok.tech", health_url: "https://mailbox.lorapok.tech/api/health", category: "office", protocol: "E2EE/REST" },
  { id: "lorapok-jitsi", name: "Jitsi Meet SFU", domain: "https://meet.lorapok.tech", health_url: "https://meet.lorapok.tech/", category: "office", protocol: "WebRTC/XMPP" },
  { id: "lolabo-agent", name: "LoLaBo Research Agent", domain: "https://lorapok.tech/blog/", health_url: "https://lorapok.tech/blog/posts.json", category: "ai", protocol: "Cron/Firestore" },
  { id: "lorahost", name: "LoraHost Cloud", domain: "https://lorahost.lorapok.tech", health_url: "https://lorahost.lorapok.tech/", category: "commerce", protocol: "Pages/Functions" },
  { id: "lorapok-retail", name: "Lorapok Retail POS", domain: "https://inventory.lorapok.tech", health_url: "https://inventory.lorapok.tech/", category: "commerce", protocol: "Laravel/MySQL" },
  { id: "automate", name: "Automate Hospital OS", domain: "https://automate.lorapok.tech", health_url: "https://automate.lorapok.tech/healthz", category: "clinical", protocol: "Laravel/REST" },
  { id: "api-atlas", name: "Lorapok API Atlas", domain: "https://atlas.lorapok.tech", health_url: "https://atlas.lorapok.tech/", category: "core", protocol: "MCP/REST" },
  { id: "seeyou", name: "SeeYou AI SEO", domain: "https://seeyou.lorapok.tech", health_url: "https://seeyou.lorapok.tech/", category: "ai", protocol: "MCP/REST" },
];

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim());
  const allowOrigin = allowed.includes(origin) ? origin : "https://lorapok.tech";
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Lorapok-Service",
  };
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    const url = new URL(request.url);
    if (url.pathname === "/health" || url.pathname === "/api/health") {
      return json({ ok: true, service: "lorapok-gateway", services: DEFAULT_SERVICES.length, timestamp: new Date().toISOString() }, 200, cors);
    }

    if (url.pathname === "/api/services" && request.method === "GET") {
      if (env.DB) {
        const { results } = await env.DB.prepare("SELECT * FROM services ORDER BY category, name").all();
        if (results?.length) return json({ services: results }, 200, cors);
      }
      return json({ services: DEFAULT_SERVICES }, 200, cors);
    }

    if (url.pathname === "/api/events/dispatch" && request.method === "POST") {
      const body = await request.json().catch(() => null);
      if (!body || !body.source_service || !body.target_service || !body.event_type) {
        return json({ error: "source_service, target_service, and event_type are required" }, 400, cors);
      }
      const id = crypto.randomUUID();
      if (env.DB) {
        await env.DB.prepare(
          "INSERT INTO service_events (id, source_service, target_service, event_type, payload_json, delivery_status) VALUES (?, ?, ?, ?, ?, 'queued')"
        ).bind(id, body.source_service, body.target_service, body.event_type, JSON.stringify(body.payload || {})).run();
      }
      return json({ ok: true, event_id: id, status: "queued" }, 202, cors);
    }

    return json({ error: "Not found" }, 404, cors);
  },
};
