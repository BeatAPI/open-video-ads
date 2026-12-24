import crypto from "node:crypto";
import { getVideoModelOption } from "./catalog";
import { parseProductFromMarkdown } from "./product-parser";
import {
  assertPublicResolvableUrl,
  isSafeHttpsAssetUrl,
  type DnsLookupFn,
} from "./security";
import {
  buildStoryboardLlmMessages,
  composeVideoPromptFromActs,
  parseLlmStoryboardResponse,
} from "./storyboard";
import type {
  AdStyleId,
  AspectRatio,
  ProductBrief,
  RenderTaskState,
  RenderTaskStatus,
  Storyboard,
  VideoModelId,
  VideoResolution,
} from "./types";

export interface BeatApiConfig {
  apiKey: string;
  apiBaseUrl: string;
  textBaseUrl: string;
  scriptModel: string;
}

export function getServerBeatApiConfig(): BeatApiConfig | null {
  const apiKey = process.env.BEATAPI_API_KEY?.trim();
  if (!apiKey) return null;
  return {
    apiKey,
    apiBaseUrl: (process.env.BEATAPI_BASE_URL?.trim() || "https://api.beatapi.io").replace(
      /\/+$/,
      "",
    ),
    textBaseUrl: (
      process.env.BEATAPI_TEXT_BASE_URL?.trim() || "https://direct.beatapi.io"
    ).replace(/\/+$/, ""),
    scriptModel: process.env.BEATAPI_SCRIPT_MODEL?.trim() || "deepseek-v4.1-flash",
  };
}

export function hasBeatApiKey(): boolean {
  return Boolean(process.env.BEATAPI_API_KEY?.trim());
}

export class BeatApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryable: boolean;

  constructor(message: string, status: number, code = "beatapi_error", retryable = false) {
    super(message);
    this.name = "BeatApiError";
    this.status = status;
    this.code = code;
    this.retryable = retryable;
  }
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries
    .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`)
    .join(",")}}`;
}

export function hashCanonicalPayload(payload: unknown): string {
  return crypto
    .createHash("sha256")
    .update(canonicalJson(payload))
    .digest("hex");
}

export function buildIdempotencyKey(prefix: string, payload: unknown): string {
  return `${prefix}_${hashCanonicalPayload(payload).slice(0, 32)}`;
}

/**
 * Redacts the active API key, Bearer tokens, and common API key prefixes
 * (sk-*, pk-*, rk-*, beatapi-*) from any upstream error text before logging
 * or returning errors to callers.
 */
