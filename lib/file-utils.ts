import { MaterialKind } from "./types";

export const MAX_UPLOAD_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB

export const EXTENSION_TO_META: Record<
  string,
  { kind: MaterialKind; mimeType: string }
> = {
  pdf: {
    kind: "pdf",
    mimeType: "application/pdf",
  },
  ppt: {
    kind: "ppt",
    mimeType: "application/vnd.ms-powerpoint",
  },
  pptx: {
    kind: "ppt",
    mimeType:
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  },
};

export const KIND_DEFAULT_MIME: Record<MaterialKind, string> = {
  pdf: "application/pdf",
  ppt: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  canvas: "text/html",
};

export function getFileExtension(fileName: string): string {
  const parts = fileName.trim().toLowerCase().split(".");
  return parts.length > 1 ? parts.pop() || "" : "";
}

export function detectUploadFileMeta(
  fileName: string,
  rawMimeType?: string,
): { kind: MaterialKind; mimeType: string; extension: string } | null {
  const ext = getFileExtension(fileName);
  if (ext && EXTENSION_TO_META[ext]) {
    return {
      ...EXTENSION_TO_META[ext],
      extension: ext,
    };
  }

  const normalizedMime = (rawMimeType || "").toLowerCase().split(";")[0].trim();
  if (normalizedMime === "application/pdf") {
    return { kind: "pdf", mimeType: "application/pdf", extension: "pdf" };
  }
  if (normalizedMime === "application/vnd.ms-powerpoint") {
    return { kind: "ppt", mimeType: normalizedMime, extension: "ppt" };
  }
  if (
    normalizedMime ===
    "application/vnd.openxmlformats-officedocument.presentationml.presentation"
  ) {
    return { kind: "ppt", mimeType: normalizedMime, extension: "pptx" };
  }

  return null;
}

export function sanitizeFileName(fileName: string): string {
  const base = fileName.trim().replace(/[^a-zA-Z0-9._-]/g, "_");
  return base || `materi-${Date.now()}.pdf`;
}

export function ensureFileExtension(
  fileName: string,
  kind: MaterialKind,
  mimeType?: string,
): string {
  const clean = fileName.trim() || "materi";
  const normalizedMime = (mimeType || "").toLowerCase();

  let expectedExt = "pdf";
  if (normalizedMime === "application/pdf" || kind === "pdf") {
    expectedExt = "pdf";
  } else if (normalizedMime === "application/vnd.ms-powerpoint") {
    expectedExt = "ppt";
  } else if (kind === "ppt") {
    expectedExt = clean.toLowerCase().endsWith(".ppt") ? "ppt" : "pptx";
  }

  const currentExt = getFileExtension(clean);
  if (currentExt === expectedExt) {
    return clean;
  }
  if (kind === "ppt" && (currentExt === "ppt" || currentExt === "pptx")) {
    return clean;
  }

  const withoutExt = currentExt ? clean.slice(0, -(currentExt.length + 1)) : clean;
  return `${withoutExt}.${expectedExt}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function resolveMimeType(
  kind: MaterialKind,
  mimeType?: string,
  fileName?: string,
): string {
  if (mimeType && mimeType.trim()) return mimeType.trim();
  if (fileName) {
    const detected = detectUploadFileMeta(fileName);
    if (detected) return detected.mimeType;
  }
  return KIND_DEFAULT_MIME[kind];
}

export function buildMaterialFileUrl(
  material: {
    id: string;
    title: string;
    kind: MaterialKind;
    filePath?: string;
    fileName?: string;
    mimeType?: string;
    storageProvider?: string;
    allowDownload: boolean;
  },
  mode: "download" | "preview",
): string {
  const params = new URLSearchParams();
  params.set("mode", mode);
  params.set("kind", material.kind);
  params.set("title", material.title);
  params.set("allowDownload", material.allowDownload ? "1" : "0");
  if (material.filePath) params.set("filePath", material.filePath);
  if (material.fileName) params.set("fileName", material.fileName);
  if (material.mimeType) params.set("mimeType", material.mimeType);
  if (material.storageProvider) {
    params.set("storageProvider", material.storageProvider);
  }
  return `/api/materials/${encodeURIComponent(material.id)}/file?${params.toString()}`;
}
