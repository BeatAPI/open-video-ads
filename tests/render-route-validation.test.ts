import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it } from "vitest";
import { POST as renderPost } from "@/app/api/render/route";
import { BeatApiClient } from "@/lib/beatapi-client";
import { SAMPLE_PRODUCTS } from "@/lib/catalog";
import { clearDemoTaskStore } from "@/lib/demo-engine";
import { estimatePipelineCost, FALLBACK_PRICING_SNAPSHOT } from "@/lib/pricing";
import {
  buildHeuristicStoryboard,
  normalizeActsToModelDuration,
} from "@/lib/storyboard";

describe("/api/render 3-act enforcement & strict pricing/submission duration parity", () => {
  const product = SAMPLE_PRODUCTS[0];

  beforeEach(() => {
    delete process.env.BEATAPI_API_KEY;
    clearDemoTaskStore();
  });

  function makeRequest(body: unknown): NextRequest {
    return new NextRequest("http://127.0.0.1:3000/api/render", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  it("returns HTTP 400 for 4-act, 2-act, or 0-act storyboards", async () => {
    const base = buildHeuristicStoryboard({
      product,
      style: "ugc",
      aspectRatio: "9:16",
      model: "muse-video-2",
      totalDurationSec: 9,
      sourceMode: "demo",
    });

    // 4 acts -> 400
    const fourActsRes = await renderPost(
      makeRequest({
        product,
        storyboard: {
          ...base,
          acts: [
            ...base.acts,
            {
              ...base.acts[2],
              id: "act-4",
              durationSec: 2,
            },
          ],
        },
      }),
    );
    expect(fourActsRes.status).toBe(400);
    const fourJson = (await fourActsRes.json()) as { code?: string };
    expect(fourJson.code).toBe("invalid_storyboard_acts");

    // 2 acts -> 400
    const twoActsRes = await renderPost(
      makeRequest({
        product,
        storyboard: {
          ...base,
          acts: base.acts.slice(0, 2),
        },
      }),
    );
    expect(twoActsRes.status).toBe(400);
    const twoJson = (await twoActsRes.json()) as { code?: string };
    expect(twoJson.code).toBe("invalid_storyboard_acts");

    // 0 acts -> 400
    const zeroActsRes = await renderPost(
      makeRequest({
        product,
        storyboard: {
          ...base,
          acts: [],
        },
      }),
    );
    expect(zeroActsRes.status).toBe(400);

    // Direct guard on normalizeActsToModelDuration also refuses 4 acts (no silent +2s overflow)
    expect(() =>
      normalizeActsToModelDuration(
        [...base.acts, { ...base.acts[0], id: "extra" }],
        "muse-video-2",
      ),
    ).toThrow(/exactly 3 acts/i);
  });

  it("rejects fractional non-integer act durations (e.g. 2.5s) with HTTP 400", async () => {
    const base = buildHeuristicStoryboard({
      product,
      style: "ugc",
      aspectRatio: "9:16",
      model: "muse-video-2",
      totalDurationSec: 9,
      sourceMode: "demo",
    });

    const fractionalActs = base.acts.map((act, idx) =>
      idx === 0 ? { ...act, durationSec: 2.5 } : act,
    );

    const res = await renderPost(
      makeRequest({
        product,
        storyboard: {
          ...base,
          acts: fractionalActs,
        },
      }),
    );
    expect(res.status).toBe(400);
    const json = (await res.json()) as { code?: string; error?: string };
    expect(json.code).toBe("invalid_storyboard_acts");
    expect(json.error).toMatch(/integer/i);

    expect(() =>
      normalizeActsToModelDuration(fractionalActs, "muse-video-2"),
    ).toThrow(/integer/i);
  });

  it("guarantees exact duration parity between pricing, BeatAPI task payload, and /api/render across any 3-act durations", async () => {
    const client = new BeatApiClient({
      apiKey: "test-key",
      apiBaseUrl: "https://api.beatapi.io",
      textBaseUrl: "https://direct.beatapi.io",
      scriptModel: "deepseek-v4.1-flash",
    });
    const base = buildHeuristicStoryboard({
      product,
      style: "studio",
      aspectRatio: "9:16",
      model: "muse-video-2",
      totalDurationSec: 9,
      sourceMode: "demo",
    });

    const cases: Array<{ actDurations: [number, number, number]; expected: number }> = [
      { actDurations: [1, 1, 1], expected: 6 },
      { actDurations: [2, 2, 2], expected: 6 },
      { actDurations: [3, 4, 2], expected: 9 },
      { actDurations: [5, 5, 5], expected: 15 },
      { actDurations: [6, 6, 6], expected: 15 },
      { actDurations: [8, 9, 10], expected: 15 },
    ];

    for (let i = 0; i < cases.length; i += 1) {
      const { actDurations, expected } = cases[i];
      const rawSum = actDurations[0] + actDurations[1] + actDurations[2];
      const candidateStoryboard = {
        ...base,
        totalDurationSec: rawSum,
        acts: base.acts.map((act, idx) => ({
          ...act,
          durationSec: actDurations[idx],
        })),
      };

      const quote = estimatePipelineCost({
        model: "muse-video-2",
        resolution: "720p",
        durationSec: rawSum,
        pricingTable: FALLBACK_PRICING_SNAPSHOT,
        includeWebRead: false,
      });
      const quotedRenderUsd = quote.breakdown.find((b) => b.step === "render")!.estimatedUsd;
      const expectedUsd = Number(((0.08 / 8) * expected).toFixed(6));
      expect(quotedRenderUsd).toBeCloseTo(expectedUsd, 6);

      const beatApiBody = client.buildVideoTaskBody({ storyboard: candidateStoryboard });
      expect(beatApiBody.duration).toBe(expected);

      const res = await renderPost(
        makeRequest({
          product,
          storyboard: candidateStoryboard,
          idempotencyKey: `parity_case_${i}`,
        }),
      );
      expect(res.status).toBe(201);
      const data = (await res.json()) as { task: { durationSec: number } };
      expect(data.task.durationSec).toBe(expected);
    }
  });
});