export function sanitizeSensitiveText(raw: string, apiKey?: string): string {
  let result = raw;
  if (apiKey && apiKey.trim().length > 0) {
    result = result.split(apiKey.trim()).join("[REDACTED]");
  }
  // Redact Authorization: Bearer <token> or bare Bearer <token>
  result = result.replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{6,}/gi, "$1[REDACTED]");
  // Redact common secret key prefixes (e.g., sk-..., sk_live_..., beatapi_...)
  result = result.replace(
    /\b(?:sk|pk|rk|ba|beatapi|bt)[-_][A-Za-z0-9_-]{8,}\b/gi,
    "[REDACTED]",
  );
  // Redact key/token assignments in echoed headers or query strings
  result = result.replace(
    /((?:api[_-]?key|access[_-]?token|authorization)\s*[:=]\s*["']?)[^\s"',;}\]]+/gi,
    "$1[REDACTED]",
  );
  return result;
}

// Server-side in-memory idempotency guard to prevent double submission / double billing
// when clients retry or double-click with the same payload, and reject key reuse with
// a different payload using HTTP 409 idempotency_conflict.
interface IdempotentEntry {
  payloadHash: string;
  promise: Promise<RenderTaskState>;
  createdAt: number;
}

const IDEMPOTENCY_TTL_MS = 10 * 60 * 1000;
const liveRenderDedup = new Map<string, IdempotentEntry>();

export function clearRenderIdempotencyStore(): void {
  liveRenderDedup.clear();
}

function pruneIdempotencyStore(now: number): void {
  for (const [key, entry] of liveRenderDedup.entries()) {
    if (now - entry.createdAt > IDEMPOTENCY_TTL_MS) {
      liveRenderDedup.delete(key);
    }
  }
}

async function parseErrorResponse(res: Response, apiKey: string): Promise<BeatApiError> {
  let code = `http_${res.status}`;
  let message = `BeatAPI request failed with status ${res.status}.`;
  let retryable = res.status === 429 || res.status >= 500;

  try {
    const body = (await res.json()) as {
      error?: { code?: string; message?: string; retryable?: boolean };
      message?: string;
    };
    if (body?.error?.code) code = body.error.code;
    if (body?.error?.message) message = body.error.message;
    else if (body?.message) message = body.message;
    if (typeof body?.error?.retryable === "boolean") retryable = body.error.retryable;
  } catch {
    try {
      const rawText = await res.text();
      if (rawText.trim()) {
        message = rawText.trim().slice(0, 300);
      }
    } catch {
      // Keep default message
    }
  }

  return new BeatApiError(sanitizeSensitiveText(message, apiKey), res.status, code, retryable);
}

interface BeatApiTaskPayload {
  data?: {
    id: string;
    status: string;
    model?: string;
    poll_after_seconds?: number;
    typical_seconds?: { p50: number; p90: number };
    output?: {
      url?: string;
      r2_url?: string;
      media?: Array<{ type?: string; url?: string }>;
    } | null;
    usage?: {
      credits_reserved?: number;
      credits_charged?: number;
      credits_settled?: number;
      credits_refunded?: number;
    } | null;
    request_id?: string | null;
    error_code?: string | null;
    error_message?: string | null;
    created_at?: number;
    updated_at?: number;
  };
}

function normalizeTaskStatus(rawStatus: string | undefined): RenderTaskStatus {
  switch (rawStatus) {
    case "succeeded":
      return "succeeded";
    case "failed":
      return "failed";
    case "queued":
      return "queued";
    default:
      return "processing";
  }
}

function mapBeatApiTaskToState(params: {
  payload: BeatApiTaskPayload;
  model: VideoModelId;
  aspectRatio: AspectRatio;
  resolution: VideoResolution;
  durationSec: number;
  idempotencyKey: string;
  replayed: boolean;
  apiKey: string;
}): RenderTaskState {
  const task = params.payload.data;
  if (!task?.id) {
    throw new BeatApiError("BeatAPI returned an unexpected task payload without data.id", 502);
  }

  const status = normalizeTaskStatus(task.status);
  const videoUrl =
    task.output?.url ??
    task.output?.media?.find((item) => item.type === "video")?.url ??
    task.output?.r2_url ??
    null;

  const progressPct =
    status === "succeeded"
      ? 100
      : status === "failed"
        ? 100
        : status === "queued"
          ? 18
          : 58;

  return {
    taskId: task.id,
    status,
    mode: "live",
    model: (task.model as VideoModelId) || params.model,
    aspectRatio: params.aspectRatio,
    resolution: params.resolution,
    durationSec: params.durationSec,
    progressPct,
    pollAfterSeconds: task.poll_after_seconds ?? 8,
    typicalSeconds: task.typical_seconds
      ? { p50: task.typical_seconds.p50, p90: task.typical_seconds.p90 }
      : undefined,
    videoUrl,
    actualChargedUsd:
      typeof task.usage?.credits_settled === "number"
        ? task.usage.credits_settled
        : typeof task.usage?.credits_charged === "number"
          ? task.usage.credits_charged
          : null,
    reservedUsd:
      typeof task.usage?.credits_reserved === "number"
        ? task.usage.credits_reserved
        : null,
    refundedUsd:
      typeof task.usage?.credits_refunded === "number"
        ? task.usage.credits_refunded
        : null,
    requestId: task.request_id ?? null,
    idempotencyKey: params.idempotencyKey,
    replayed: params.replayed,
    errorCode: task.error_code ?? null,
    errorMessage: task.error_message
      ? sanitizeSensitiveText(task.error_message, params.apiKey)
      : null,
    createdAt: task.created_at
      ? new Date(task.created_at * 1000).toISOString()
      : new Date().toISOString(),
    updatedAt: task.updated_at
      ? new Date(task.updated_at * 1000).toISOString()
      : new Date().toISOString(),
  };
}

export class BeatApiClient {
  private readonly config: BeatApiConfig;
  private readonly fetchImpl: typeof fetch;
  private readonly dnsLookup?: DnsLookupFn;

  constructor(
    config: BeatApiConfig,
    fetchImpl: typeof fetch = fetch,
    options?: { dnsLookup?: DnsLookupFn },
  ) {
    this.config = config;
    this.fetchImpl = fetchImpl;
    this.dnsLookup = options?.dnsLookup;
  }

  async extractProduct(rawUrl: string): Promise<ProductBrief> {
    const normalizedUrl = await assertPublicResolvableUrl(rawUrl, {
      lookup: this.dnsLookup,
    });
    const requestBody = {
      urls: [normalizedUrl],
      format: "markdown",
      max_chars: 12000,
    };

    let res: Response;
    try {
      res = await this.fetchImpl(`${this.config.apiBaseUrl}/v1/web/read`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": buildIdempotencyKey("ova_read", requestBody),
        },
        body: JSON.stringify(requestBody),
      });
    } catch (err) {
      throw new BeatApiError(
        sanitizeSensitiveText(
          err instanceof Error ? err.message : "Web read network request failed.",
          this.config.apiKey,
        ),
        502,
        "web_read_network_error",
        true,
      );
    }

    if (!res.ok) {
      throw await parseErrorResponse(res, this.config.apiKey);
    }

    const json = (await res.json()) as {
      results?: Array<{ url: string; title?: string; content?: string }>;
      failed?: Array<{ url: string; reason?: string }>;
    };

    const page = json.results?.[0];
    if (!page || !page.content) {
      const reason = sanitizeSensitiveText(
        json.failed?.[0]?.reason || "Page returned no readable content.",
        this.config.apiKey,
      );
      throw new BeatApiError(
        `Unable to read product page via BeatAPI web/read: ${reason}`,
        422,
        "web_read_empty",
      );
    }

    return parseProductFromMarkdown({
      url: normalizedUrl,
      pageTitle: page.title,
      markdown: page.content,
      sourceMode: "live",
    });
  }

  async generateStoryboard(params: {
    product: ProductBrief;
    style: AdStyleId;
    aspectRatio: AspectRatio;
    model: VideoModelId;
    resolution?: VideoResolution;
    totalDurationSec: number;
  }): Promise<Storyboard> {
    const messages = buildStoryboardLlmMessages({
      product: params.product,
      style: params.style,
      aspectRatio: params.aspectRatio,
      totalDurationSec: params.totalDurationSec,
    });

    const payload = {
      model: this.config.scriptModel,
      temperature: 0.5,
      messages,
    };

    const endpoints = [
      `${this.config.textBaseUrl}/v1/chat/completions`,
      `${this.config.apiBaseUrl}/v1/chat/completions`,
    ];

    let lastError: BeatApiError | null = null;
    for (const endpoint of Array.from(new Set(endpoints))) {
      try {
        const res = await this.fetchImpl(endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.config.apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        });

        if (!res.ok) {
          lastError = await parseErrorResponse(res, this.config.apiKey);
          if (res.status >= 500 || res.status === 404) continue;
          throw lastError;
        }

        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const rawText = json.choices?.[0]?.message?.content ?? "";
        return parseLlmStoryboardResponse({
          rawText,
          product: params.product,
          style: params.style,
          aspectRatio: params.aspectRatio,
          model: params.model,
          resolution: params.resolution,
          totalDurationSec: params.totalDurationSec,
          scriptModel: this.config.scriptModel,
        });
      } catch (err) {
        if (err instanceof BeatApiError) {
          lastError = new BeatApiError(
            sanitizeSensitiveText(err.message, this.config.apiKey),
            err.status,
            err.code,
            err.retryable,
          );
          if (!lastError.retryable) throw lastError;
        } else {
          lastError = new BeatApiError(
            sanitizeSensitiveText(
              err instanceof Error ? err.message : "LLM request failed",
              this.config.apiKey,
            ),
            502,
            "llm_network_error",
            true,
          );
        }
      }
    }

    throw lastError ?? new BeatApiError("Storyboard LLM call failed.", 502);
  }

  buildVideoTaskBody(params: {
    storyboard: Storyboard;
    referenceImageUrl?: string | null;
  }): Record<string, unknown> {
    const modelOption = getVideoModelOption(params.storyboard.model);
    const resolution: VideoResolution = modelOption.supportedResolutions.includes(
      params.storyboard.resolution,
    )
      ? params.storyboard.resolution
      : modelOption.defaultResolution;

    // Ensure duration is derived consistently from storyboard acts / totalDurationSec
    const actsDuration = params.storyboard.acts.reduce(
      (sum, act) => sum + Math.max(1, Math.round(act.durationSec || 0)),
      0,
    );
    const duration = Math.max(
      4,
      Math.min(
        30,
        Math.round(actsDuration > 0 ? actsDuration : params.storyboard.totalDurationSec),
      ),
    );

    const recomposed = composeVideoPromptFromActs({
      productTitle: params.storyboard.productTitle,
      brand: params.storyboard.productTitle.split(" ")[0] || "Brand",
      style: params.storyboard.style,
      aspectRatio: params.storyboard.aspectRatio,
      acts: params.storyboard.acts,
    });

    const prompt = (
      params.storyboard.combinedVideoPrompt?.trim() || recomposed.combinedVideoPrompt
    ).slice(0, 5000);

    const body: Record<string, unknown> = {
      model: modelOption.id,
      prompt,
      aspect_ratio: params.storyboard.aspectRatio,
      duration,
      resolution,
      generate_audio: params.storyboard.generateAudio !== false,
    };

    if (modelOption.supportsAudioPrompt && body.generate_audio === true) {
      const audioPrompt = (
        params.storyboard.audioDirection?.trim() || recomposed.audioDirection
      ).slice(0, 2000);
      if (audioPrompt) {
        body.audio_prompt = audioPrompt;
      }
    }

    if (params.referenceImageUrl && isSafeHttpsAssetUrl(params.referenceImageUrl)) {
      body.reference_images = [params.referenceImageUrl];
    }

    return body;
  }

  async createVideoTask(params: {
    storyboard: Storyboard;
    referenceImageUrl?: string | null;
    idempotencyKey?: string;
  }): Promise<RenderTaskState> {
    const body = this.buildVideoTaskBody({
      storyboard: params.storyboard,
      referenceImageUrl: params.referenceImageUrl,
    });

    const payloadHash = hashCanonicalPayload(body);
    const idempotencyKey = (
      params.idempotencyKey?.trim() || buildIdempotencyKey("ova_video", body)
    ).slice(0, 255);

    const now = Date.now();
    pruneIdempotencyStore(now);

    const existing = liveRenderDedup.get(idempotencyKey);
    if (existing) {
      if (existing.payloadHash !== payloadHash) {
        throw new BeatApiError(
          "Idempotency-Key was already used with a different request payload. Generate a new key for modified render parameters.",
          409,
          "idempotency_conflict",
          false,
        );
      }
      const cachedState = await existing.promise;
      return { ...cachedState, replayed: true };
    }

    const requestPromise = (async () => {
      let res: Response;
      try {
        res = await this.fetchImpl(`${this.config.apiBaseUrl}/v1/videos/tasks`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.config.apiKey}`,
            "Content-Type": "application/json",
            "Idempotency-Key": idempotencyKey,
          },
          body: JSON.stringify(body),
        });
      } catch (err) {
        throw new BeatApiError(
          sanitizeSensitiveText(
            err instanceof Error ? err.message : "Video task submission failed.",
            this.config.apiKey,
          ),
          502,
          "video_network_error",
          true,
        );
      }

      if (!res.ok) {
        if (res.status !== 409) {
          liveRenderDedup.delete(idempotencyKey);
        }
        throw await parseErrorResponse(res, this.config.apiKey);
      }

      const payload = (await res.json()) as BeatApiTaskPayload;
      const replayedHeader = res.headers.get("Idempotent-Replayed") === "true";

      return mapBeatApiTaskToState({
        payload,
        model: params.storyboard.model,
        aspectRatio: params.storyboard.aspectRatio,
        resolution: body.resolution as VideoResolution,
        durationSec: body.duration as number,
        idempotencyKey,
        replayed: replayedHeader,
        apiKey: this.config.apiKey,
      });
    })();

    liveRenderDedup.set(idempotencyKey, {
      payloadHash,
      promise: requestPromise,
      createdAt: now,
    });

    try {
      return await requestPromise;
    } catch (err) {
      liveRenderDedup.delete(idempotencyKey);
      throw err;
    }
  }

  async getTaskStatus(params: {
    taskId: string;
    model?: VideoModelId;
    aspectRatio?: AspectRatio;
    resolution?: VideoResolution;
    durationSec?: number;
    idempotencyKey?: string;
  }): Promise<RenderTaskState> {
    if (!/^[a-zA-Z0-9_-]{3,128}$/.test(params.taskId)) {
      throw new BeatApiError("Invalid BeatAPI task ID format.", 400, "invalid_task_id");
    }

    let res: Response;
    try {
      res = await this.fetchImpl(
        `${this.config.apiBaseUrl}/v1/tasks/${encodeURIComponent(params.taskId)}`,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${this.config.apiKey}`,
            Accept: "application/json",
          },
        },
      );
    } catch (err) {
      throw new BeatApiError(
        sanitizeSensitiveText(
          err instanceof Error ? err.message : "Task poll network error.",
          this.config.apiKey,
        ),
        502,
        "poll_network_error",
        true,
      );
    }

    if (!res.ok) {
      throw await parseErrorResponse(res, this.config.apiKey);
    }

    const payload = (await res.json()) as BeatApiTaskPayload;
    return mapBeatApiTaskToState({
      payload,
      model: params.model ?? "muse-video-2",
      aspectRatio: params.aspectRatio ?? "9:16",
      resolution: params.resolution ?? "720p",
      durationSec: params.durationSec ?? 9,
      idempotencyKey: params.idempotencyKey ?? "",
      replayed: false,
      apiKey: this.config.apiKey,
    });
  }
}
