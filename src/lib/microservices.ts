export interface LorapokMicroservice {
  id: string;
  name: string;
  domain: string;
  healthUrl: string;
  category: "core" | "office" | "commerce" | "clinical" | "ai";
  protocol: string;
  database: string;
  description: string;
  eventsEmitted: string[];
  eventsConsumed: string[];
}

export const LORAPOK_MICROSERVICES: LorapokMicroservice[] = [
  {
    id: "lorapok-hub",
    name: "Lorapok Labs Hub",
    domain: "https://lorapok.tech",
    healthUrl: "/",
    category: "core",
    protocol: "React SPA + Edge",
    database: "Firestore + Static JSON",
    description: "Public portal, product universe, news wire, and Office shell.",
    eventsEmitted: ["news.published", "catalog.updated"],
    eventsConsumed: ["blog.published", "service.health"],
  },
  {
    id: "lorapok-sso",
    name: "Lorapok SSO",
    domain: "https://sso.lorapok.tech",
    healthUrl: "https://sso.lorapok.tech/health",
    category: "core",
    protocol: "OIDC / JWT Worker",
    database: "Cloudflare KV + Firestore",
    description: "Cross-app identity, role assertions, and Parasito JWT token issuer.",
    eventsEmitted: ["auth.session.issued", "auth.role.updated"],
    eventsConsumed: ["office.user.approved"],
  },
  {
    id: "lorapok-mailbox",
    name: "Encrypted Mailbox",
    domain: "https://mailbox.lorapok.tech",
    healthUrl: "https://mailbox.lorapok.tech/api/health",
    category: "office",
    protocol: "E2EE REST + WebPush",
    database: "Cloudflare D1 (SQLite)",
    description: "Zero-plaintext encrypted email, drafts, and push notifications.",
    eventsEmitted: ["mail.received", "mail.sent"],
    eventsConsumed: ["auth.session.issued"],
  },
  {
    id: "lorapok-parasito",
    name: "Parasito Communications SFU",
    domain: "https://meet.lorapok.tech",
    healthUrl: "https://meet.lorapok.tech/",
    category: "office",
    protocol: "WebRTC / XMPP (Prosody + Jicofo + JVB)",
    database: "Firestore parasito_meetings + parasito_channels",
    description: "Self-hosted Teams & Discord style voice/video channels with Lobby, Breakout Rooms, Polls, and Recording.",
    eventsEmitted: ["meeting.started", "meeting.ended", "recording.ready"],
    eventsConsumed: ["auth.session.issued"],
  },
  {
    id: "lolabo-agent",
    name: "LoLaBo Research Agent",
    domain: "https://lorapok.tech/blog/",
    healthUrl: "/blog/posts.json",
    category: "ai",
    protocol: "Hourly Cron + Quality Gate",
    database: "Firestore blog_posts + Git Archive",
    description: "Hourly autonomous research, peer review, and Discord/blog publishing.",
    eventsEmitted: ["blog.published", "news.published"],
    eventsConsumed: ["research.queued"],
  },
  {
    id: "lorahost",
    name: "LoraHost Cloud",
    domain: "https://lorahost.lorapok.tech",
    healthUrl: "https://lorahost.lorapok.tech/",
    category: "commerce",
    protocol: "Cloudflare Pages Functions",
    database: "D1 + ChemiCloud Reseller API",
    description: "Domain registration, NVMe hosting, and GPU workspace storefront.",
    eventsEmitted: ["order.provisioned", "domain.registered"],
    eventsConsumed: ["catalog.updated"],
  },
  {
    id: "lorapok-retail",
    name: "Lorapok Retail POS",
    domain: "https://inventory.lorapok.tech",
    healthUrl: "https://inventory.lorapok.tech/",
    category: "commerce",
    protocol: "Laravel 13 + Livewire 4",
    database: "Per-Tenant Isolated MySQL",
    description: "Multi-tenant IMEI inventory, POS billing, and hardware bridge.",
    eventsEmitted: ["sale.completed", "stock.low"],
    eventsConsumed: ["auth.session.issued"],
  },
  {
    id: "automate",
    name: "Automate Hospital OS",
    domain: "https://automate.lorapok.tech",
    healthUrl: "https://automate.lorapok.tech/healthz",
    category: "clinical",
    protocol: "Laravel + FHIR REST",
    database: "MySQL + Audit Ledger",
    description: "114+ clinical, pharmacy, lab, radiology, and hospital operations modules.",
    eventsEmitted: ["clinical.alert", "deploy.verified"],
    eventsConsumed: ["auth.session.issued"],
  },
  {
    id: "api-atlas",
    name: "Lorapok API Atlas",
    domain: "https://atlas.lorapok.tech",
    healthUrl: "https://atlas.lorapok.tech/",
    category: "core",
    protocol: "MCP + REST Runner",
    database: "Static Index + Edge Cache",
    description: "2,100+ public API directory with live browser runner and MCP server.",
    eventsEmitted: ["api.tested"],
    eventsConsumed: [],
  },
  {
    id: "seeyou",
    name: "SeeYou AI SEO",
    domain: "https://seeyou.lorapok.tech",
    healthUrl: "https://seeyou.lorapok.tech/",
    category: "ai",
    protocol: "Remote MCP + REST",
    database: "D1 / Edge Analytics",
    description: "Agentic SEO & AI Engine Optimization crawler and remediation platform.",
    eventsEmitted: ["audit.completed"],
    eventsConsumed: ["blog.published"],
  },
];

export async function probeMicroserviceHealth(service: LorapokMicroservice): Promise<{
  ok: boolean;
  latencyMs: number;
  status: string;
}> {
  const start = performance.now();
  try {
    const isSameOrigin = service.healthUrl.startsWith("/");
    const res = await fetch(service.healthUrl, {
      method: "GET",
      mode: isSameOrigin ? "same-origin" : "no-cors",
      cache: "no-store",
    });
    const latencyMs = Math.round(performance.now() - start);
    if (res.type === "opaque") {
      return { ok: true, latencyMs, status: "Reachable (cross-origin)" };
    }
    return {
      ok: res.ok,
      latencyMs,
      status: res.ok ? `HTTP ${res.status}` : `HTTP ${res.status}`,
    };
  } catch {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - start),
      status: "Unreachable",
    };
  }
}
