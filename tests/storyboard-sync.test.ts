import { describe, expect, it } from "vitest";
import { BeatApiClient } from "@/lib/beatapi-client";
import { SAMPLE_PRODUCTS } from "@/lib/catalog";
import { estimatePipelineCost, FALLBACK_PRICING_SNAPSHOT } from "@/lib/pricing";
import {
  buildHeuristicStoryboard,
  parseLlmStoryboardResponse,
  syncStoryboardAspectRatio,
  syncStoryboardDuration,
  updateStoryboardAct,
} from "@/lib/storyboard";

describe("Duration, aspect framing, pricing, and render payload synchronization", () => {
  const client = new BeatApiClient({
    apiKey: "test-key",
    apiBaseUrl: "https://api.beatapi.io",
    textBaseUrl: "https://direct.beatapi.io",
    scriptModel: "deepseek-v4.1-flash",
  });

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

    const resized = syncStoryboardDuration(initial, 6, product.brand);
    expect(resized.totalDurationSec).toBe(6);
    expect(resized.acts.reduce((sum, a) => sum + a.durationSec, 0)).toBe(6);
    expect(resized.combinedVideoPrompt).toContain("[0s-2s");

    const edited = updateStoryboardAct(
      resized,
      0,
      { audioScript: "Stop scrolling — this 6-second test proves the hook." },
      product.brand,
    );
    expect(edited.totalDurationSec).toBe(6);
    expect(edited.acts.reduce((sum, a) => sum + a.durationSec, 0)).toBe(6);
    expect(edited.combinedVideoPrompt).toContain("Stop scrolling");

    const quote = estimatePipelineCost({
      model: edited.model,
      resolution: edited.resolution,
      durationSec: edited.totalDurationSec,
      pricingTable: FALLBACK_PRICING_SNAPSHOT,
      includeWebRead: false,
    });
    const renderLine = quote.breakdown.find((b) => b.step === "render");
    expect(renderLine?.estimatedUsd).toBeCloseTo(0.06, 6);

    const body = client.buildVideoTaskBody({ storyboard: edited });
    expect(body.duration).toBe(6);
  });

  it("normalizes over-limit 3x6=18s LLM acts identically across parser, pricing, and BeatAPI body (15s)", () => {
    const product = SAMPLE_PRODUCTS[1];
    const llm18s = JSON.stringify({
      acts: [
        {
          actNumber: 1,
          label: "Hook",
          durationSec: 6,
          visualPrompt: "Close-up pour on mountain table.",
          audioScript: "Cafe espresso anywhere.",
          cameraDirection: "Push in",
          onScreenText: "20-Bar Espresso",
        },
        {
          actNumber: 2,
          label: "Proof",
          durationSec: 6,
          visualPrompt: "USB-C heating cold water in 3 minutes.",
          audioScript: "Heats cold water fast.",
          cameraDirection: "Macro pan",
          onScreenText: "Self-Heating",
        },
        {
          actNumber: 3,
          label: "CTA",
          durationSec: 6,
          visualPrompt: "Clean hero packshot next to cup.",
          audioScript: "Order Nomad today.",
          cameraDirection: "Locked hero",
          onScreenText: "$129 · Shop Now",
        },
      ],
    });

    const parsed = parseLlmStoryboardResponse({
      rawText: llm18s,
      product,
      style: "studio",
      aspectRatio: "9:16",
      model: "muse-video-2",
      totalDurationSec: 15,
      scriptModel: "deepseek-v4.1-flash",
    });

    // Must be clamped to 15s everywhere (no 18s submit vs 15s pricing split)
    expect(parsed.totalDurationSec).toBe(15);
    expect(parsed.acts.reduce((sum, a) => sum + a.durationSec, 0)).toBe(15);

    const quote = estimatePipelineCost({
      model: parsed.model,
      resolution: parsed.resolution,
      durationSec: parsed.totalDurationSec,
      pricingTable: FALLBACK_PRICING_SNAPSHOT,
      includeWebRead: false,
    });
    expect(quote.breakdown.find((b) => b.step === "render")?.estimatedUsd).toBeCloseTo(
      0.15,
      6,
    );

    const body = client.buildVideoTaskBody({ storyboard: parsed });
    expect(body.duration).toBe(15);
  });

  it("updates prompt framing cleanly when switching from 9:16 vertical to 16:9 widescreen", () => {
    const product = SAMPLE_PRODUCTS[2];
    const vertical = buildHeuristicStoryboard({
      product,
      style: "studio",
      aspectRatio: "9:16",
      model: "muse-video-2",
      totalDurationSec: 9,
      sourceMode: "demo",
    });
    expect(vertical.combinedVideoPrompt).toContain("vertical 9:16");

    const wide = syncStoryboardAspectRatio(vertical, "16:9", product.brand);
    expect(wide.aspectRatio).toBe("16:9");
    expect(wide.combinedVideoPrompt).toContain("widescreen 16:9");
    expect(wide.combinedVideoPrompt).not.toContain("9:16");

    // Even if a stale prompt had 9:16 text, buildVideoTaskBody recomposes framing from aspectRatio
    const body = client.buildVideoTaskBody({
      storyboard: { ...vertical, aspectRatio: "16:9" },
    });
    expect(body.aspect_ratio).toBe("16:9");
    expect(String(body.prompt)).toContain("widescreen 16:9");
    expect(String(body.prompt)).not.toContain("9:16");
  });

  it("preserves a valid custom 3-act split (2/2/5 = 9s) instead of resetting to 3/4/2", () => {
    const product = SAMPLE_PRODUCTS[0];
    const base = buildHeuristicStoryboard({
      product,
      style: "ugc",
      aspectRatio: "9:16",
      model: "muse-video-2",
      totalDurationSec: 9,
      sourceMode: "demo",
    });
    const custom225 = {
      ...base,
      totalDurationSec: 9,
      acts: [
        { ...base.acts[0], durationSec: 2 },
        { ...base.acts[1], durationSec: 2 },
        { ...base.acts[2], durationSec: 5 },
      ],
    };

    const synced = syncStoryboardDuration(custom225, 9, product.brand);
    expect(synced.acts.map((a) => a.durationSec)).toEqual([2, 2, 5]);
    expect(synced.totalDurationSec).toBe(9);
    expect(synced.combinedVideoPrompt).toContain("[0s-2s");
    expect(synced.combinedVideoPrompt).toContain("[2s-4s");
    expect(synced.combinedVideoPrompt).toContain("[4s-9s");

    const body = client.buildVideoTaskBody({ storyboard: synced });
    expect(body.duration).toBe(9);
    expect(String(body.prompt)).toContain("[4s-9s");
  });

  it("keeps full brand name (Aether Audio) and natural 9s spoken word count without fabricated testimonials", () => {
    const product = SAMPLE_PRODUCTS[0];
    const sb = buildHeuristicStoryboard({
      product,
      style: "ugc",
      aspectRatio: "9:16",
      model: "muse-video-2",
      totalDurationSec: 9,
      sourceMode: "demo",
    });

    expect(sb.brand).toBe("Aether Audio");
    expect(sb.combinedVideoPrompt).toContain("by Aether Audio");

    const spokenText = sb.acts.map((a) => a.audioScript).join(" ");
    const wordCount = spokenText.split(/\s+/).filter(Boolean).length;
    expect(wordCount).toBeGreaterThanOrEqual(14);
    expect(wordCount).toBeLessThanOrEqual(28);
    expect(spokenText).not.toMatch(/I actually replaced/i);

    const body = client.buildVideoTaskBody({ storyboard: sb });
    expect(String(body.prompt)).toContain("by Aether Audio");
  });

  it("never speaks template placeholders or dangling comparative fragments and marks LLM parse fallback honestly", () => {
    // 1. Placeholder selling points must never leak into spoken audioScript
    const placeholderProduct = {
      ...SAMPLE_PRODUCTS[0],
      sellingPoints: [
        "Template placeholder: add Aether's primary verified feature",
        "Template placeholder: add Aether Audio's standout proof point",
      ],
    };
    const sbPlaceholder = buildHeuristicStoryboard({
      product: placeholderProduct,
      style: "ugc",
      aspectRatio: "9:16",
      model: "muse-video-2",
      totalDurationSec: 9,
      sourceMode: "demo",
    });
    const placeholderVoice = sbPlaceholder.acts.map((a) => a.audioScript).join(" ");
    expect(placeholderVoice).not.toMatch(/template placeholder|add .* primary/i);

    // 2. Kuro Titanium Flask must not truncate to dangling "than comparable"
    const sbKuro = buildHeuristicStoryboard({
      product: SAMPLE_PRODUCTS[2],
      style: "ugc",
      aspectRatio: "9:16",
      model: "muse-video-2",
      totalDurationSec: 9,
      sourceMode: "demo",
    });
    const kuroVoice = sbKuro.acts.map((a) => a.audioScript).join(" ");
    expect(kuroVoice).not.toMatch(/than comparable/i);

    // 3. Unparseable LLM fallback must NOT claim sourceMode "live"
    const fallback = parseLlmStoryboardResponse({
      rawText: "not valid json at all",
      product: SAMPLE_PRODUCTS[0],
      style: "ugc",
      aspectRatio: "9:16",
      model: "muse-video-2",
      totalDurationSec: 9,
      scriptModel: "deepseek-v4.1-flash",
    });
    expect(fallback.sourceMode).toBe("demo");
  });
});
