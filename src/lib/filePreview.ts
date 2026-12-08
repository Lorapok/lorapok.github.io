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

export function verifiedPdfBlob(buffer: ArrayBuffer): Blob {
  const header = new TextDecoder().decode(buffer.slice(0, 5));
  if (header !== '%PDF-') throw new Error('This file does not contain a PDF document.');
  return new Blob([buffer], { type: 'application/pdf' });
}
