import crypto from "node:crypto";
import { hashCanonicalPayload } from "./beatapi-client";
import { findSampleByUrl, SAMPLE_PRODUCTS } from "./catalog";
import { deriveBrandFromUrl, deriveTitleFromUrl } from "./product-parser";
import { assertPublicHttpUrl } from "./security";
import {
  buildHeuristicStoryboard,
  normalizeActsToModelDuration,
} from "./storyboard";
import type {
  AdStyleId,
  AspectRatio,
  ProductBrief,
  RenderTaskState,
  Storyboard,
  VideoModelId,
  VideoResolution,
} from "./types";

interface StoredDemoTask {
  state: RenderTaskState;
  startedAtMs: number;
}

interface StoredDemoIdempotency {
  taskId: string;
  payloadHash: string;
}

export class DemoIdempotencyConflictError extends Error {
  readonly status = 409;
  readonly code = "idempotency_conflict";

  constructor(message: string) {
    super(message);
    this.name = "DemoIdempotencyConflictError";
  }
}

const demoTasksById = new Map<string, StoredDemoTask>();
const demoTasksByIdempotency = new Map<string, StoredDemoIdempotency>();

export function clearDemoTaskStore(): void {
  demoTasksById.clear();
  demoTasksByIdempotency.clear();
}

export function extractDemoProduct(rawUrl: string): ProductBrief {
  const normalizedUrl = assertPublicHttpUrl(rawUrl);
  const sample = findSampleByUrl(normalizedUrl);
  if (sample) {
    return {
      ...sample,
      sourceMode: "demo",
      fetchedAt: new Date().toISOString(),
    };
  }

  const brand = deriveBrandFromUrl(normalizedUrl);
  const title = deriveTitleFromUrl(normalizedUrl);
  const fallbackVisual = SAMPLE_PRODUCTS[0].images[0];

  return {
    url: normalizedUrl,
    title,
    brand,
    price: "$89",
    category: "Direct-to-Consumer Product",
    summary: `Demo Mode preview parsed from ${new URL(normalizedUrl).hostname}. Configure BEATAPI_API_KEY in .env.local to extract live copy, pricing, and real product photos via BeatAPI /v1/web/read.`,
    sellingPoints: [
      `Clear hero hook tailored for ${title} in the first 3 seconds`,
      `Built-in social proof pacing highlighting ${brand}'s standout finish`,
      `Native-audio script synced with on-screen callouts and conversion CTA`,
      `Zero-key sandbox preview — switch to Live Mode with 1 BEATAPI_API_KEY`,
    ],
    targetAudience: `High-intent social shoppers discovering ${brand} on Reels, TikTok, and Shorts`,
    images: [
      {
        url: fallbackVisual.url,
        alt: `${title} studio placeholder preview`,
        isLocalSample: true,
      },
    ],
    selectedImage: fallbackVisual.url,
    sourceMode: "demo",
    fetchedAt: new Date().toISOString(),
  };
}

export function generateDemoStoryboard(params: {
  product: ProductBrief;
  style: AdStyleId;
  aspectRatio: AspectRatio;
  model: VideoModelId;
  resolution?: VideoResolution;
  totalDurationSec: number;
}): Storyboard {
  return buildHeuristicStoryboard({
    product: params.product,
    style: params.style,
    aspectRatio: params.aspectRatio,
    model: params.model,
    resolution: params.resolution,
    totalDurationSec: params.totalDurationSec,
    sourceMode: "demo",
    scriptModel: "deepseek-v4.1-flash",
  });
}

export function createDemoRenderTask(params: {
  storyboard: Storyboard;
  product?: ProductBrief;
  referenceImageUrl?: string | null;
  idempotencyKey?: string;
  nowMs?: number;
}): RenderTaskState {
  const nowMs = params.nowMs ?? Date.now();
  const { acts: normalizedActs, totalDurationSec: effectiveDuration } =
    normalizeActsToModelDuration(params.storyboard.acts, params.storyboard.model);

  const effectiveReferenceImage =
    params.referenceImageUrl ?? params.product?.selectedImage ?? null;
  const referenceImagesList = (params.product?.images ?? []).map((img) => img.url);

  const payloadFingerprint = {
    url: params.storyboard.productUrl,
    model: params.storyboard.model,
    aspectRatio: params.storyboard.aspectRatio,
    resolution: params.storyboard.resolution,
    durationSec: effectiveDuration,
    referenceImageUrl: effectiveReferenceImage,
    referenceImages: referenceImagesList,
    acts: normalizedActs,
  };
  const payloadHash = hashCanonicalPayload(payloadFingerprint);

  const key =
    params.idempotencyKey?.trim() || `demo_${payloadHash.slice(0, 24)}`;

  const existingRecord = demoTasksByIdempotency.get(key);
  if (existingRecord) {
    if (existingRecord.payloadHash !== payloadHash) {
      throw new DemoIdempotencyConflictError(
        "Idempotency-Key was already used with a different request payload.",
      );
    }
    const existing = demoTasksById.get(existingRecord.taskId);
    if (existing) {
      return { ...computeDemoProgress(existing, nowMs), replayed: true };
    }
  }

  const taskId = `demo_task_${crypto.randomBytes(6).toString("hex")}`;
  const nowIso = new Date(nowMs).toISOString();

  const initial: RenderTaskState = {
    taskId,
    status: "queued",
    mode: "demo",
    model: params.storyboard.model,
    aspectRatio: params.storyboard.aspectRatio,
    resolution: params.storyboard.resolution,
    durationSec: effectiveDuration,
    progressPct: 16,
    pollAfterSeconds: 1,
    typicalSeconds: { p50: 4, p90: 6 },
    videoUrl: null,
    actualChargedUsd: 0,
    reservedUsd: 0,
    refundedUsd: 0,
    requestId: `demo_req_${taskId.slice(-8)}`,
    idempotencyKey: key,
    replayed: false,
    errorCode: null,
    errorMessage: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    storyboardSnapshot: {
      ...params.storyboard,
      acts: normalizedActs,
      totalDurationSec: effectiveDuration,
    },
    productSnapshot: params.product,
  };

  demoTasksById.set(taskId, { state: initial, startedAtMs: nowMs });
  demoTasksByIdempotency.set(key, { taskId, payloadHash });
  return initial;
}

function computeDemoProgress(entry: StoredDemoTask, nowMs: number): RenderTaskState {
  const elapsedMs = Math.max(0, nowMs - entry.startedAtMs);
  const updatedAt = new Date(nowMs).toISOString();

  if (elapsedMs < 900) {
    return {
      ...entry.state,
      status: "queued",
      progressPct: 22,
      pollAfterSeconds: 1,
      updatedAt,
    };
  }
  if (elapsedMs < 2000) {
    return {
      ...entry.state,
      status: "processing",
      progressPct: 54,
      pollAfterSeconds: 1,
      updatedAt,
    };
  }
  if (elapsedMs < 3100) {
    return {
      ...entry.state,
      status: "processing",
      progressPct: 86,
      pollAfterSeconds: 1,
      updatedAt,
    };
  }

  return {
    ...entry.state,
    status: "succeeded",
    progressPct: 100,
    pollAfterSeconds: 0,
    videoUrl: null,
    actualChargedUsd: 0,
    updatedAt,
  };
}

export function getDemoRenderTask(
  taskId: string,
  nowMs: number = Date.now(),
): RenderTaskState | null {
  const entry = demoTasksById.get(taskId);
  if (!entry) return null;
  const computed = computeDemoProgress(entry, nowMs);
  entry.state = computed;
  return computed;
}
