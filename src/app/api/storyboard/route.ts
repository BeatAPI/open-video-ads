import { NextRequest, NextResponse } from "next/server";
import {
  guardLiveRequest,
  toSanitizedErrorResponse,
} from "@/lib/api-route-helpers";
import {
  createStoryboardAndEstimate,
  getServerBeatApiConfig,
} from "@/lib/beatapi-client";
import type {
  AdStyleId,
  AspectRatio,
  ProductBrief,
  VideoModelId,
  VideoResolution,
} from "@/lib/types";

export const dynamic = "force-dynamic";

const ALLOWED_STYLES = new Set<AdStyleId>(["ugc", "studio", "contrast"]);
const ALLOWED_ASPECTS = new Set<AspectRatio>(["9:16", "16:9"]);
const ALLOWED_MODELS = new Set<VideoModelId>([
  "muse-video-2",
  "seedance-2.6-flash",
  "seedance-2.6",
]);

export async function POST(request: NextRequest) {
  let body: {
    product?: ProductBrief;
    style?: string;
    aspectRatio?: string;
    model?: string;
    resolution?: string;
    durationSec?: number;
  };

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  if (!body.product || typeof body.product.title !== "string" || !body.product.title.trim()) {
    return NextResponse.json({ error: "Missing valid product brief." }, { status: 400 });
  }

  const config = getServerBeatApiConfig();
  if (config) {
    const blocked = guardLiveRequest(request, "storyboard");
    if (blocked) return blocked;
  }

  const style: AdStyleId = ALLOWED_STYLES.has(body.style as AdStyleId)
    ? (body.style as AdStyleId)
    : "ugc";
  const aspectRatio: AspectRatio = ALLOWED_ASPECTS.has(body.aspectRatio as AspectRatio)
    ? (body.aspectRatio as AspectRatio)
    : "9:16";
  const model: VideoModelId = ALLOWED_MODELS.has(body.model as VideoModelId)
    ? (body.model as VideoModelId)
    : "muse-video-2";
  const resolution: VideoResolution | undefined =
    body.resolution === "720p" || body.resolution === "1080p"
      ? body.resolution
      : undefined;
  const durationSec =
    typeof body.durationSec === "number" && Number.isFinite(body.durationSec)
      ? Math.max(6, Math.min(15, Math.round(body.durationSec)))
      : 9;

  try {
    const { storyboard, estimate } = await createStoryboardAndEstimate({
      config,
      product: body.product,
      style,
      aspectRatio,
      model,
      resolution,
      durationSec,
    });
    return NextResponse.json({ storyboard, estimate, mode: config ? "live" : "demo" });
  } catch (err) {
    return toSanitizedErrorResponse(err, {
      apiKey: config?.apiKey,
      fallbackMessage: "Failed to generate storyboard.",
    });
  }
}
