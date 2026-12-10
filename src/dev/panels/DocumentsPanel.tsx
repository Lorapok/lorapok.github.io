import { detectFileKind } from "../../lib/filePreview";
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { collection, deleteDoc, doc, onSnapshot, serverTimestamp, setDoc } from "../../lib/hostFirestore";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import {
  BookOpen, Download, Edit3, Eye, FileText, Pin, Plus, Printer, Search, Trash2, UploadCloud,
} from "lucide-react";
import { db, storage } from "../../lib/firebase";
import { useDevAuth } from "../DevAuth";
import {
  FileKindIcon, UniversalFileViewer, type UniversalFileKind,
} from "../components/UniversalFileViewer";

type DocCategory = "SOP" | "Architecture" | "Runbook" | "Legal" | "Meeting Notes" | "Media & Files";

interface OfficeDocument {
  id: string;
  title: string;
  category: DocCategory;
  content: string;
  tags: string[];
  pinned: boolean;
  authorEmail: string;
  updatedAt: string;
  fileKind?: UniversalFileKind;
  fileUrl?: string;
  mimeType?: string;
  fileSize?: number;
}

const CATEGORIES: DocCategory[] = ["SOP", "Architecture", "Runbook", "Legal", "Meeting Notes", "Media & Files"];
const STORAGE_KEY = "lorapok-office-documents-v1";

const SEED_DOCS: OfficeDocument[] = [
  {
    id: "doc-microservice-arch",
    title: "Lorapok Labs Microservice & Database Architecture",
    category: "Architecture",
    pinned: true,
    tags: ["microservices", "d1", "firestore", "sso"],
    authorEmail: "lorapokdev@gmail.com",
    updatedAt: "2026-12-07",
    content: `# Lorapok Labs Microservice & Database Architecture

## Core Principles
1. **Unified Identity**: \`lorapok-sso\` issues OIDC/JWT claims consumed by Office, Mailbox, Parasito SFU, Automate, and Retail.
2. **Domain Databases**:
   - **Firestore**: Real-time Office state (\`office_documents\`, \`office_modules\`, \`chat_rooms\`, \`parasito_meetings\`, \`parasito_channels\`, \`blog_posts\`).
   - **Cloudflare D1**: Relational microservice registry, event queue (\`service_events\`), and E2EE Mailbox storage.
   - **Isolated MySQL**: Per-tenant SaaS databases for Lorapok Retail and Automate Hospital OS.
3. **Gateway Event Bus**: \`workers/lorapok-gateway\` routes \`POST /api/events/dispatch\` across services.`,
  },
  {
    id: "doc-parasito-runbook",
    title: "Self-Hosted Parasito SFU (meet.lorapok.tech) Runbook",
    category: "Runbook",
    pinned: true,
    tags: ["parasito", "webrtc", "sfu", "office"],
    authorEmail: "lorapokdev@gmail.com",
    updatedAt: "2026-12-07",
    content: `# Parasito Self-Hosting Runbook

- **Stack location**: \`infra/jitsi-meet/docker-compose.yml\`
- **Components**: Prosody (XMPP + JWT), Jicofo (Focus), JVB (SFU on UDP 10000), Web, and optional Jibri (Recording/Streaming).
- **Footprint**: ~2.8 GB images (within 5 GB host budget).
- **Commands**:
  \`\`\`bash
  cd infra/jitsi-meet && cp .env.example .env
  docker compose up -d
  \`\`\``,
  },
];

function readLocalDocs(): OfficeDocument[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return SEED_DOCS;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length ? parsed : SEED_DOCS;
  } catch {
    return SEED_DOCS;
  }
}

