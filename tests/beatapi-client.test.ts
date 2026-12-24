import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  BeatApiClient,
  BeatApiError,
  clearRenderIdempotencyStore,
  sanitizeSensitiveText,
} from "@/lib/beatapi-client";
import { SAMPLE_PRODUCTS } from "@/lib/catalog";
import type { DnsLookupFn } from "@/lib/security";
import { buildHeuristicStoryboard, syncStoryboardDuration } from "@/lib/storyboard";

describe("BeatApiClient (mocked transport, idempotency conflict, & key redaction)", () => {
  const SECRET_KEY = "sk-beatapi-test-secret-do-not-leak";
  const publicLookup: DnsLookupFn = async () => [
    { address: "93.184.216.34", family: 4 },
  ];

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

    const client = new BeatApiClient(config, mockFetch as unknown as typeof fetch, {
      dnsLookup: publicLookup,
    });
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

  it("blocks extractProduct before any upstream HTTP call if DNS resolves to a private IP", async () => {
    const mockFetch = vi.fn();
    const evilLookup: DnsLookupFn = async () => [{ address: "10.0.0.8", family: 4 }];
    const client = new BeatApiClient(config, mockFetch as unknown as typeof fetch, {
      dnsLookup: evilLookup,
    });

    await expect(
      client.extractProduct("https://private-target.example.com/item"),
    ).rejects.toThrow(/Blocked SSRF/);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("replays identical Idempotency-Key + payload AND rejects same key with different payload as HTTP 409", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            id: "task_muse_001",
            status: "queued",
            model: "muse-video-2",
            poll_after_seconds: 8,
            usage: {
              credits_reserved: 0.09,
              credits_settled: 0,
              credits_refunded: 0,
              credits_charged: 0,
            },
            request_id: "req_video_1",
            created_at: 1798076500,
            updated_at: 1798076500,
          },
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      ),
    );

    const client = new BeatApiClient(config, mockFetch as unknown as typeof fetch, {
      dnsLookup: publicLookup,
    });
    const storyboard9s = buildHeuristicStoryboard({
      product: SAMPLE_PRODUCTS[0],
      style: "ugc",
      aspectRatio: "9:16",
      model: "muse-video-2",
      totalDurationSec: 9,
      sourceMode: "live",
    });

    const [first, second] = await Promise.all([
      client.createVideoTask({
        storyboard: storyboard9s,
        referenceImageUrl: "https://cdn.example.com/headphones.jpg",
        idempotencyKey: "same-click-key-123",
      }),
      client.createVideoTask({
        storyboard: storyboard9s,
        referenceImageUrl: "https://cdn.example.com/headphones.jpg",
        idempotencyKey: "same-click-key-123",
      }),
    ]);

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(first.taskId).toBe("task_muse_001");
    expect(second.taskId).toBe("task_muse_001");
    expect(second.replayed).toBe(true);

    // Reusing the SAME Idempotency-Key with a DIFFERENT payload (6s instead of 9s) MUST throw 409
    const storyboard6s = syncStoryboardDuration(storyboard9s, 6, SAMPLE_PRODUCTS[0].brand);
    await expect(
      client.createVideoTask({
        storyboard: storyboard6s,
        referenceImageUrl: "https://cdn.example.com/headphones.jpg",
        idempotencyKey: "same-click-key-123",
      }),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof BeatApiError &&
        err.status === 409 &&
        err.code === "idempotency_conflict",
    );
    expect(mockFetch).toHaveBeenCalledTimes(1);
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

    const client = new BeatApiClient(config, mockFetch as unknown as typeof fetch, {
      dnsLookup: publicLookup,
    });
    const state = await client.getTaskStatus({ taskId: "task_muse_001" });

    expect(state.status).toBe("succeeded");
    expect(state.progressPct).toBe(100);
    expect(state.videoUrl).toBe("https://media.beatapi.io/videos/task_muse_001.mp4");
    expect(state.actualChargedUsd).toBe(0.09);
  });

  it("redacts apiKey, Bearer headers, and sk-* key patterns across all error paths", async () => {
    const leaked = sanitizeSensitiveText(
      `Upstream echoed Authorization: Bearer eyJhbGciOi123456 and key sk-live-9876543210abc plus ${SECRET_KEY}`,
      SECRET_KEY,
    );
    expect(leaked).not.toContain(SECRET_KEY);
    expect(leaked).not.toContain("eyJhbGciOi123456");
    expect(leaked).not.toContain("sk-live-9876543210abc");
    expect(leaked).toContain("[REDACTED]");

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: "unauthorized",
            message: `Rejected header Authorization: Bearer ${SECRET_KEY} and alt sk-proj-abcdef123456`,
          },
        }),
        { status: 401, headers: { "Content-Type": "application/json" } },
      ),
    );

    const client = new BeatApiClient(config, mockFetch as unknown as typeof fetch, {
      dnsLookup: publicLookup,
    });

    try {
      await client.extractProduct("https://shop.example.com/item");
      expect.unreachable("Should have thrown");
    } catch (err) {
      const msg = (err as Error).message;
      expect(msg).not.toContain(SECRET_KEY);
      expect(msg).not.toContain("sk-proj-abcdef123456");
      expect(msg).toContain("[REDACTED]");
    }
  });
});
