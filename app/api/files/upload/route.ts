import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import {
  MAX_UPLOAD_SIZE_BYTES,
  detectUploadFileMeta,
  formatFileSize,
  sanitizeFileName,
} from "@/lib/file-utils";
import { countPdfPages, isValidPdfBuffer } from "@/lib/pdf-fallback";
import {
  isR2Configured,
  saveToLocalFallback,
  uploadBufferToR2,
} from "@/lib/r2";
import { createServerSupabaseClient } from "@/lib/supabase";

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Berkas tidak ditemukan pada permintaan unggah." },
        { status: 400 },
      );
    }

    if (file.size <= 0) {
      return NextResponse.json(
        { error: "Berkas kosong dan tidak dapat diunggah." },
        { status: 400 },
      );
    }

    if (file.size > MAX_UPLOAD_SIZE_BYTES) {
      return NextResponse.json(
        { error: "Ukuran berkas melebihi batas maksimal 50 MB." },
        { status: 413 },
      );
    }

    const meta = detectUploadFileMeta(file.name, file.type);
    if (!meta) {
      return NextResponse.json(
        {
          error:
            "Format berkas tidak didukung. Hanya file PDF, PPT, atau PPTX yang diterima.",
        },
        { status: 400 },
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());

    let pageCount = 10;
    if (meta.kind === "pdf") {
      if (!isValidPdfBuffer(bytes)) {
        return NextResponse.json(
          {
            error:
              "Berkas bukan PDF yang valid (header %PDF- tidak ditemukan).",
          },
          { status: 400 },
        );
      }

      try {
        pageCount = await countPdfPages(bytes);
      } catch {
        pageCount = 1;
      }
    }

    const safeName = sanitizeFileName(file.name);
    const objectKey = `modules/${Date.now()}-${randomUUID().slice(0, 8)}-${safeName}`;

    let storageProvider: "r2" | "supabase" | "local" = "local";
    const serverSupabase = createServerSupabaseClient();

    if (isR2Configured()) {
      await uploadBufferToR2({
        key: objectKey,
        body: bytes,
        contentType: meta.mimeType,
      });
      storageProvider = "r2";
    } else if (serverSupabase) {
      const { error: sbError } = await serverSupabase.storage
        .from("materials")
        .upload(objectKey, Buffer.from(bytes), {
          upsert: true,
          contentType: meta.mimeType,
        });

      if (sbError) {
        throw new Error(
          sbError.message?.toLowerCase().includes("bucket")
            ? "Bucket Supabase 'materials' belum dibuat. Jalankan supabase/demo-migration.sql di Supabase SQL Editor."
            : sbError.message || "Gagal mengunggah berkas ke Supabase Storage.",
        );
      }
      storageProvider = "supabase";
    } else {
      await saveToLocalFallback(objectKey, bytes);
      storageProvider = "local";
    }

    return NextResponse.json({
      filePath: objectKey,
      fileName: file.name,
      fileSize: formatFileSize(file.size),
      mimeType: meta.mimeType,
      kind: meta.kind,
      pageCount,
      storageProvider,
    });
  } catch (error) {
    console.error("Upload error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Terjadi kesalahan saat mengunggah berkas.",
      },
      { status: 500 },
    );
  }
}
