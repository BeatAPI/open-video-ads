import { NextRequest, NextResponse } from "next/server";
import {
  BeatApiClient,
  BeatApiError,
  getServerBeatApiConfig,
} from "@/lib/beatapi-client";
import { createDemoRenderTask } from "@/lib/demo-engine";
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

  if (
    !body.storyboard ||
    !Array.isArray(body.storyboard.acts) ||
    body.storyboard.acts.length === 0
  ) {
    return NextResponse.json(
      { error: "Missing valid storyboard with acts." },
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
    const task = createDemoRenderTask({
      storyboard: body.storyboard,
      product: body.product,
      idempotencyKey,
    });
    return NextResponse.json({ task, mode: "demo" }, { status: 201 });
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
        { error: err.message, code: err.code, retryable: err.retryable },
        { status: err.status >= 400 && err.status < 600 ? err.status : 502 },
      );
    }
    return NextResponse.json(
      { error: "Failed to submit video render task." },
      { status: 500 },
    );
  }
}
