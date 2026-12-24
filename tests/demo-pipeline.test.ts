import { beforeEach, describe, expect, it } from "vitest";
import { SAMPLE_PRODUCTS } from "@/lib/catalog";
import {
  clearDemoTaskStore,
  createDemoRenderTask,
  DemoIdempotencyConflictError,
  extractDemoProduct,
  generateDemoStoryboard,
  getDemoRenderTask,
} from "@/lib/demo-engine";
import { syncStoryboardDuration } from "@/lib/storyboard";

describe("Zero-key Demo Mode end-to-end pipeline", () => {
  beforeEach(() => {
    clearDemoTaskStore();
  });

  it("resolves built-in samples and arbitrary public URLs cleanly", () => {
    const sample = extractDemoProduct(SAMPLE_PRODUCTS[1].url);
    expect(sample.sampleId).toBe("nomad-espresso");
    expect(sample.sourceMode).toBe("demo");

    const arbitrary = extractDemoProduct(
      "https://glow-botanicals.example.com/products/vitamin-c-dropper",
    );
    expect(arbitrary.title).toBe("Vitamin C Dropper");
    expect(arbitrary.brand).toBe("Glow Botanicals");
    expect(arbitrary.sellingPoints.length).toBeGreaterThanOrEqual(3);
  });

  it("generates an editable 3-act storyboard and progresses async demo render deterministically", () => {
    const product = extractDemoProduct(SAMPLE_PRODUCTS[0].url);
    const storyboard = generateDemoStoryboard({
      product,
      style: "contrast",
      aspectRatio: "9:16",
      model: "muse-video-2",
      totalDurationSec: 9,
    });

    expect(storyboard.acts).toHaveLength(3);
    expect(storyboard.acts.map((a) => a.label)).toEqual(["Hook", "Proof", "CTA"]);
    expect(storyboard.combinedVideoPrompt).toContain(product.title);
    expect(storyboard.audioDirection).toContain("Act 1");

    const t0 = 1_700_000_000_000;
    const task = createDemoRenderTask({
      storyboard,
      product,
      idempotencyKey: "demo-idem-key-1",
      nowMs: t0,
    });
    expect(task.status).toBe("queued");
    expect(task.replayed).toBe(false);

    // Repeating same idempotency key with same payload returns existing task
    const replayed = createDemoRenderTask({
      storyboard,
      product,
      idempotencyKey: "demo-idem-key-1",
      nowMs: t0 + 200,
    });
    expect(replayed.taskId).toBe(task.taskId);
    expect(replayed.replayed).toBe(true);

    // Repeating same idempotency key with a DIFFERENT payload throws 409 conflict
    const modified = syncStoryboardDuration(storyboard, 6, product.brand);
    expect(() =>
      createDemoRenderTask({
        storyboard: modified,
        product,
        idempotencyKey: "demo-idem-key-1",
        nowMs: t0 + 300,
      }),
    ).toThrow(DemoIdempotencyConflictError);

    // Changing referenceImageUrl with the same idempotency key also triggers 409 conflict
    expect(() =>
      createDemoRenderTask({
        storyboard,
        product,
        referenceImageUrl: "/samples/nomad-espresso.svg",
        idempotencyKey: "demo-idem-key-1",
        nowMs: t0 + 350,
      }),
    ).toThrow(DemoIdempotencyConflictError);

    // Changing aspectRatio with the same idempotency key also triggers 409 conflict
    expect(() =>
      createDemoRenderTask({
        storyboard: { ...storyboard, aspectRatio: "16:9" },
        product,
        idempotencyKey: "demo-idem-key-1",
        nowMs: t0 + 360,
      }),
    ).toThrow(DemoIdempotencyConflictError);

    // Progress through queued -> processing -> succeeded
    const mid = getDemoRenderTask(task.taskId, t0 + 1500);
    expect(mid?.status).toBe("processing");
    expect(mid?.progressPct).toBeGreaterThan(40);

    const done = getDemoRenderTask(task.taskId, t0 + 3500);
    expect(done?.status).toBe("succeeded");
    expect(done?.progressPct).toBe(100);
    expect(done?.actualChargedUsd).toBe(0);
  });
});
