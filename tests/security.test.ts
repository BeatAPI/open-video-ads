import { describe, expect, it } from "vitest";
import {
  assertPublicHttpUrl,
  isSafeHttpsAssetUrl,
  validatePublicHttpUrl,
} from "@/lib/security";

describe("URL validation & SSRF protection", () => {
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
      "http://2130706433/", // decimal 127.0.0.1
      "http://0x7f000001/", // hex 127.0.0.1
      "http://0177.0.0.1/", // octal 127.0.0.1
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
});
