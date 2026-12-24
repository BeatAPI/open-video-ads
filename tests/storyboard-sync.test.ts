import { describe, expect, it } from "vitest";
import { BeatApiClient } from "@/lib/beatapi-client";
import { SAMPLE_PRODUCTS } from "@/lib/catalog";
import { estimatePipelineCost, FALLBACK_PRICING_SNAPSHOT } from "@/lib/pricing";
import {
  buildHeuristicStoryboard,
  syncStoryboardDuration,
  updateStoryboardAct,
} from "@/lib/storyboard";

describe("Duration, storyboard acts, pricing, and render payload synchronization", () => {
  it("keeps 6s selection strictly synced after editing storyboard acts (regression for 6s -> 9s drift)", () => {
    const product = SAMPLE_PRODUCTS[0];
    const initial = buildHeuristicStoryboard({
      product,
      style: "ugc",
      aspectRatio: "9:16",
      model: "muse-video-2",
      totalDurationSec: 9,
      sourceMode: "demo",
    });
    expect(initial.totalDurationSec).toBe(9);
    expect(initial.acts.reduce((sum, a) => sum + a.durationSec, 0)).toBe(9);

    // User switches duration slider to 6s
    const resized = syncStoryboardDuration(initial, 6, product.brand);
    expect(resized.totalDurationSec).toBe(6);
    expect(resized.acts.reduce((sum, a) => sum + a.durationSec, 0)).toBe(6);
    expect(resized.combinedVideoPrompt).toContain("[0s-2s");

    // User then edits Act 1 copy — totalDurationSec MUST stay 6s, never revert to 9s
    const edited = updateStoryboardAct(
      resized,
      0,
      { audioScript: "Stop scrolling — this 6-second test proves the hook." },
      product.brand,
    );
    expect(edited.totalDurationSec).toBe(6);
    expect(edited.acts.reduce((sum, a) => sum + a.durationSec, 0)).toBe(6);
    expect(edited.combinedVideoPrompt).toContain("Stop scrolling");

    // Cost estimate and final BeatAPI task body must both reflect exact 6s duration
    const quote = estimatePipelineCost({
      model: edited.model,
      resolution: edited.resolution,
      durationSec: edited.totalDurationSec,
      pricingTable: FALLBACK_PRICING_SNAPSHOT,
      includeWebRead: false,
    });
    const renderLine = quote.breakdown.find((b) => b.step === "render");
    expect(renderLine?.estimatedUsd).toBeCloseTo(0.06, 6);

    const client = new BeatApiClient({
      apiKey: "test-key",
      apiBaseUrl: "https://api.beatapi.io",
      textBaseUrl: "https://direct.beatapi.io",
      scriptModel: "deepseek-v4.1-flash",
    });
    const body = client.buildVideoTaskBody({ storyboard: edited });
    expect(body.duration).toBe(6);
  });

  it("recalculates totalDurationSec when an individual act duration is edited", () => {
    const product = SAMPLE_PRODUCTS[1];
    const sb = buildHeuristicStoryboard({
      product,
      style: "studio",
      aspectRatio: "16:9",
      model: "seedance-2.6",
      totalDurationSec: 9,
      sourceMode: "demo",
    });
    const updated = updateStoryboardAct(sb, 1, { durationSec: 6 }, product.brand);
    expect(updated.totalDurationSec).toBe(11);
    expect(updated.acts.reduce((sum, a) => sum + a.durationSec, 0)).toBe(11);
  });
});
