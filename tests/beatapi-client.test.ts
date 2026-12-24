import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  BeatApiClient,
  clearRenderIdempotencyStore,
} from "@/lib/beatapi-client";
import { SAMPLE_PRODUCTS } from "@/lib/catalog";
import { buildHeuristicStoryboard } from "@/lib/storyboard";

describe("BeatApiClient (mocked transport & idempotency)", () => {
  const SECRET_KEY = "sk-beatapi-test-secret-do-not-leak";

  const config = {
    apiKey: SECRET_KEY,
    apiBaseUrl: "https://api.beatapi.io",
    textBaseUrl: "https://direct.beatapi.io",
    scriptModel: "deepseek-v4.1-flash",
  };

  beforeEach(() => {
    clearRenderIdempotencyStore();
  });

  it("calls /v1/web/read with Bearer auth and Idempotency-Key and extracts product brief", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          object: "web.read",
          request_id: "req_web_1",
          results: [
            {
              url: "https://pulse-watch.example.com/products/titanium-chronograph",
              title: "Pulse Titanium Chronograph",
              content:
                "# Pulse Titanium Chronograph\n\nSapphire glass field watch built for deep water and daily wear. $320.\n\n- Grade-5 titanium case rated to 200m\n- Solar movement lasts 6 months on one charge\n- Scratch-proof sapphire crystal\n\n![Watch](https://cdn.pulse-watch.example.com/hero.jpg)",
            },
          ],
          failed: [],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const client = new BeatApiClient(config, mockFetch as unknown as typeof fetch);
    const brief = await client.extractProduct(
      "https://pulse-watch.example.com/products/titanium-chronograph",
    );

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.beatapi.io/v1/web/read");
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${SECRET_KEY}`);
    expect(headers["Idempotency-Key"]).toMatch(/^ova_read_/);

    expect(brief.title).toBe("Pulse Titanium Chronograph");
    expect(brief.price).toBe("$320");
    expect(brief.selectedImage).toBe("https://cdn.pulse-watch.example.com/hero.jpg");
    expect(brief.sourceMode).toBe("live");
  });

  it("deduplicates concurrent/repeated video submissions with the same Idempotency-Key to prevent double billing", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            id: "task_muse_001",
            status: "queued",
            model: "muse-video-2",
            poll_after_seconds: 8,
            usage: { credits_reserved: 0.09, credits_settled: 0, credits_refunded: 0, credits_charged: 0 },
            request_id: "req_video_1",
            created_at: 1798076500,
            updated_at: 1798076500,
          },
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      ),
    );

    const client = new BeatApiClient(config, mockFetch as unknown as typeof fetch);
    const storyboard = buildHeuristicStoryboard({
      product: SAMPLE_PRODUCTS[0],
      style: "ugc",
      aspectRatio: "9:16",
      model: "muse-video-2",
      totalDurationSec: 9,
      sourceMode: "live",
    });

    const [first, second] = await Promise.all([
      client.createVideoTask({
        storyboard,
        referenceImageUrl: "https://cdn.example.com/headphones.jpg",
        idempotencyKey: "same-click-key-123",
      }),
      client.createVideoTask({
        storyboard,
        referenceImageUrl: "https://cdn.example.com/headphones.jpg",
        idempotencyKey: "same-click-key-123",
      }),
    ]);

    // Network POST must fire only ONCE even when called twice with same key
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(first.taskId).toBe("task_muse_001");
    expect(second.taskId).toBe("task_muse_001");
    expect(second.replayed).toBe(true);

    // Verify Muse Video 2 contract includes audio_prompt + reference_images
    const [, init] = mockFetch.mock.calls[0] as [string, RequestInit];
    const sentBody = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(sentBody.model).toBe("muse-video-2");
    expect(sentBody.generate_audio).toBe(true);
    expect(typeof sentBody.audio_prompt).toBe("string");
    expect(sentBody.reference_images).toEqual(["https://cdn.example.com/headphones.jpg"]);
  });

  it("polls /v1/tasks/:id and maps succeeded output.url and settled credits", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            id: "task_muse_001",
            status: "succeeded",
            model: "muse-video-2",
            output: {
              url: "https://media.beatapi.io/videos/task_muse_001.mp4",
              r2_url: "https://media.beatapi.io/videos/task_muse_001.mp4",
              media: [
                {
                  type: "video",
                  url: "https://media.beatapi.io/videos/task_muse_001.mp4",
                  mime_type: "video/mp4",
                },
              ],
            },
            usage: {
              credits_reserved: 0.09,
              credits_charged: 0.09,
              credits_settled: 0.09,
              credits_refunded: 0,
            },
            request_id: "req_poll_9",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const client = new BeatApiClient(config, mockFetch as unknown as typeof fetch);
    const state = await client.getTaskStatus({ taskId: "task_muse_001" });

    expect(state.status).toBe("succeeded");
    expect(state.progressPct).toBe(100);
    expect(state.videoUrl).toBe("https://media.beatapi.io/videos/task_muse_001.mp4");
    expect(state.actualChargedUsd).toBe(0.09);
  });

  it("redacts API key from upstream error messages", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: "unauthorized",
            message: `Invalid token ${SECRET_KEY} provided`,
          },
        }),
        { status: 401, headers: { "Content-Type": "application/json" } },
      ),
    );

    const client = new BeatApiClient(config, mockFetch as unknown as typeof fetch);
    await expect(
      client.extractProduct("https://shop.example.com/item"),
    ).rejects.toThrow(/\[REDACTED\]/);
  });
});
