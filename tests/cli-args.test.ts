import { describe, expect, it } from "vitest";
import { parseCliArgs } from "../cli/open-video-ads";

describe("CLI strict argument parsing", () => {
  it("parses valid options including resolution, duration, demo, and dry-run", () => {
    const parsed = parseCliArgs([
      "--url",
      "https://store.example.com/item",
      "--style",
      "studio",
      "--model",
      "seedance-2.6",
      "--aspect",
      "16:9",
      "--resolution",
      "1080p",
      "--duration",
      "9",
      "--demo",
      "--dry-run",
      "--out",
      "./out.mp4",
    ]);

    expect(parsed.url).toBe("https://store.example.com/item");
    expect(parsed.style).toBe("studio");
    expect(parsed.model).toBe("seedance-2.6");
    expect(parsed.aspect).toBe("16:9");
    expect(parsed.resolution).toBe("1080p");
    expect(parsed.duration).toBe(9);
    expect(parsed.demo).toBe(true);
    expect(parsed.dryRun).toBe(true);
    expect(parsed.out).toBe("./out.mp4");
  });

  it("throws clearly on unknown flags, missing flag values, or invalid enum/duration values", () => {
    expect(() => parseCliArgs(["--unknown-flag"])).toThrow(/Unknown argument/i);
    expect(() => parseCliArgs(["https://store.example.com/item"])).toThrow(
      /Unknown argument/i,
    );
    // Missing value must NOT swallow the next switch
    expect(() => parseCliArgs(["--url", "--demo"])).toThrow(/Missing value for --url/i);
    expect(() => parseCliArgs(["--model"])).toThrow(/Missing value for --model/i);
    expect(() => parseCliArgs(["--style", "cinematic"])).toThrow(/Invalid --style/i);
    expect(() => parseCliArgs(["--resolution", "4K"])).toThrow(/Invalid --resolution/i);
    expect(() =>
      parseCliArgs(["--model", "muse-video-2", "--resolution", "1080p"]),
    ).toThrow(/Supported resolutions: 720p/i);
    expect(() => parseCliArgs(["--duration", "2.5"])).toThrow(/Invalid --duration/i);
    expect(() => parseCliArgs(["--duration", "20"])).toThrow(/Invalid --duration/i);
  });
});
