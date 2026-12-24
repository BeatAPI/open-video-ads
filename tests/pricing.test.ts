import { beforeEach, describe, expect, it, vi } from "vitest";
import { BEATAPI_LINKS } from "@/lib/catalog";
import {
  clearPricingCache,
  estimatePipelineCost,
  FALLBACK_PRICING_SNAPSHOT,
  fetchBeatApiPricing,
  WEB_READ_PRICE_PER_PAGE_USD,
} from "@/lib/pricing";

describe("BeatAPI live pricing & cost estimator", () => {
  beforeEach(() => {
    clearPricingCache();
  });

  it("fetches and parses live BeatAPI /v1/pricing payload", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            checkedAt: "2026-12-24",
            currency: "USD",
            groups: [
              {
                model: "Muse Video 2",
                category: "video",
                specs: [
                  { id: "muse-video-2-720p", spec: "8 sec · 720p", beatapiUsd: 0.08 },
                ],
              },
              {
                model: "DeepSeek V4.1 Flash",
                category: "text",
                specs: [
                  {
                    id: "deepseek-v4.1-flash-input",
                    spec: "Input · per 1M tokens",
                    beatapiUsd: 0.075,
                  },
                  {
                    id: "deepseek-v4.1-flash-output",
                    spec: "Output · per 1M tokens",
                    beatapiUsd: 0.3,
                  },
                ],
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const table = await fetchBeatApiPricing(mockFetch as unknown as typeof fetch, {
      bypassCache: true,
    });

    expect(table.source).toBe("live");
    expect(table.checkedAt).toBe("2026-12-24");
    expect(table.specsById["muse-video-2-720p"]?.beatapiUsd).toBe(0.08);

    const estimate = estimatePipelineCost({
      model: "muse-video-2",
      resolution: "720p",
      durationSec: 10,
      pricingTable: table,
      includeWebRead: true,
    });

    // 10s scaled from $0.08 / 8s = $0.10 video + $0.002 web read + ~$0.000405 LLM
    const renderLine = estimate.breakdown.find((b) => b.step === "render");
    const extractLine = estimate.breakdown.find((b) => b.step === "extract");
    expect(renderLine?.estimatedUsd).toBeCloseTo(0.1, 6);
    expect(extractLine?.estimatedUsd).toBe(WEB_READ_PRICE_PER_PAGE_USD);
    expect(estimate.totalUsd).toBeGreaterThan(0.102);
    expect(estimate.source).toBe("live");
  });

  it("falls back cleanly to dated snapshot when pricing endpoint fails", async () => {
    const failingFetch = vi.fn().mockRejectedValue(new Error("network down"));
    const table = await fetchBeatApiPricing(failingFetch as unknown as typeof fetch, {
      bypassCache: true,
    });

    expect(table.source).toBe("fallback");
    expect(table.checkedAt).toBe(FALLBACK_PRICING_SNAPSHOT.checkedAt);

    const estimate = estimatePipelineCost({
      model: "seedance-2.6",
      resolution: "1080p",
      durationSec: 8,
      pricingTable: table,
      includeWebRead: false,
    });

    const renderLine = estimate.breakdown.find((b) => b.step === "render");
    expect(renderLine?.estimatedUsd).toBeCloseTo(3.876984, 5);
    expect(estimate.breakdown.find((b) => b.step === "extract")?.estimatedUsd).toBe(0);

    // Verify Seedance 2.6 720p snapshot and canonical docs link
    expect(FALLBACK_PRICING_SNAPSHOT.specsById["seedance-2.6-720p"]?.beatapiUsd).toBe(
      1.570248,
    );
    expect(BEATAPI_LINKS.seedance26).toBe("https://beatapi.io/seedance-2.6-api");
  });

  it("marks estimate source as fallback (never live) when /v1/pricing is missing the selected model spec", () => {
    const partialLiveTable = {
      checkedAt: "2026-12-24",
      source: "live" as const,
      specsById: {
        // Only text model exists; selected video model muse-video-2-720p is missing
        "deepseek-v4.1-flash-input": { beatapiUsd: 0.075, spec: "Input · per 1M tokens" },
        "deepseek-v4.1-flash-output": { beatapiUsd: 0.3, spec: "Output · per 1M tokens" },
      },
    };

    const estimate = estimatePipelineCost({
      model: "muse-video-2",
      resolution: "720p",
      durationSec: 9,
      pricingTable: partialLiveTable,
      includeWebRead: false,
    });

    expect(estimate.source).toBe("fallback");
    expect(estimate.breakdown.find((b) => b.step === "render")?.source).toBe(
      "fallback_snapshot",
    );
  });

  it("marks estimate source as fallback when only LLM output price is missing from /v1/pricing", () => {
    const missingOutputPriceTable = {
      checkedAt: "2026-12-24",
      source: "live" as const,
      specsById: {
        "muse-video-2-720p": { beatapiUsd: 0.08, spec: "8 sec · 720p" },
        "deepseek-v4.1-flash-input": { beatapiUsd: 0.075, spec: "Input · per 1M tokens" },
        // deepseek-v4.1-flash-output intentionally absent
      },
    };

    const estimate = estimatePipelineCost({
      model: "muse-video-2",
      resolution: "720p",
      durationSec: 9,
      pricingTable: missingOutputPriceTable,
      includeWebRead: false,
    });

    expect(estimate.source).toBe("fallback");
    expect(estimate.breakdown.find((b) => b.step === "storyboard")?.source).toBe(
      "fallback_snapshot",
    );
  });
});
