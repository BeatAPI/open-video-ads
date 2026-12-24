import { describe, expect, it } from "vitest";
import { SAMPLE_PRODUCTS } from "@/lib/catalog";
import { estimatePipelineCost, FALLBACK_PRICING_SNAPSHOT } from "@/lib/pricing";
import { buildHeuristicStoryboard, syncStoryboardDuration } from "@/lib/storyboard";
import {
  createRevisionGuard,
  createWorkflowSyncController,
  isQuoteConsistentWithSelection,
  type QuoteBinding,
} from "@/lib/workflow-sync";

describe("Monotonic workflow revision guard, AbortController, and pre-submit hard lock", () => {
  it("aborts and drops an out-of-order delayed 6s quote after switching to 15s", async () => {
    const guard = createRevisionGuard();
    let acceptedQuote: QuoteBinding | null = null;

    // Request 1: 6s quote (delayed response)
    const req1 = guard.bump();
    const delayed6s = new Promise<void>((resolve) => {
      setTimeout(() => {
        if (guard.isCurrent(req1.revision)) {
          acceptedQuote = {
            revision: req1.revision,
            model: "muse-video-2",
            resolution: "720p",
            durationSec: 6,
            isSample: true,
            estimate: estimatePipelineCost({
              model: "muse-video-2",
              resolution: "720p",
              durationSec: 6,
              pricingTable: FALLBACK_PRICING_SNAPSHOT,
              includeWebRead: false,
            }),
          };
        }
        resolve();
      }, 35);
    });

    // User switches to 15s before 6s resolves -> bumps revision and aborts req1
    const req2 = guard.bump();
    expect(req1.signal.aborted).toBe(true);
    expect(req2.signal.aborted).toBe(false);

    // Request 2 resolves faster (15s)
    if (guard.isCurrent(req2.revision)) {
      acceptedQuote = {
        revision: req2.revision,
        model: "muse-video-2",
        resolution: "720p",
        durationSec: 15,
        isSample: true,
        estimate: estimatePipelineCost({
          model: "muse-video-2",
          resolution: "720p",
          durationSec: 15,
          pricingTable: FALLBACK_PRICING_SNAPSHOT,
          includeWebRead: false,
        }),
      };
    }

    await delayed6s;

    // Late 6s response MUST have been dropped — accepted quote stays 15s at rev 2
    expect(acceptedQuote).not.toBeNull();
    expect(acceptedQuote!.revision).toBe(req2.revision);
    expect(acceptedQuote!.durationSec).toBe(15);
  });

  it("drops a stale Seedance storyboard response after user switches to Muse Video 2", async () => {
    const guard = createRevisionGuard();
    const product = SAMPLE_PRODUCTS[0];
    let currentModel: "muse-video-2" | "seedance-2.6" = "seedance-2.6";
    let currentStoryboard = buildHeuristicStoryboard({
      product,
      style: "ugc",
      aspectRatio: "9:16",
      model: "seedance-2.6",
      totalDurationSec: 9,
      sourceMode: "demo",
    });

    // In-flight Seedance storyboard regeneration
    const seedanceReq = guard.bump();
    const lateSeedance = new Promise<void>((resolve) => {
      setTimeout(() => {
        if (guard.isCurrent(seedanceReq.revision)) {
          currentModel = "seedance-2.6";
          currentStoryboard = { ...currentStoryboard, model: "seedance-2.6" };
        }
        resolve();
      }, 30);
    });

    // User switches to Muse Video 2 before Seedance finishes
    const museReq = guard.bump();
    expect(seedanceReq.signal.aborted).toBe(true);
    currentModel = "muse-video-2";
    currentStoryboard = { ...currentStoryboard, model: "muse-video-2" };

    await lateSeedance;

    expect(guard.current()).toBe(museReq.revision);
    expect(currentModel).toBe("muse-video-2");
    expect(currentStoryboard.model).toBe("muse-video-2");
  });

  it("blocks render submission whenever quote model, resolution, duration, or revision diverges from UI selection", () => {
    const product = SAMPLE_PRODUCTS[0];
    const sbMuse9 = buildHeuristicStoryboard({
      product,
      style: "ugc",
      aspectRatio: "9:16",
      model: "muse-video-2",
      resolution: "720p",
      totalDurationSec: 9,
      sourceMode: "demo",
    });
    const museQuote: QuoteBinding = {
      revision: 5,
      model: "muse-video-2",
      resolution: "720p",
      durationSec: 9,
      isSample: true,
      estimate: estimatePipelineCost({
        model: "muse-video-2",
        resolution: "720p",
        durationSec: 9,
        pricingTable: FALLBACK_PRICING_SNAPSHOT,
        includeWebRead: false,
      }),
    };

    // Exact match passes hard lock
    expect(
      isQuoteConsistentWithSelection(museQuote, {
        revision: 5,
        model: "muse-video-2",
        resolution: "720p",
        durationSec: 9,
        isSample: true,
        storyboard: sbMuse9,
      }),
    ).toBe(true);

    // Mismatch 1: UI quotes Muse $0.09, but storyboard model is Seedance -> BLOCKED
    expect(
      isQuoteConsistentWithSelection(museQuote, {
        revision: 5,
        model: "muse-video-2",
        resolution: "720p",
        durationSec: 9,
        isSample: true,
        storyboard: { ...sbMuse9, model: "seedance-2.6" },
      }),
    ).toBe(false);

    // Mismatch 2: Stale revision -> BLOCKED
    expect(
      isQuoteConsistentWithSelection(museQuote, {
        revision: 6,
        model: "muse-video-2",
        resolution: "720p",
        durationSec: 9,
        isSample: true,
        storyboard: sbMuse9,
      }),
    ).toBe(false);

    // Mismatch 3: Duration changed to 6s while quote is still 9s -> BLOCKED
    const sbMuse6 = syncStoryboardDuration(sbMuse9, 6, product.brand);
    expect(
      isQuoteConsistentWithSelection(museQuote, {
        revision: 5,
        model: "muse-video-2",
        resolution: "720p",
        durationSec: 6,
        isSample: true,
        storyboard: sbMuse6,
      }),
    ).toBe(false);
  });

  it("resets generatingScript immediately on user change abort without clearing a newer script request", () => {
    const controller = createWorkflowSyncController();
    expect(controller.isGeneratingScript()).toBe(false);

    // Start script regeneration #1
    const script1 = controller.beginScriptGeneration();
    expect(controller.isGeneratingScript()).toBe(true);
    expect(script1.signal.aborted).toBe(false);

    // User switches aspect / edits copy / switches model mid-flight -> aborts script1 & resets generatingScript immediately
    const userEdit = controller.bumpForUserChange();
    expect(script1.signal.aborted).toBe(true);
    expect(controller.isGeneratingScript()).toBe(false);
    expect(controller.isCurrent(script1.revision)).toBe(false);
    expect(controller.isCurrent(userEdit.revision)).toBe(true);

    // Start script regeneration #2, then immediately start #3 before #2 finishes
    const script2 = controller.beginScriptGeneration();
    expect(controller.isGeneratingScript()).toBe(true);
    const script3 = controller.beginScriptGeneration();
    expect(script2.signal.aborted).toBe(true);
    expect(controller.isGeneratingScript()).toBe(true);

    // Aborted script2's finally runs — MUST NOT clear script3's generatingScript state
    expect(controller.finishScriptGeneration(script2.revision)).toBe(true);
    expect(controller.isGeneratingScript()).toBe(true);

    // Only when script3 finishes does generatingScript clear back to false
    expect(controller.finishScriptGeneration(script3.revision)).toBe(false);
    expect(controller.isGeneratingScript()).toBe(false);
  });
});
