import { beforeEach, describe, expect, it } from "vitest";
import {
  clearAccessGuardRateLimits,
  enforceLiveApiGuard,
} from "@/lib/access-guard";

describe("Live API access token & spoof-resistant rate-limit guard", () => {
  beforeEach(() => {
    clearAccessGuardRateLimits();
  });

  it("rejects missing or invalid access tokens with 401 when OPEN_VIDEO_ADS_ACCESS_TOKEN is configured", () => {
    const noToken = enforceLiveApiGuard({
      headers: new Headers({ "x-forwarded-for": "203.0.113.10" }),
      scope: "render",
      accessToken: "super-secret-live-token",
    });
    expect(noToken.allowed).toBe(false);
    expect(noToken.status).toBe(401);

    const wrongToken = enforceLiveApiGuard({
      headers: new Headers({
        "x-forwarded-for": "203.0.113.10",
        "x-access-token": "wrong-token",
      }),
      scope: "render",
      accessToken: "super-secret-live-token",
    });
    expect(wrongToken.allowed).toBe(false);
    expect(wrongToken.status).toBe(401);

    const validHeader = enforceLiveApiGuard({
      headers: new Headers({
        "x-forwarded-for": "203.0.113.10",
        "x-access-token": "super-secret-live-token",
      }),
      scope: "render",
      accessToken: "super-secret-live-token",
    });
    expect(validHeader.allowed).toBe(true);

    const validBearer = enforceLiveApiGuard({
      headers: new Headers({
        "x-forwarded-for": "203.0.113.11",
        authorization: "Bearer super-secret-live-token",
      }),
      scope: "render",
      accessToken: "super-secret-live-token",
    });
    expect(validBearer.allowed).toBe(true);
  });

  it("ignores spoofed X-Forwarded-For headers by default when OPEN_VIDEO_ADS_TRUST_PROXY is false", () => {
    const t0 = 1_700_000_000_000;

    // Attacker rotates X-Forwarded-For on every request, but trustProxy is false
    const r1 = enforceLiveApiGuard({
      headers: new Headers({ "x-forwarded-for": "198.51.100.1" }),
      scope: "render",
      trustProxy: false,
      accessToken: "",
      maxRequestsOverride: 2,
      windowMsOverride: 60_000,
      nowMs: t0,
    });
    const r2 = enforceLiveApiGuard({
      headers: new Headers({ "x-forwarded-for": "198.51.100.2" }),
      scope: "render",
      trustProxy: false,
      accessToken: "",
      maxRequestsOverride: 2,
      windowMsOverride: 60_000,
      nowMs: t0 + 1000,
    });
    const r3 = enforceLiveApiGuard({
      headers: new Headers({ "x-forwarded-for": "198.51.100.3" }),
      scope: "render",
      trustProxy: false,
      accessToken: "",
      maxRequestsOverride: 2,
      windowMsOverride: 60_000,
      nowMs: t0 + 2000,
    });

    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(r3.status).toBe(429);
  });

  it("splits rate-limit buckets by forwarded IP only when trustProxy is explicitly enabled", () => {
    const t0 = 1_700_000_000_000;
    const headersA = new Headers({ "x-forwarded-for": "198.51.100.5, 10.0.0.1" });
    const headersB = new Headers({ "x-forwarded-for": "198.51.100.6" });

    for (let i = 0; i < 2; i += 1) {
      const res = enforceLiveApiGuard({
        headers: headersA,
        scope: "render",
        trustProxy: true,
        accessToken: "",
        maxRequestsOverride: 2,
        windowMsOverride: 60_000,
        nowMs: t0 + i * 1000,
      });
      expect(res.allowed).toBe(true);
    }

    const blocked = enforceLiveApiGuard({
      headers: headersA,
      scope: "render",
      trustProxy: true,
      accessToken: "",
      maxRequestsOverride: 2,
      windowMsOverride: 60_000,
      nowMs: t0 + 2000,
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.status).toBe(429);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(50);

    // Different client IP behind trusted proxy is unaffected
    const otherIp = enforceLiveApiGuard({
      headers: headersB,
      scope: "render",
      trustProxy: true,
      accessToken: "",
      maxRequestsOverride: 2,
      windowMsOverride: 60_000,
      nowMs: t0 + 2000,
    });
    expect(otherIp.allowed).toBe(true);

    // Window expires after 60s
    const afterWindow = enforceLiveApiGuard({
      headers: headersA,
      scope: "render",
      trustProxy: true,
      accessToken: "",
      maxRequestsOverride: 2,
      windowMsOverride: 60_000,
      nowMs: t0 + 61_000,
    });
    expect(afterWindow.allowed).toBe(true);
  });
});
