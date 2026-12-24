import { NextRequest, NextResponse } from "next/server";
import { enforceLiveApiGuard } from "@/lib/access-guard";
import {
  BeatApiClient,
  BeatApiError,
  getServerBeatApiConfig,
  sanitizeErrorCode,
  sanitizeSensitiveText,
} from "@/lib/beatapi-client";
import { generateDemoStoryboard } from "@/lib/demo-engine";
import { estimatePipelineCost, fetchBeatApiPricing } from "@/lib/pricing";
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
    return NextResponse.json(
      { error: "Request body must be valid JSON." },
      { status: 400 },
    );
  }

  if (!body.product || typeof body.product.title !== "string" || !body.product.title.trim()) {
    return NextResponse.json(
      { error: "Missing valid product brief." },
      { status: 400 },
    );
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

  const config = getServerBeatApiConfig();
  if (config) {
    const guard = enforceLiveApiGuard({
      headers: request.headers,
      scope: "storyboard",
    });
    if (!guard.allowed) {
      return NextResponse.json(
        { error: guard.error, code: guard.code },
        {
          status: guard.status ?? 429,
          headers: guard.retryAfterSeconds
            ? { "Retry-After": String(guard.retryAfterSeconds) }
            : undefined,
        },
      );
    }
  }

  const pricingTable = await fetchBeatApiPricing();

  try {
    const storyboard = config
      ? await new BeatApiClient(config).generateStoryboard({
          product: body.product,
          style,
          aspectRatio,
          model,
          resolution,
          totalDurationSec: durationSec,
        })
      : generateDemoStoryboard({
          product: body.product,
          style,
          aspectRatio,
          model,
          resolution,
          totalDurationSec: durationSec,
        });

    const estimate = estimatePipelineCost({
      model: storyboard.model,
      resolution: storyboard.resolution,
      durationSec: storyboard.totalDurationSec,
      scriptModel: storyboard.scriptModel,
      pricingTable,
      includeWebRead: !body.product.sampleId,
    });

    return NextResponse.json({
      storyboard,
      estimate,
      mode: config ? "live" : "demo",
    });
  } catch (err) {
    if (err instanceof BeatApiError) {
      return NextResponse.json(
        {
          error: sanitizeSensitiveText(err.message, config?.apiKey),
          code: sanitizeErrorCode(err.code, config?.apiKey),
          retryable: err.retryable,
        },
        { status: err.status >= 400 && err.status < 600 ? err.status : 502 },
      );
    }
    return NextResponse.json(
      { error: "Failed to generate storyboard." },
      { status: 500 },
    );
  }
}
