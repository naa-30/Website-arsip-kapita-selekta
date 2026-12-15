import { NextRequest, NextResponse } from "next/server";
import {
  deleteFromLocalFallback,
  deleteObjectFromR2,
  isR2Configured,
  isSafeObjectKey,
} from "@/lib/r2";
import { createServerSupabaseClient } from "@/lib/supabase";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      filePath?: string;
      storageProvider?: string;
    };

    const filePath = body?.filePath?.trim();
    if (!filePath || !isSafeObjectKey(filePath)) {
      return NextResponse.json({ ok: true });
    }

    if (body.storageProvider === "r2" || (!body.storageProvider && isR2Configured())) {
      await deleteObjectFromR2(filePath);
    }

    if (body.storageProvider === "supabase") {
      const serverSupabase = createServerSupabaseClient();
      if (serverSupabase) {
        await serverSupabase.storage.from("materials").remove([filePath]);
      }
    }

    await deleteFromLocalFallback(filePath);

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Delete file error:", error);
    return NextResponse.json(
      { error: "Gagal menghapus berkas dari penyimpanan." },
      { status: 500 },
    );
  }
}
