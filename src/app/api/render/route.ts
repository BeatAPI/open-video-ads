import { NextRequest, NextResponse } from "next/server";
import {
  guardLiveRequest,
  toSanitizedErrorResponse,
} from "@/lib/api-route-helpers";
import { BeatApiClient, getServerBeatApiConfig } from "@/lib/beatapi-client";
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
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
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
  const referenceImageUrl = body.referenceImageUrl ?? body.product?.selectedImage ?? null;
  const config = getServerBeatApiConfig();

  if (!config) {
    try {
      const task = createDemoRenderTask({
        storyboard: body.storyboard,
        product: body.product,
        referenceImageUrl,
        idempotencyKey,
      });
      return NextResponse.json({ task, mode: "demo" }, { status: 201 });
    } catch (err) {
      if (err instanceof DemoIdempotencyConflictError) {
        return NextResponse.json({ error: err.message, code: err.code }, { status: 409 });
      }
      return NextResponse.json(
        { error: "Failed to create demo render task." },
        { status: 500 },
      );
    }
  }

  const blocked = guardLiveRequest(request, "render");
  if (blocked) return blocked;

  try {
    const task = await new BeatApiClient(config).createVideoTask({
      storyboard: body.storyboard,
      referenceImageUrl,
      idempotencyKey,
    });
    return NextResponse.json({ task, mode: "live" }, { status: 201 });
  } catch (err) {
    return toSanitizedErrorResponse(err, {
      apiKey: config.apiKey,
      fallbackMessage: "Failed to submit video render task.",
    });
  }
}
