import { NextRequest, NextResponse } from "next/server";
import { estimatePipelineCost, fetchBeatApiPricing } from "@/lib/pricing";
import type { VideoModelId, VideoResolution } from "@/lib/types";

export const dynamic = "force-dynamic";

const ALLOWED_MODELS = new Set<VideoModelId>([
  "muse-video-2",
  "seedance-2.6-flash",
  "seedance-2.6",
]);

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const rawModel = searchParams.get("model") ?? "muse-video-2";
  const model: VideoModelId = ALLOWED_MODELS.has(rawModel as VideoModelId)
    ? (rawModel as VideoModelId)
    : "muse-video-2";

  const rawResolution = searchParams.get("resolution");
  const resolution: VideoResolution | undefined =
    rawResolution === "720p" || rawResolution === "1080p" ? rawResolution : undefined;

  const rawDuration = Number(searchParams.get("duration") ?? "9");
  const durationSec = Number.isFinite(rawDuration) ? rawDuration : 9;
  const includeWebRead = searchParams.get("sample") !== "true";

  const pricingTable = await fetchBeatApiPricing();
  const scriptModel = process.env.BEATAPI_SCRIPT_MODEL?.trim() || "deepseek-v4.1-flash";

  const estimate = estimatePipelineCost({
    model,
    resolution,
    durationSec,
    scriptModel,
    pricingTable,
    includeWebRead,
  });

  return NextResponse.json({
    estimate,
    pricingSource: pricingTable.source,
    checkedAt: pricingTable.checkedAt,
  });
}
