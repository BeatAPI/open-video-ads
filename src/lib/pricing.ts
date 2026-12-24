import { BEATAPI_LINKS, getVideoModelOption, normalizeDurationForModel } from "./catalog";
import type { CostEstimate, CostLineItem, VideoModelId, VideoResolution } from "./types";

interface PricingSpecRow {
  id: string;
  spec: string;
  beatapiUsd: number;
}

interface PricingGroup {
  model: string;
  category: string;
  href?: string;
  specs?: PricingSpecRow[];
}

interface LivePricingPayload {
  data?: {
    checkedAt?: string;
    currency?: string;
    groups?: PricingGroup[];
  };
}

export interface NormalizedPricingTable {
  checkedAt: string;
  source: "live" | "fallback";
  specsById: Record<string, { beatapiUsd: number; spec: string }>;
}

/**
 * Reference prices observed from https://api.beatapi.io/v1/pricing on 2026-12-24.
 * Only used as a fallback if live pricing cannot be reached (e.g., offline or tests).
 */
export const FALLBACK_PRICING_SNAPSHOT: NormalizedPricingTable = {
  checkedAt: "2026-12-24",
  source: "fallback",
  specsById: {
    "muse-video-2-720p": { beatapiUsd: 0.08, spec: "8 sec · 720p" },
    "seedance-2.6-flash-720p": { beatapiUsd: 0.653112, spec: "8 sec · 720p" },
    "seedance-2.6-flash-1080p": { beatapiUsd: 1.313172, spec: "8 sec · 1080p" },
    "seedance-2.6-720p": { beatapiUsd: 1.570248, spec: "8 sec · 720p" },
    "seedance-2.6-1080p": { beatapiUsd: 3.876984, spec: "8 sec · 1080p" },
    "deepseek-v4.1-flash-input": {
      beatapiUsd: 0.075,
      spec: "Input · per 1M tokens",
    },
    "deepseek-v4.1-flash-output": {
      beatapiUsd: 0.3,
      spec: "Output · per 1M tokens",
    },
  },
};

/**
 * Documented at https://beatapi.io/docs/web-search#billing ($0.002 per successful page read).
 */
export const WEB_READ_PRICE_PER_PAGE_USD = 0.002;

const CACHE_TTL_MS = 10 * 60 * 1000;
let cachedPricing: { table: NormalizedPricingTable; expiresAt: number } | null = null;

export function parseLivePricingPayload(payload: LivePricingPayload): NormalizedPricingTable {
  const specsById: Record<string, { beatapiUsd: number; spec: string }> = {};
  const groups = payload.data?.groups ?? [];
  for (const group of groups) {
    for (const row of group.specs ?? []) {
      if (row.id && typeof row.beatapiUsd === "number" && Number.isFinite(row.beatapiUsd)) {
        specsById[row.id] = { beatapiUsd: row.beatapiUsd, spec: row.spec };
      }
    }
  }

  return {
    checkedAt: payload.data?.checkedAt ?? new Date().toISOString().slice(0, 10),
    source: "live",
    specsById,
  };
}

export async function fetchBeatApiPricing(
  fetchImpl: typeof fetch = fetch,
  options?: { bypassCache?: boolean; pricingUrl?: string },
): Promise<NormalizedPricingTable> {
  const now = Date.now();
  if (!options?.bypassCache && cachedPricing && cachedPricing.expiresAt > now) {
    return cachedPricing.table;
  }

  const targetUrl = options?.pricingUrl ?? BEATAPI_LINKS.pricingApi;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const response = await fetchImpl(targetUrl, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!response.ok) {
      throw new Error(`Pricing API responded with ${response.status}`);
    }

    const json = (await response.json()) as LivePricingPayload;
    const table = parseLivePricingPayload(json);
    if (Object.keys(table.specsById).length === 0) {
      throw new Error("Pricing API returned an empty catalog");
    }

    cachedPricing = { table, expiresAt: now + CACHE_TTL_MS };
    return table;
  } catch {
    return FALLBACK_PRICING_SNAPSHOT;
  }
}

export function clearPricingCache(): void {
  cachedPricing = null;
}

function roundUsd(amount: number): number {
  return Math.round(amount * 1_000_000) / 1_000_000;
}

