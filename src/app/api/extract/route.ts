import { NextRequest, NextResponse } from "next/server";
import {
  guardLiveRequest,
  toSanitizedErrorResponse,
} from "@/lib/api-route-helpers";
import { BeatApiClient, getServerBeatApiConfig } from "@/lib/beatapi-client";
import { findSampleByUrl } from "@/lib/catalog";
import { extractDemoProduct } from "@/lib/demo-engine";
import { validatePublicHttpUrl } from "@/lib/security";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  let body: { url?: unknown };
  try {
    body = (await request.json()) as { url?: unknown };
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  if (typeof body.url !== "string") {
    return NextResponse.json({ error: "Missing required string field: url." }, { status: 400 });
  }

  const validation = validatePublicHttpUrl(body.url);
  if (!validation.valid || !validation.normalizedUrl) {
    return NextResponse.json(
      { error: validation.error ?? "Invalid public URL." },
      { status: 400 },
    );
  }

  const normalizedUrl = validation.normalizedUrl;
  const config = getServerBeatApiConfig();

  const sample = findSampleByUrl(normalizedUrl);
  if (sample) {
    return NextResponse.json({
      product: { ...sample, fetchedAt: new Date().toISOString() },
      mode: config ? "live" : "demo",
      usedSample: true,
    });
  }

  if (!config) {
    return NextResponse.json({
      product: extractDemoProduct(normalizedUrl),
      mode: "demo",
      usedSample: false,
    });
  }

  const blocked = guardLiveRequest(request, "extract");
  if (blocked) return blocked;

  try {
    const product = await new BeatApiClient(config).extractProduct(normalizedUrl);
    return NextResponse.json({ product, mode: "live", usedSample: false });
  } catch (err) {
    return toSanitizedErrorResponse(err, {
      apiKey: config.apiKey,
      fallbackMessage: "Failed to extract product page.",
      classifySsrfAs400: true,
    });
  }
}
