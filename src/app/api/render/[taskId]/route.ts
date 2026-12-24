import { NextRequest, NextResponse } from "next/server";
import { enforceLiveApiGuard } from "@/lib/access-guard";
import {
  BeatApiClient,
  BeatApiError,
  getServerBeatApiConfig,
  sanitizeErrorCode,
  sanitizeSensitiveText,
} from "@/lib/beatapi-client";
import { getDemoRenderTask } from "@/lib/demo-engine";
import type { AspectRatio, VideoModelId, VideoResolution } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ taskId: string }> },
) {
  const { taskId } = await context.params;
  if (!taskId || !/^[a-zA-Z0-9_-]{3,128}$/.test(taskId)) {
    return NextResponse.json({ error: "Invalid task ID." }, { status: 400 });
  }

  if (taskId.startsWith("demo_task_")) {
    const task = getDemoRenderTask(taskId);
    if (!task) {
      return NextResponse.json(
        { error: "Demo task not found or expired." },
        { status: 404 },
      );
    }
    return NextResponse.json({ task, mode: "demo" });
  }

  const config = getServerBeatApiConfig();
  if (!config) {
    return NextResponse.json(
      {
        error:
          "BEATAPI_API_KEY is not configured on the server to poll live BeatAPI tasks.",
      },
      { status: 503 },
    );
  }

  const guard = enforceLiveApiGuard({
    headers: request.headers,
    scope: "poll",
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

  const sp = request.nextUrl.searchParams;
  try {
    const client = new BeatApiClient(config);
    const task = await client.getTaskStatus({
      taskId,
      model: (sp.get("model") as VideoModelId) || undefined,
      aspectRatio: (sp.get("aspect") as AspectRatio) || undefined,
      resolution: (sp.get("resolution") as VideoResolution) || undefined,
      durationSec: sp.get("duration") ? Number(sp.get("duration")) : undefined,
      idempotencyKey: sp.get("idempotencyKey") || undefined,
    });
    return NextResponse.json({ task, mode: "live" });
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
      { error: "Failed to poll BeatAPI render task." },
      { status: 500 },
    );
  }
}
