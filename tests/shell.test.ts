import { describe, expect, it } from "vitest";
import { buildCliCommand, escapePosixSingleQuoted } from "@/lib/shell";

describe("POSIX shell command escaping", () => {
  it("neutralizes command substitution, backticks, quotes, semicolons, and newlines", () => {
    const maliciousUrl =
      "https://shop.example.com/p?x=$(whoami)&y=`id`;rm -rf /'test'\n\"echo pwn\"";
    const escaped = escapePosixSingleQuoted(maliciousUrl);

    // Single-quoted POSIX string prevents $(), ``, and " expansion
    expect(escaped.startsWith("'")).toBe(true);
    expect(escaped.endsWith("'")).toBe(true);
    expect(escaped).not.toContain("\n");
    expect(escaped).not.toContain("\r");
    // Embedded single quotes are escaped as '\''
    expect(escaped).toContain("'\\''test'\\''");

    const cmd = buildCliCommand({
      url: maliciousUrl,
      style: "ugc",
      model: "muse-video-2",
      aspectRatio: "9:16",
      resolution: "720p",
      durationSec: 6,
      demo: true,
    });
    expect(cmd).toContain(`--url ${escaped}`);
    expect(cmd).toContain("--resolution '720p'");
    expect(cmd).toContain("--duration 6");
    expect(cmd).toContain("--demo");
    expect(cmd).not.toMatch(/--url\s+"/);

    const liveCmd = buildCliCommand({
      url: "https://store.example.com/item",
      style: "studio",
      model: "seedance-2.6",
      aspectRatio: "16:9",
      resolution: "1080p",
      durationSec: 9,
      demo: false,
    });
    expect(liveCmd).toContain("--resolution '1080p'");
    expect(liveCmd).not.toContain("--demo");
  });
});
