import { useState } from "react";
import { Activity, Database, ExternalLink, Network, RefreshCw, Server } from "lucide-react";
import { LORAPOK_MICROSERVICES, probeMicroserviceHealth, type LorapokMicroservice } from "../../lib/microservices";

interface ProbeResult {
  ok: boolean;
  latencyMs: number;
  status: string;
}

export default function MicroservicesPanel() {
  const [probes, setProbes] = useState<Record<string, ProbeResult>>({});
  const [probing, setProbing] = useState(false);
  const [filter, setFilter] = useState<LorapokMicroservice["category"] | "all">("all");

  const runProbes = async () => {
    setProbing(true);
    const entries = await Promise.all(
      LORAPOK_MICROSERVICES.map(async (svc) => [svc.id, await probeMicroserviceHealth(svc)] as const),
    );
    setProbes(Object.fromEntries(entries));
    setProbing(false);
  };

  const visible = LORAPOK_MICROSERVICES.filter((s) => filter === "all" || s.category === filter);

  return (
    <div className="dev-panel-content">
      <div className="dev-panel-header">
        <div>
          <div className="dev-kicker"><Network size={13} /> INTERCONNECTED ECOSYSTEM MESH</div>
          <div className="dev-panel-title">Microservices <span>&amp; Database</span></div>
          <div className="dev-panel-sub">Unified service registry, D1 + Firestore + MySQL database topology, and cross-app event contracts for all Lorapok Labs apps.</div>
        </div>
        <button type="button" className="dev-btn dev-btn-primary" onClick={() => void runProbes()} disabled={probing}>
          <RefreshCw size={15} className={probing ? "dev-auth-spinner" : ""} /> {probing ? "Probing Mesh…" : "Probe All Services"}
        </button>
      </div>

      <div className="dev-g4" style={{ marginBottom: "1rem" }}>
        <div className="dev-card dev-card-sm"><div className="dev-stat-num">{LORAPOK_MICROSERVICES.length}</div><div className="dev-stat-label">registered microservices</div></div>
        <div className="dev-card dev-card-sm"><div className="dev-stat-num">3</div><div className="dev-stat-label">database engines (D1 · Firestore · MySQL)</div></div>
        <div className="dev-card dev-card-sm"><div className="dev-stat-num">{Object.values(probes).filter((p) => p.ok).length}/{Object.keys(probes).length || LORAPOK_MICROSERVICES.length}</div><div className="dev-stat-label">live health probes</div></div>
        <div className="dev-card dev-card-sm"><div className="dev-stat-num">SSO + JWT</div><div className="dev-stat-label">unified auth bridge</div></div>
      </div>

      <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap", marginBottom: "1rem" }}>
        {(["all", "core", "office", "commerce", "clinical", "ai"] as const).map((cat) => (
          <button
            key={cat}
            type="button"
            className={`dev-btn dev-btn-sm ${filter === cat ? "dev-btn-primary" : "dev-btn-ghost"}`}
            onClick={() => setFilter(cat)}
          >
            {cat.toUpperCase()}
          </button>
        ))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(310px, 1fr))", gap: "0.85rem" }}>
        {visible.map((svc) => {
          const probe = probes[svc.id];
          return (
            <article key={svc.id} className="dev-card" style={{ padding: "1rem", display: "grid", gap: "0.55rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span className="dev-pill">{svc.category.toUpperCase()}</span>
                {probe ? (
                  <span className="dev-pill" style={{ color: probe.ok ? "#34d399" : "#f87171" }}>
                    <Activity size={12} /> {probe.status} ({probe.latencyMs}ms)
                  </span>
                ) : (
                  <span className="dev-pill" style={{ opacity: 0.7 }}>{svc.protocol}</span>
                )}
              </div>
              <h3 style={{ margin: 0, fontSize: "1rem", display: "flex", alignItems: "center", gap: 6 }}>
                <Server size={15} /> {svc.name}
              </h3>
              <p style={{ margin: 0, fontSize: "0.82rem", opacity: 0.8 }}>{svc.description}</p>
              <div style={{ fontSize: "0.76rem", display: "flex", alignItems: "center", gap: 6, opacity: 0.85 }}>
                <Database size={13} /> <span>{svc.database}</span>
              </div>
              {(svc.eventsEmitted.length > 0 || svc.eventsConsumed.length > 0) && (
                <div style={{ fontSize: "0.72rem", opacity: 0.75 }}>
                  {svc.eventsEmitted.length > 0 && <div>Emits: <code>{svc.eventsEmitted.join(", ")}</code></div>}
                  {svc.eventsConsumed.length > 0 && <div>Consumes: <code>{svc.eventsConsumed.join(", ")}</code></div>}
                </div>
              )}
              <a href={svc.domain} target="_blank" rel="noreferrer" className="dev-btn dev-btn-ghost dev-btn-sm" style={{ justifySelf: "start", marginTop: 4 }}>
                Open Service <ExternalLink size={12} />
              </a>
            </article>
          );
        })}
      </div>
    </div>
  );
}
