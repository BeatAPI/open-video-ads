import { NextRequest, NextResponse } from "next/server";
import { enforceLiveApiGuard } from "@/lib/access-guard";
import {
  BeatApiClient,
  BeatApiError,
  getServerBeatApiConfig,
  sanitizeErrorCode,
  sanitizeSensitiveText,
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

  // Protect live BeatAPI spending with optional access token + per-IP rate limit
  const guard = enforceLiveApiGuard({
    headers: request.headers,
    scope: "extract",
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
        {
          error: sanitizeSensitiveText(err.message, config.apiKey),
          code: sanitizeErrorCode(err.code, config.apiKey),
          retryable: err.retryable,
        },
        { status: err.status >= 400 && err.status < 600 ? err.status : 502 },
      );
    }
    const safeMsg = sanitizeSensitiveText(
      err instanceof Error ? err.message : "Failed to extract product page.",
      config.apiKey,
    );
    const isSsrfOrDns = /Blocked SSRF|DNS resolution|Invalid|blocked/i.test(safeMsg);
    return NextResponse.json(
      { error: safeMsg },
      { status: isSsrfOrDns ? 400 : 500 },
    );
  }
}
