import { NextRequest, NextResponse } from "next/server";
import { enforceLiveApiGuard } from "@/lib/access-guard";
import {
  BeatApiClient,
  BeatApiError,
  getServerBeatApiConfig,
  sanitizeErrorCode,
  sanitizeSensitiveText,
} from "@/lib/beatapi-client";
import {
  createDemoRenderTask,
  DemoIdempotencyConflictError,
} from "@/lib/demo-engine";
import { validateThreeActStoryboard } from "@/lib/storyboard";
import type { ProductBrief, Storyboard } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  let body: {
    storyboard?: Storyboard;
    product?: ProductBrief;
    referenceImageUrl?: string | null;
    idempotencyKey?: string;
  };

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { error: "Request body must be valid JSON." },
      { status: 400 },
    );
  }

  const storyboardCheck = validateThreeActStoryboard(body.storyboard);
  if (!storyboardCheck.valid || !body.storyboard) {
    return NextResponse.json(
      {
        error: storyboardCheck.error ?? "Storyboard must contain exactly 3 acts.",
        code: "invalid_storyboard_acts",
      },
      { status: 400 },
    );
  }

  const headerKey = request.headers.get("Idempotency-Key")?.trim();
  const idempotencyKey = (headerKey || body.idempotencyKey?.trim() || undefined)?.slice(
    0,
    255,
  );

  const config = getServerBeatApiConfig();
  if (!config) {
    try {
      const task = createDemoRenderTask({
        storyboard: body.storyboard,
        product: body.product,
        referenceImageUrl: body.referenceImageUrl ?? body.product?.selectedImage ?? null,
        idempotencyKey,
      });
      return NextResponse.json({ task, mode: "demo" }, { status: 201 });
    } catch (err) {
      if (err instanceof DemoIdempotencyConflictError) {
        return NextResponse.json(
          { error: err.message, code: err.code },
          { status: 409 },
        );
      }
      return NextResponse.json(
        { error: "Failed to create demo render task." },
        { status: 500 },
      );
    }
  }

  const guard = enforceLiveApiGuard({
    headers: request.headers,
    scope: "render",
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
    const task = await client.createVideoTask({
      storyboard: body.storyboard,
      referenceImageUrl: body.referenceImageUrl ?? body.product?.selectedImage ?? null,
      idempotencyKey,
    });
    return NextResponse.json({ task, mode: "live" }, { status: 201 });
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
    return NextResponse.json(
      { error: "Failed to submit video render task." },
      { status: 500 },
    );
  }
}