function parseReferenceDurationSec(specText: string): number {
  const match = specText.match(/(\d+(?:\.\d+)?)\s*sec/i);
  if (!match) return 8;
  const parsed = Number.parseFloat(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 8;
}

export function estimatePipelineCost(params: {
  model: VideoModelId;
  resolution?: VideoResolution;
  durationSec: number;
  scriptModel?: string;
  pricingTable: NormalizedPricingTable;
  includeWebRead?: boolean;
}): CostEstimate {
  const modelOption = getVideoModelOption(params.model);
  const resolution: VideoResolution =
    params.resolution && modelOption.supportedResolutions.includes(params.resolution)
      ? params.resolution
      : modelOption.defaultResolution;

  const durationSec = normalizeDurationForModel(modelOption.id, params.durationSec);

  const specId =
    modelOption.pricingSpecByResolution[resolution] ??
    modelOption.pricingSpecByResolution[modelOption.defaultResolution] ??
    "muse-video-2-720p";

  const liveRow = params.pricingTable.specsById[specId];
  const fallbackRow = FALLBACK_PRICING_SNAPSHOT.specsById[specId];
  const videoRow = liveRow ?? fallbackRow ?? { beatapiUsd: 0.08, spec: "8 sec · 720p" };
  const videoSource: CostLineItem["source"] =
    liveRow && params.pricingTable.source === "live"
      ? "live_pricing"
      : "fallback_snapshot";

  const refSeconds = parseReferenceDurationSec(videoRow.spec);
  const perSecondUsd = videoRow.beatapiUsd / refSeconds;
  const videoEstimatedUsd = roundUsd(perSecondUsd * durationSec);

  // Storyboard LLM estimate: ~1,800 input tokens + ~900 output tokens
  const scriptModelId = params.scriptModel ?? "deepseek-v4.1-flash";
  const hasLiveLlmInput = Boolean(params.pricingTable.specsById[`${scriptModelId}-input`]);
  const hasLiveLlmOutput = Boolean(params.pricingTable.specsById[`${scriptModelId}-output`]);
  const inRow =
    params.pricingTable.specsById[`${scriptModelId}-input`] ??
    FALLBACK_PRICING_SNAPSHOT.specsById["deepseek-v4.1-flash-input"];
  const outRow =
    params.pricingTable.specsById[`${scriptModelId}-output`] ??
    FALLBACK_PRICING_SNAPSHOT.specsById["deepseek-v4.1-flash-output"];
  const llmSource: CostLineItem["source"] =
    params.pricingTable.source === "live" && hasLiveLlmInput && hasLiveLlmOutput
      ? "live_pricing"
      : "fallback_snapshot";
  const llmEstimatedUsd = roundUsd(
    (1800 / 1_000_000) * inRow.beatapiUsd + (900 / 1_000_000) * outRow.beatapiUsd,
  );

  const includeWebRead = params.includeWebRead !== false;
  const webReadEstimatedUsd = includeWebRead ? WEB_READ_PRICE_PER_PAGE_USD : 0;

  const breakdown: CostLineItem[] = [
    {
      step: "extract",
      label: "Live Web Read (/v1/web/read)",
      unitDetail: includeWebRead
        ? "1 product page read ($0.002/page per BeatAPI Web Search docs)"
        : "Built-in sample brief ($0.00)",
      estimatedUsd: webReadEstimatedUsd,
      source: "docs_reference",
    },
    {
      step: "storyboard",
      label: `Storyboard LLM (${scriptModelId})`,
      unitDetail: "~1.8K input + 0.9K output tokens",
      estimatedUsd: llmEstimatedUsd,
      source: llmSource,
    },
    {
      step: "render",
      label: `${modelOption.name} (${resolution} · native audio)`,
      unitDetail: `${durationSec}s scaled from ${videoRow.spec} ($${videoRow.beatapiUsd.toFixed(4)})`,
      estimatedUsd: videoEstimatedUsd,
      source: videoSource,
    },
  ];

  const totalUsd = roundUsd(
    breakdown.reduce((sum, item) => sum + item.estimatedUsd, 0),
  );

  // Only report "live" when the selected video model AND script model prices were actually present in /v1/pricing.
  const effectiveSource: "live" | "fallback" =
    params.pricingTable.source === "live" &&
    videoSource === "live_pricing" &&
    llmSource === "live_pricing"
      ? "live"
      : "fallback";

  return {
    totalUsd,
    currency: "USD",
    checkedAt:
      effectiveSource === "live"
        ? params.pricingTable.checkedAt
        : FALLBACK_PRICING_SNAPSHOT.checkedAt,
    source: effectiveSource,
    pricingUrl: BEATAPI_LINKS.pricingApi,
    breakdown,
    disclaimer:
      effectiveSource === "live"
        ? "Pre-render estimate derived from BeatAPI live pricing (/v1/pricing) and Web Search billing docs. Actual settlement appears in task.usage.credits_settled; failed video tasks are refunded automatically."
        : "Estimated using BeatAPI pricing snapshot fallback because one or more selected model specs were missing or unreachable in /v1/pricing. Actual settlement appears in task.usage.credits_settled.",
  };
}
