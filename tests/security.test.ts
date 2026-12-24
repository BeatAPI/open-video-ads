import { describe, expect, it, vi } from "vitest";
import {
  assertPublicHttpUrl,
  assertPublicResolvableUrl,
  isPrivateOrReservedIp,
  isSafeHttpsAssetUrl,
  resolvePublicUrlPinned,
  safeFetchWithRedirectGuard,
  validatePublicHttpUrl,
  type DnsLookupFn,
  type PinnedTransportFn,
} from "@/lib/security";

describe("URL validation, DNS SSRF & redirect protection", () => {
  it("accepts legitimate public http and https product URLs", () => {
    const res1 = validatePublicHttpUrl("https://shop.example.com/products/anc-pro?ref=ad");
    expect(res1.valid).toBe(true);
    expect(res1.normalizedUrl).toBe("https://shop.example.com/products/anc-pro?ref=ad");

    const res2 = validatePublicHttpUrl("http://store.nike.com/item/123");
    expect(res2.valid).toBe(true);
  });

  it("blocks localhost, loopback, private ranges, cloud metadata, and internal suffixes", () => {
    const blockedUrls = [
      "http://localhost:3000/secret",
      "https://api.localhost/v1",
      "http://127.0.0.1/admin",
      "http://127.0.1.1:8080",
      "http://0.0.0.0/",
      "http://10.0.0.42/internal",
      "http://172.16.0.10/status",
      "http://172.31.255.254/status",
      "http://192.168.1.1/router",
      "http://169.254.169.254/latest/meta-data/",
      "http://metadata.google.internal/computeMetadata/v1/",
      "http://service.internal/metrics",
      "http://printer.local/config",
      "http://[::1]:8080/health",
      "http://[fe80::1]/",
      "http://[fc00::1]/",
      "http://[::ffff:127.0.0.1]/",
      "http://2130706433/",
      "http://0x7f000001/",
      "http://0177.0.0.1/",
      "http://intranet/dashboard",
    ];

    for (const url of blockedUrls) {
      const result = validatePublicHttpUrl(url);
      expect(result.valid, `Expected ${url} to be blocked`).toBe(false);
    }
  });

  it("blocks non-http schemes and URLs with embedded credentials", () => {
    expect(validatePublicHttpUrl("file:///etc/passwd").valid).toBe(false);
    expect(validatePublicHttpUrl("javascript:alert(1)").valid).toBe(false);
    expect(validatePublicHttpUrl("ftp://files.example.com/a.zip").valid).toBe(false);
    expect(validatePublicHttpUrl("https://user:pass@shop.example.com/p").valid).toBe(false);
  });

  it("enforces https-only for media reference assets", () => {
    expect(isSafeHttpsAssetUrl("https://cdn.example.com/product/hero.jpg")).toBe(true);
    expect(isSafeHttpsAssetUrl("http://cdn.example.com/product/hero.jpg")).toBe(false);
    expect(isSafeHttpsAssetUrl("https://192.168.0.5/hero.jpg")).toBe(false);
    expect(() => assertPublicHttpUrl("http://127.0.0.1/test")).toThrow();
  });

  it("blocks public hostnames that resolve via DNS to private IPv4 or IPv6 addresses", async () => {
    expect(isPrivateOrReservedIp("93.184.216.34")).toBe(false);
    expect(isPrivateOrReservedIp("2606:2800:220:1:248:1893:25c8:1946")).toBe(false);
    expect(isPrivateOrReservedIp("127.0.0.1")).toBe(true);
    expect(isPrivateOrReservedIp("169.254.169.254")).toBe(true);
    expect(isPrivateOrReservedIp("::1")).toBe(true);
    expect(isPrivateOrReservedIp("fc00::1")).toBe(true);
    expect(isPrivateOrReservedIp("fe80::1")).toBe(true);
    expect(isPrivateOrReservedIp("::ffff:10.0.0.5")).toBe(true);

    const evilLookup: DnsLookupFn = async () => [
      { address: "93.184.216.34", family: 4 },
      { address: "169.254.169.254", family: 4 },
    ];
    await expect(
      assertPublicResolvableUrl("https://rebind.attacker.example/item", {
        lookup: evilLookup,
      }),
    ).rejects.toThrow(/Blocked SSRF/);

    const evilV6Lookup: DnsLookupFn = async () => [{ address: "::1", family: 6 }];
    await expect(
      assertPublicResolvableUrl("https://v6-rebind.attacker.example/item", {
        lookup: evilV6Lookup,
      }),
    ).rejects.toThrow(/Blocked SSRF/);

    const goodLookup: DnsLookupFn = async () => [
      { address: "93.184.216.34", family: 4 },
    ];
    await expect(
      assertPublicResolvableUrl("https://store.example.com/product", {
        lookup: goodLookup,
      }),
    ).resolves.toBe("https://store.example.com/product");
  });

  it("re-validates every manual redirect hop and blocks redirects to private hosts or protocol downgrade", async () => {
    const publicLookup: DnsLookupFn = async () => [
      { address: "93.184.216.34", family: 4 },
    ];

    // Redirecting to private IP must be blocked immediately
    const redirectToMetadata = vi.fn().mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { Location: "http://169.254.169.254/latest/meta-data/" },
      }),
    );

    await expect(
      safeFetchWithRedirectGuard("https://media.beatapi.io/videos/1.mp4", {
        requireHttps: true,
        fetchImpl: redirectToMetadata as unknown as typeof fetch,
        lookup: publicLookup,
      }),
    ).rejects.toThrow();
    expect(redirectToMetadata).toHaveBeenCalledTimes(1);

    // Legitimate HTTPS-to-HTTPS redirect to public CDN succeeds
    const validRedirectFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { Location: "https://cdn.beatapi.io/files/video.mp4" },
        }),
      )
      .mockResolvedValueOnce(new Response("mp4-bytes", { status: 200 }));

    const res = await safeFetchWithRedirectGuard(
      "https://media.beatapi.io/videos/1.mp4",
      {
        requireHttps: true,
        fetchImpl: validRedirectFetch as unknown as typeof fetch,
        lookup: publicLookup,
      },
    );
    expect(res.status).toBe(200);
    expect(validRedirectFetch).toHaveBeenCalledTimes(2);
    expect(validRedirectFetch.mock.calls[0]?.[1]).toMatchObject({
      redirect: "manual",
    });

    // Verify DNS-pinned transport connects directly to validated public IP per hop (no TOCTOU)
    const hopLookup: DnsLookupFn = vi
      .fn()
      .mockResolvedValueOnce([{ address: "93.184.216.34", family: 4 }])
      .mockResolvedValueOnce([{ address: "151.101.1.69", family: 4 }]);

    const pinnedInfo = await resolvePublicUrlPinned("https://media.beatapi.io/a.mp4", {
      requireHttps: true,
      lookup: async () => [{ address: "93.184.216.34", family: 4 }],
    });
    expect(pinnedInfo.pinnedAddress).toBe("93.184.216.34");
    expect(pinnedInfo.pinnedFamily).toBe(4);

    const pinnedTransport = vi
      .fn<PinnedTransportFn>()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { Location: "https://cdn.beatapi.io/b.mp4" },
        }),
      )
      .mockResolvedValueOnce(new Response("ok-pinned", { status: 200 }));

    const pinnedRes = await safeFetchWithRedirectGuard(
      "https://media.beatapi.io/a.mp4",
      {
        requireHttps: true,
        lookup: hopLookup,
        pinnedTransport,
      },
    );
    expect(pinnedRes.status).toBe(200);
    expect(pinnedTransport).toHaveBeenCalledTimes(2);
    expect(pinnedTransport.mock.calls[0]?.[0].pinnedAddress).toBe("93.184.216.34");
    expect(pinnedTransport.mock.calls[1]?.[0].pinnedAddress).toBe("151.101.1.69");
  });
});