export default function DocumentsPanel() {
  const { user } = useDevAuth();
  const [docs, setDocs] = useState<OfficeDocument[]>(readLocalDocs);
  const [selectedId, setSelectedId] = useState<string>(() => readLocalDocs()[0]?.id || "");
  const [categoryFilter, setCategoryFilter] = useState<DocCategory | "All">("All");
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<"preview" | "edit">("preview");
  const [syncMsg, setSyncMsg] = useState("");
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(docs));
    } catch {
      // ignore
    }
  }, [docs]);

  useEffect(() => {
    const ref = collection(db, "office_documents");
    return onSnapshot(
      ref,
      (snap) => {
        if (snap.empty) return;
        const remote = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            title: String(data.title || "Untitled Document"),
            category: (CATEGORIES.includes(data.category) ? data.category : "SOP") as DocCategory,
            content: String(data.content || ""),
            tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
            pinned: Boolean(data.pinned),
            authorEmail: String(data.authorEmail || "office@lorapok.tech"),
            updatedAt: String(data.updatedAt || new Date().toISOString().slice(0, 10)),
            fileKind: data.fileKind as UniversalFileKind | undefined,
            fileUrl: typeof data.fileUrl === "string" ? data.fileUrl : undefined,
            mimeType: typeof data.mimeType === "string" ? data.mimeType : undefined,
            fileSize: typeof data.fileSize === "number" ? data.fileSize : undefined,
          };
        });
        setDocs(remote);
      },
      () => {
        // Keep local docs if Firestore rules or network unavailable
      },
    );
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return docs
      .filter((d) => categoryFilter === "All" || d.category === categoryFilter)
      .filter((d) => !q || `${d.title} ${d.category} ${d.tags.join(" ")} ${d.content}`.toLowerCase().includes(q))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  }, [docs, categoryFilter, query]);

  const activeDoc = docs.find((d) => d.id === selectedId) || filtered[0] || null;

  const persistDoc = async (docItem: OfficeDocument) => {
    setDocs((prev) => {
      const exists = prev.some((d) => d.id === docItem.id);
      return exists ? prev.map((d) => (d.id === docItem.id ? docItem : d)) : [docItem, ...prev];
    });
    setSyncMsg("Saved locally");
    try {
      await setDoc(doc(db, "office_documents", docItem.id), {
        ...docItem,
        authorUid: user?.uid || "local",
        updatedServerAt: serverTimestamp(),
      }, { merge: true });
      setSyncMsg("Synced to Office Cloud");
    } catch {
      setSyncMsg("Saved locally (offline mode)");
    }
  };

  const createNew = () => {
    const id = `doc-${Date.now().toString(36)}`;
    const next: OfficeDocument = {
      id,
      title: "Untitled Office Document",
      category: "SOP",
      content: "# Untitled Document\n\nWrite your SOP, architecture note, or meeting summary here.\n",
      tags: ["office"],
      pinned: false,
      authorEmail: user?.email || "office@lorapok.tech",
      updatedAt: new Date().toISOString().slice(0, 10),
    };
    void persistDoc(next);
    setSelectedId(id);
    setMode("edit");
  };

  const removeDoc = async (id: string) => {
    setDocs((prev) => prev.filter((d) => d.id !== id));
    if (selectedId === id) setSelectedId("");
    try {
      await deleteDoc(doc(db, "office_documents", id));
    } catch {
      // ignore
    }
  };

  const downloadMarkdown = (d: OfficeDocument) => {
    const blob = new Blob([d.content], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${d.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "document"}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleUploadFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploading(true);
    setSyncMsg("Uploading files…");
    for (const file of Array.from(fileList)) {
      const id = `file-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const kind = detectFileKind(file.type, file.name);
      let fileUrl = "";
      let textContent = "";

      if (kind === "markdown" || kind === "code") {
        try { textContent = await file.text(); } catch { /* ignore */ }
      }

      try {
        const storageRef = ref(storage, `office_files/${user?.uid || "shared"}/${id}-${file.name}`);
        await uploadBytes(storageRef, file, { contentType: file.type || "application/octet-stream" });
        fileUrl = await getDownloadURL(storageRef);
      } catch {
        setSyncMsg(`Upload failed for ${file.name}. No shared document was created. Please retry when storage is available.`);
        continue;
      }

      const nextDoc: OfficeDocument = {
        id,
        title: file.name,
        category: "Media & Files",
        content: textContent,
        tags: [kind, "upload"],
        pinned: false,
        authorEmail: user?.email || "office@lorapok.tech",
        updatedAt: new Date().toISOString().slice(0, 10),
        fileKind: kind,
        fileUrl,
        mimeType: file.type || "application/octet-stream",
        fileSize: file.size,
      };
      await persistDoc(nextDoc);
      setSelectedId(id);
      setMode("preview");
    }
    setUploading(false);
  };

  const onFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    void handleUploadFiles(e.target.files);
    e.target.value = "";
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    void handleUploadFiles(e.dataTransfer.files);
  };

  return (
    <div className="dev-panel-content">
      <div className="dev-panel-header">
        <div>
          <div className="dev-kicker"><BookOpen size={13} /> OFFICE KNOWLEDGE BASE &amp; UNIVERSAL VIEWER</div>
          <div className="dev-panel-title">Office <span>Documents &amp; Media</span></div>
          <div className="dev-panel-sub">Upload and preview PDFs, Images, Videos, Audio, Markdown, Code, and SOPs with animated motion controls.</div>
        </div>
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
          {syncMsg && <span className="dev-pill">{syncMsg}</span>}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,application/pdf,video/*,audio/*,.md,.txt,.json,.csv,.ts,.tsx,.js,.py,.yml,.yaml"
            style={{ display: "none" }}
            onChange={onFileInputChange}
          />
          <button
            type="button"
            className="dev-btn dev-btn-ghost"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            <UploadCloud size={15} /> {uploading ? "Uploading…" : "Upload PDF / Image / Video"}
          </button>
          <button type="button" className="dev-btn dev-btn-primary" onClick={createNew}>
            <Plus size={15} /> New Document
          </button>
        </div>
      </div>

      {/* Drag & Drop Universal File Zone */}
      <div
        onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
        onDragLeave={() => setDragActive(false)}
        onDrop={onDrop}
        onClick={() => fileInputRef.current?.click()}
        style={{
          marginBottom: "1rem",
          padding: "0.85rem 1rem",
          borderRadius: 12,
          border: dragActive ? "1.5px dashed var(--dev-green)" : "1px dashed rgba(255,255,255,0.16)",
          background: dragActive ? "rgba(103,245,187,0.08)" : "rgba(255,255,255,0.02)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.75rem",
          cursor: "pointer",
          fontSize: "0.82rem",
        }}
      >
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <UploadCloud size={16} />
          <span>Drag &amp; drop or click to upload <strong>PDF, Images, Video, Audio, Markdown, JSON, CSV, or Code</strong></span>
        </span>
        <span className="dev-pill">Motion Viewer Ready</span>
      </div>

      <div className="lpk-docs-grid">
        {/* Left Document List */}
        <aside className="dev-card" style={{ padding: "0.85rem", display: "grid", gap: "0.75rem" }}>
          <label className="studio-search" style={{ width: "100%" }}>
            <Search size={14} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search documents or tags…" />
          </label>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem" }}>
            {(["All", ...CATEGORIES] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                className={`dev-btn dev-btn-sm ${categoryFilter === cat ? "dev-btn-primary" : "dev-btn-ghost"}`}
                onClick={() => setCategoryFilter(cat)}
              >
                {cat}
              </button>
            ))}
          </div>
          <div style={{ display: "grid", gap: "0.45rem", maxHeight: "60vh", overflowY: "auto" }}>
            {filtered.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedId(item.id)}
                style={{
                  textAlign: "left",
                  padding: "0.65rem",
                  borderRadius: 10,
                  border: activeDoc?.id === item.id ? "1px solid rgba(245,158,11,0.55)" : "1px solid rgba(255,255,255,0.08)",
                  background: activeDoc?.id === item.id ? "rgba(245,158,11,0.1)" : "rgba(255,255,255,0.02)",
                  color: "inherit",
                  cursor: "pointer",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.7rem", opacity: 0.75 }}>
                  <span>{item.category}</span>
                  <span>{item.pinned ? "📌 " : ""}{item.updatedAt}</span>
                </div>
                <div style={{ fontWeight: 600, fontSize: "0.88rem", marginTop: 3, display: "flex", alignItems: "center", gap: 6 }}>
                  <FileKindIcon kind={item.fileKind} size={13} />
                  <span>{item.title}</span>
                </div>
              </button>
            ))}
          </div>
        </aside>

        {/* Right Document Viewer / Editor */}
        {activeDoc ? (
          <section className="dev-card" style={{ padding: "1.1rem", display: "grid", gap: "0.85rem" }}>
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "0.6rem", alignItems: "center", borderBottom: "1px solid rgba(255,255,255,0.08)", paddingBottom: "0.75rem" }}>
              <div style={{ flex: 1, minWidth: 220 }}>
                {mode === "edit" ? (
                  <input
                    value={activeDoc.title}
                    onChange={(e) => void persistDoc({ ...activeDoc, title: e.target.value, updatedAt: new Date().toISOString().slice(0, 10) })}
                    style={{ width: "100%", fontSize: "1.1rem", fontWeight: 700 }}
                  />
                ) : (
                  <h2 style={{ margin: 0, fontSize: "1.2rem" }}><FileText size={16} style={{ verticalAlign: "-2px", marginRight: 6 }} />{activeDoc.title}</h2>
                )}
                <div style={{ fontSize: "0.75rem", opacity: 0.72, marginTop: 4 }}>
                  {activeDoc.category} · Updated {activeDoc.updatedAt} · {activeDoc.authorEmail}
                </div>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
                <button type="button" className="dev-btn dev-btn-ghost dev-btn-sm" onClick={() => setMode(mode === "edit" ? "preview" : "edit")}>
                  {mode === "edit" ? <><Eye size={14} /> Preview</> : <><Edit3 size={14} /> Edit</>}
                </button>
                <button type="button" className="dev-btn dev-btn-ghost dev-btn-sm" onClick={() => void persistDoc({ ...activeDoc, pinned: !activeDoc.pinned })}>
                  <Pin size={14} /> {activeDoc.pinned ? "Unpin" : "Pin"}
                </button>
                <button type="button" className="dev-btn dev-btn-ghost dev-btn-sm" onClick={() => downloadMarkdown(activeDoc)}>
                  <Download size={14} /> .md
                </button>
                <button type="button" className="dev-btn dev-btn-ghost dev-btn-sm" onClick={() => window.print()}>
                  <Printer size={14} /> Print
                </button>
                <button type="button" className="dev-btn dev-btn-ghost dev-btn-sm" onClick={() => void removeDoc(activeDoc.id)} aria-label="Delete document">
                  <Trash2 size={14} />
                </button>
              </div>
            </div>

            {mode === "edit" ? (
              <div style={{ display: "grid", gap: "0.75rem" }}>
                <div className="lpk-docs-meta-grid">
                  <label style={{ display: "grid", gap: 4, fontSize: "0.8rem" }}>
                    Category
                    <select
                      value={activeDoc.category}
                      onChange={(e) => void persistDoc({ ...activeDoc, category: e.target.value as DocCategory, updatedAt: new Date().toISOString().slice(0, 10) })}
                    >
                      {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </label>
                  <label style={{ display: "grid", gap: 4, fontSize: "0.8rem" }}>
                    Tags (comma separated)
                    <input
                      value={activeDoc.tags.join(", ")}
                      onChange={(e) => void persistDoc({ ...activeDoc, tags: e.target.value.split(",").map((t) => t.trim()).filter(Boolean) })}
                    />
                  </label>
                </div>
                <textarea
                  rows={18}
                  value={activeDoc.content}
                  onChange={(e) => void persistDoc({ ...activeDoc, content: e.target.value, updatedAt: new Date().toISOString().slice(0, 10) })}
                  style={{ width: "100%", fontFamily: "monospace", fontSize: "0.86rem", lineHeight: 1.55 }}
                />
              </div>
            ) : (
              <UniversalFileViewer item={activeDoc} />
            )}
          </section>
        ) : (
          <section className="dev-card" style={{ padding: "2rem", textAlign: "center" }}>
            <p>Select a document or create a new Office document.</p>
          </section>
        )}
      </div>
    </div>
  );
}
