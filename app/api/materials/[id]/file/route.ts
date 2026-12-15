import { NextRequest, NextResponse } from "next/server";
import {
  ensureFileExtension,
  resolveMimeType,
} from "@/lib/file-utils";
import { INITIAL_MATERIALS } from "@/lib/mock-data";
import { generateFallbackPdfBuffer } from "@/lib/pdf-fallback";
import {
  getObjectFromR2,
  isR2Configured,
  isSafeObjectKey,
  readFromLocalFallback,
} from "@/lib/r2";
import { createServerSupabaseClient } from "@/lib/supabase";
import { Material, MaterialKind } from "@/lib/types";

interface ModuleDbRow {
  allow_download?: boolean;
  file_path?: string | null;
  kind?: string | null;
  title?: string | null;
  file_name?: string | null;
  mime_type?: string | null;
  storage_provider?: string | null;
  subject?: string | null;
  grade?: number | null;
  owner_name?: string | null;
  description?: string | null;
  preview_content?: Material["previewContent"] | null;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const { searchParams } = new URL(request.url);
    const isPreview = searchParams.get("mode") === "preview";

    const serverSupabase = createServerSupabaseClient();
    let dbRow: ModuleDbRow | null = null;

    if (serverSupabase) {
      const { data, error } = await serverSupabase
        .from("modules")
        .select("*")
        .eq("id", id)
        .maybeSingle();

      if (!error && data) {
        dbRow = data as ModuleDbRow;
      }
    }

    const seedItem = !dbRow
      ? INITIAL_MATERIALS.find((item) => item.id === id) || null
      : null;

    const allowDownload = dbRow
      ? Boolean(dbRow.allow_download)
      : seedItem
        ? seedItem.allowDownload
        : searchParams.get("allowDownload") !== "0";

    if (!isPreview && !allowDownload) {
      return NextResponse.json(
        { error: "Unduhan dinonaktifkan oleh guru untuk materi ini." },
        { status: 403 },
      );
    }

    const queryFilePath = searchParams.get("filePath") || undefined;
    const resolvedFilePath =
      dbRow?.file_path ||
      seedItem?.filePath ||
      (queryFilePath && isSafeObjectKey(queryFilePath) ? queryFilePath : undefined);

    const resolvedKind: MaterialKind = (dbRow?.kind ||
      seedItem?.kind ||
      searchParams.get("kind") ||
      "pdf") as MaterialKind;

    if (resolvedKind === "canvas") {
      return NextResponse.json(
        { error: "Materi Canvas diakses melalui tautan eksternal." },
        { status: 400 },
      );
    }

    const resolvedTitle =
      dbRow?.title ||
      seedItem?.title ||
      searchParams.get("title") ||
      "materi";

    const resolvedFileName =
      dbRow?.file_name ||
      seedItem?.fileName ||
      searchParams.get("fileName") ||
      resolvedTitle;

    const resolvedMime = resolveMimeType(
      resolvedKind,
      dbRow?.mime_type ||
        seedItem?.mimeType ||
        searchParams.get("mimeType") ||
        undefined,
      resolvedFileName,
    );

    const resolvedStorageProvider =
      dbRow?.storage_provider ||
      seedItem?.storageProvider ||
      searchParams.get("storageProvider") ||
      undefined;

    let fileBytes: Uint8Array | null = null;
    let storedMime: string | undefined;

    if (resolvedFilePath && isSafeObjectKey(resolvedFilePath)) {
      if (
        (resolvedStorageProvider === "r2" || !resolvedStorageProvider) &&
        isR2Configured()
      ) {
        try {
          const r2Obj = await getObjectFromR2(resolvedFilePath);
          fileBytes = r2Obj.bytes;
          storedMime = r2Obj.contentType;
        } catch (err) {
          console.warn("R2 fetch fallback:", err);
        }
      }

      if (
        !fileBytes &&
        serverSupabase &&
        (resolvedStorageProvider === "supabase" ||
          !resolvedStorageProvider ||
          !isR2Configured())
      ) {
        const { data: sbBlob, error: sbError } = await serverSupabase.storage
          .from("materials")
          .download(resolvedFilePath);

        if (!sbError && sbBlob) {
          fileBytes = new Uint8Array(await sbBlob.arrayBuffer());
          storedMime = sbBlob.type || undefined;
        }
      }

      if (!fileBytes) {
        fileBytes = await readFromLocalFallback(resolvedFilePath);
      }
    }

    if (!fileBytes && resolvedKind === "pdf") {
      // Ensure demo/seed PDF items without a stored binary still download as valid PDF
      fileBytes = await generateFallbackPdfBuffer({
        title: resolvedTitle,
        subject: dbRow?.subject || seedItem?.subject || "Materi Tambahan",
        grade: dbRow?.grade || seedItem?.grade || 4,
        ownerName:
          dbRow?.owner_name || seedItem?.ownerName || "Guru SDN 5 Way Galih",
        description: dbRow?.description || seedItem?.description || "",
        previewContent: dbRow?.preview_content || seedItem?.previewContent,
      });
      storedMime = "application/pdf";
    }

    if (!fileBytes) {
      return NextResponse.json(
        {
          error:
            "Berkas asli untuk materi ini belum tersedia di penyimpanan Cloudflare R2.",
        },
        { status: 404 },
      );
    }

    const finalMime = resolveMimeType(
      resolvedKind,
      storedMime || resolvedMime,
      resolvedFileName,
    );
    const finalFileName = ensureFileExtension(
      resolvedFileName,
      resolvedKind,
      finalMime,
    );
    const asciiSafeName = finalFileName.replace(/[^\x20-\x7E]/g, "_").replace(/"/g, "");
    const encodedName = encodeURIComponent(finalFileName);

    return new NextResponse(Buffer.from(fileBytes), {
      status: 200,
      headers: {
        "Content-Type": finalMime,
        "Content-Disposition": `${isPreview ? "inline" : "attachment"}; filename="${asciiSafeName}"; filename*=UTF-8''${encodedName}`,
        "Content-Length": String(fileBytes.byteLength),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("File serve error:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat mengambil berkas." },
      { status: 500 },
    );
  }
}
