import { NextResponse } from "next/server";
import { hasBeatApiKey } from "@/lib/beatapi-client";

export const dynamic = "force-dynamic";

export async function GET() {
  const mode = hasBeatApiKey() ? "live" : "demo";
  return NextResponse.json({
    ok: true,
    mode,
    service: "open-video-ads",
    timestamp: new Date().toISOString(),
  });
}
