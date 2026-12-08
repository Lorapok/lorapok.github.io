import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Download, ExternalLink, FileCode2, FileImage, FileText, Film,
  Maximize2, Minimize2, Music, RotateCw, X, ZoomIn, ZoomOut,
} from "lucide-react";

export type UniversalFileKind = "markdown" | "image" | "pdf" | "video" | "audio" | "code" | "other";

export interface UniversalFileItem {
  id: string;
  title: string;
  fileKind?: UniversalFileKind;
  fileUrl?: string;
  mimeType?: string;
  fileSize?: number;
  content?: string;
}

export function detectFileKind(mimeType = "", name = ""): UniversalFileKind {
  const m = mimeType.toLowerCase();
  const ext = name.toLowerCase().split(".").pop() || "";
  if (m.startsWith("image/") || ["png", "jpg", "jpeg", "webp", "gif", "svg", "avif"].includes(ext)) return "image";
  if (m === "application/pdf" || ext === "pdf") return "pdf";
  if (m.startsWith("video/") || ["mp4", "webm", "mov", "mkv", "m4v"].includes(ext)) return "video";
  if (m.startsWith("audio/") || ["mp3", "wav", "ogg", "m4a", "flac"].includes(ext)) return "audio";
  if (["md", "markdown"].includes(ext)) return "markdown";
  if (["json", "csv", "txt", "ts", "tsx", "js", "jsx", "py", "sql", "yml", "yaml", "css", "html"].includes(ext) || m.startsWith("text/")) return "code";
  return "other";
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function FileKindIcon({ kind, size = 15 }: { kind?: UniversalFileKind; size?: number }) {
  switch (kind) {
    case "image": return <FileImage size={size} />;
    case "video": return <Film size={size} />;
    case "audio": return <Music size={size} />;
    case "code": return <FileCode2 size={size} />;
    default: return <FileText size={size} />;
  }
}

export function UniversalFileViewer({ item }: { item: UniversalFileItem }) {
  const kind: UniversalFileKind = item.fileKind || (item.fileUrl ? detectFileKind(item.mimeType, item.title) : "markdown");
  const [zoom, setZoom] = useState(1);
  const [rotate, setRotate] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [lightbox, setLightbox] = useState(false);

  const renderViewerBody = (isFull = false) => {
    if (kind === "image" && item.fileUrl) {
      return (
        <div
          style={{
            position: "relative",
            display: "grid",
            placeItems: "center",
            minHeight: isFull ? "78vh" : 340,
            maxHeight: isFull ? "82vh" : 540,
            overflow: "auto",
            borderRadius: 14,
            background: "radial-gradient(circle at 50% 30%, rgba(103,245,187,0.08), rgba(4,12,10,0.92))",
            border: "1px solid rgba(255,255,255,0.08)",
            padding: "1rem",
          }}
        >
          <motion.img
            key={`${item.id}-${zoom}-${rotate}`}
            src={item.fileUrl}
            alt={item.title}
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: zoom, rotate }}
            transition={{ type: "spring", stiffness: 240, damping: 24 }}
            style={{
              maxWidth: "100%",
              maxHeight: isFull ? "74vh" : "480px",
              objectFit: "contain",
              borderRadius: 10,
              boxShadow: "0 20px 50px rgba(0,0,0,0.45)",
            }}
          />
        </div>
      );
    }

    if (kind === "pdf" && item.fileUrl) {
      return (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          style={{
            borderRadius: 14,
            overflow: "hidden",
            border: "1px solid rgba(255,255,255,0.1)",
            background: "#0b1116",
            height: isFull ? "80vh" : "min(68vh, 620px)",
          }}
        >
          <iframe
            src={`${item.fileUrl}#toolbar=1&navpanes=0`}
            title={item.title}
            style={{ width: "100%", height: "100%", border: 0 }}
          />
        </motion.div>
      );
    }

    if (kind === "video" && item.fileUrl) {
      return (
        <motion.div
          initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.25 }}
          style={{
            borderRadius: 14,
            overflow: "hidden",
            border: "1px solid rgba(103,245,187,0.18)",
            background: "#04080a",
          }}
        >
          <video
            src={item.fileUrl}
            controls
            playsInline
            ref={(el) => {
              if (el) el.playbackRate = speed;
            }}
            style={{ width: "100%", maxHeight: isFull ? "78vh" : 520, display: "block", background: "#000" }}
          />
        </motion.div>
      );
    }

    if (kind === "audio" && item.fileUrl) {
      return (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          style={{
            padding: "2rem 1.25rem",
            borderRadius: 14,
            border: "1px solid rgba(103,245,187,0.2)",
            background: "linear-gradient(135deg, rgba(10,36,28,0.85), rgba(14,18,34,0.9))",
            display: "grid",
            gap: "1rem",
            placeItems: "center",
          }}
        >
          <div className="dev-pill"><Music size={14} /> Audio Stream · {item.mimeType || "audio"}</div>
          <audio src={item.fileUrl} controls style={{ width: "100%", maxWidth: 520 }} />
        </motion.div>
      );
    }

    if (kind === "code" && (item.content || item.fileUrl)) {
      return (
        <motion.pre
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          style={{
            margin: 0,
            padding: "1rem",
            borderRadius: 12,
            background: "rgba(0,0,0,0.38)",
            border: "1px solid var(--dev-border)",
            color: "#d9f9ec",
            fontFamily: "var(--dev-font-mono)",
            fontSize: "0.82rem",
            lineHeight: 1.6,
            overflowX: "auto",
            maxHeight: isFull ? "78vh" : 520,
          }}
        >
          {item.content || `Preview available via download (${item.mimeType || "file"}).`}
        </motion.pre>
      );
    }

    if (kind === "markdown") {
      return (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22 }}
          className="markdown-body"
          style={{ lineHeight: 1.68 }}
        >
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{item.content || "_Empty document_"}</ReactMarkdown>
        </motion.div>
      );
    }

    return (
      <div className="dev-card" style={{ padding: "2rem", textAlign: "center", display: "grid", gap: "0.75rem", placeItems: "center" }}>
        <FileKindIcon kind={kind} size={32} />
        <strong>{item.title}</strong>
        <div style={{ fontSize: "0.8rem", opacity: 0.75 }}>
          {item.mimeType || "Binary file"} {formatBytes(item.fileSize) ? `· ${formatBytes(item.fileSize)}` : ""}
        </div>
        {item.fileUrl && (
          <a className="dev-btn dev-btn-primary dev-btn-sm" href={item.fileUrl} download={item.title} target="_blank" rel="noreferrer">
            <Download size={14} /> Download / Open File
          </a>
        )}
      </div>
    );
  };

  return (
    <div style={{ display: "grid", gap: "0.65rem" }}>
      {/* Motion Control Bar */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.4rem" }}>
        <span className="dev-pill">
          <FileKindIcon kind={kind} size={12} /> {kind.toUpperCase()}
          {formatBytes(item.fileSize) ? ` · ${formatBytes(item.fileSize)}` : ""}
        </span>

        {kind === "image" && item.fileUrl && (
          <>
            <button type="button" className="dev-btn dev-btn-ghost dev-btn-sm" onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}>
              <ZoomOut size={13} />
            </button>
            <span className="dev-pill">{Math.round(zoom * 100)}%</span>
            <button type="button" className="dev-btn dev-btn-ghost dev-btn-sm" onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}>
              <ZoomIn size={13} />
            </button>
            <button type="button" className="dev-btn dev-btn-ghost dev-btn-sm" onClick={() => setRotate((r) => (r + 90) % 360)}>
              <RotateCw size={13} />
            </button>
          </>
        )}

        {kind === "video" && item.fileUrl && (
          <div style={{ display: "inline-flex", gap: 4 }}>
            {[0.5, 1, 1.25, 1.5, 2].map((r) => (
              <button
                key={r}
                type="button"
                className={`dev-btn dev-btn-sm ${speed === r ? "dev-btn-primary" : "dev-btn-ghost"}`}
                onClick={() => setSpeed(r)}
              >
                {r}x
              </button>
            ))}
          </div>
        )}

        {item.fileUrl && (
          <div style={{ display: "inline-flex", gap: 4, marginLeft: "auto" }}>
            <a className="dev-btn dev-btn-ghost dev-btn-sm" href={item.fileUrl} target="_blank" rel="noreferrer">
              <ExternalLink size={13} /> Open
            </a>
            <a className="dev-btn dev-btn-ghost dev-btn-sm" href={item.fileUrl} download={item.title}>
              <Download size={13} /> Save
            </a>
            <button type="button" className="dev-btn dev-btn-ghost dev-btn-sm" onClick={() => setLightbox(true)} title="Fullscreen Motion Viewer">
              <Maximize2 size={13} />
            </button>
          </div>
        )}
      </div>

      {renderViewerBody(false)}

      {/* Animated Fullscreen Lightbox */}
      <AnimatePresence>
        {lightbox && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setLightbox(false)}
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 2000,
              background: "rgba(3, 10, 8, 0.92)",
              backdropFilter: "blur(18px)",
              padding: "1.25rem",
              display: "grid",
              gridTemplateRows: "auto 1fr",
              gap: "0.75rem",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem" }} onClick={(e) => e.stopPropagation()}>
              <strong style={{ color: "#effff8", fontSize: "0.95rem" }}>{item.title}</strong>
              <button type="button" className="dev-btn dev-btn-ghost dev-btn-sm" onClick={() => setLightbox(false)}>
                <Minimize2 size={14} /> <X size={14} /> Close
              </button>
            </div>
            <div onClick={(e) => e.stopPropagation()}>
              {renderViewerBody(true)}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
