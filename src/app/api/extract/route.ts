import { NextRequest, NextResponse } from "next/server";
import {
  BeatApiClient,
  BeatApiError,
  getServerBeatApiConfig,
} from "@/lib/beatapi-client";
import { findSampleByUrl } from "@/lib/catalog";
import { extractDemoProduct } from "@/lib/demo-engine";
import { validatePublicHttpUrl } from "@/lib/security";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  let body: { url?: unknown };
  try {
    body = (await request.json()) as { url?: unknown };
  } catch {
    return NextResponse.json(
      { error: "Request body must be valid JSON." },
      { status: 400 },
    );
  }

  if (typeof body.url !== "string") {
    return NextResponse.json(
      { error: "Missing required string field: url." },
      { status: 400 },
    );
  }

  const validation = validatePublicHttpUrl(body.url);
  if (!validation.valid || !validation.normalizedUrl) {
    return NextResponse.json(
      { error: validation.error ?? "Invalid public URL." },
      { status: 400 },
    );
  }

  const normalizedUrl = validation.normalizedUrl;

  // Built-in example products resolve instantly so visitors can test the studio in 1 click
  const sample = findSampleByUrl(normalizedUrl);
  if (sample) {
    return NextResponse.json({
      product: {
        ...sample,
        fetchedAt: new Date().toISOString(),
      },
      mode: getServerBeatApiConfig() ? "live" : "demo",
      usedSample: true,
    });
  }

  const config = getServerBeatApiConfig();
  if (!config) {
    const product = extractDemoProduct(normalizedUrl);
    return NextResponse.json({
      product,
      mode: "demo",
      usedSample: false,
    });
  }

  try {
    const client = new BeatApiClient(config);
    const product = await client.extractProduct(normalizedUrl);
    return NextResponse.json({
      product,
      mode: "live",
      usedSample: false,
    });
  } catch (err) {
    if (err instanceof BeatApiError) {
      return NextResponse.json(
        { error: err.message, code: err.code, retryable: err.retryable },
        { status: err.status >= 400 && err.status < 600 ? err.status : 502 },
      );
    }
    return NextResponse.json(
      { error: "Failed to extract product page." },
      { status: 500 },
    );
  }
}
